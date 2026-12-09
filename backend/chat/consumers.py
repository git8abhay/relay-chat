import asyncio
import json
import logging
import uuid

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.utils import timezone

from .models import Conversation, Message
from .services.streamer import is_llm_configured, stream_response

logger = logging.getLogger(__name__)


def build_conversation_title(content, max_length=45):
    normalized = " ".join(content.strip().split())
    if len(normalized) <= max_length:
        return normalized
    clipped = normalized[:max_length]
    if " " in clipped:
        word_boundary = clipped.rsplit(" ", 1)[0]
        if word_boundary:
            clipped = word_boundary
    return clipped.rstrip(" ,;:-") or normalized[:max_length]


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get("user")
        if not self.user or not self.user.is_authenticated:
            await self.close(code=4001)
            return

        self.conversation_id = str(self.scope["url_route"]["kwargs"]["conversation_id"])
        owns_conversation = await self._user_owns_conversation()
        if not owns_conversation:
            await self.close(code=4004)
            return

        self.stream_task = None
        self.stream_buffer = []
        self.active_mode = Message.MODE_SIMULATED
        self.stream_started = False
        self.current_temp_id = None

        await self.accept()
        await self._send_json(
            {
                "type": "connection_ready",
                "llm_available": is_llm_configured(),
            }
        )

    async def disconnect(self, close_code):
        if hasattr(self, "stream_task") and self.stream_task and not self.stream_task.done():
            self.stream_task.cancel()
            try:
                await self.stream_task
            except asyncio.CancelledError:
                pass
            self.stream_task = None

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return

        try:
            data = json.loads(text_data)
        except json.JSONDecodeError:
            await self._send_json({"type": "error", "detail": "Invalid JSON payload."})
            return

        event_type = data.get("type")
        if event_type == "user_message":
            await self._handle_user_message(data)
        elif event_type == "stop_generation":
            await self._stop_active_stream(save_partial=True, emit_end=True)
        else:
            await self._send_json(
                {"type": "error", "detail": f"Unsupported event type: {event_type}"}
            )

    async def _handle_user_message(self, data):
        content = (data.get("content") or "").strip()
        if not content:
            await self._send_json(
                {"type": "error", "detail": "Message content cannot be empty."}
            )
            return

        requested_mode = data.get("mode", "auto")
        if requested_mode not in ("auto", "live", "simulated"):
            requested_mode = "auto"

        if self.stream_task and not self.stream_task.done():
            await self._stop_active_stream(save_partial=True, emit_end=True)

        new_title, history = await self._persist_user_message(content)
        if new_title is not None:
            await self._send_json({"type": "conversation_updated", "title": new_title})

        self.stream_buffer = []
        self.active_mode = Message.MODE_SIMULATED
        self.stream_started = False
        self.current_temp_id = str(uuid.uuid4())

        self.stream_task = asyncio.create_task(
            self._stream_assistant_reply(history, requested_mode)
        )

    async def _stream_assistant_reply(self, history, requested_mode):
        try:
            async for mode, delta in stream_response(
                history, requested_mode=requested_mode
            ):
                self.active_mode = mode
                if not self.stream_started:
                    self.stream_started = True
                    await self._send_json(
                        {
                            "type": "stream_start",
                            "message_id": self.current_temp_id,
                            "mode": self.active_mode,
                        }
                    )
                self.stream_buffer.append(delta)
                await self._send_json({"type": "stream_chunk", "delta": delta})

            full_text = "".join(self.stream_buffer)
            if not self.stream_started:
                self.stream_started = True
                await self._send_json(
                    {
                        "type": "stream_start",
                        "message_id": self.current_temp_id,
                        "mode": self.active_mode,
                    }
                )

            saved_message = await self._persist_assistant_message(
                full_text, self.active_mode
            )
            await self._send_json(
                {
                    "type": "stream_end",
                    "message_id": str(saved_message.id),
                    "mode": self.active_mode,
                    "stopped": False,
                }
            )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Unexpected error during assistant stream.")
            await self._send_json(
                {"type": "error", "detail": "Failed to generate assistant response."}
            )
            if self.stream_started:
                partial_text = "".join(self.stream_buffer)
                saved_id = None
                if partial_text.strip():
                    saved = await self._persist_assistant_message(
                        partial_text, self.active_mode
                    )
                    saved_id = str(saved.id)
                await self._send_json(
                    {
                        "type": "stream_end",
                        "message_id": saved_id,
                        "mode": self.active_mode,
                        "stopped": True,
                    }
                )

    async def _stop_active_stream(self, save_partial=True, emit_end=True):
        if not self.stream_task or self.stream_task.done():
            return

        self.stream_task.cancel()
        try:
            await self.stream_task
        except asyncio.CancelledError:
            pass
        finally:
            self.stream_task = None

        partial_text = "".join(self.stream_buffer)
        saved_id = None
        if save_partial and partial_text.strip():
            saved_message = await self._persist_assistant_message(
                partial_text, self.active_mode
            )
            saved_id = str(saved_message.id)

        if emit_end:
            await self._send_json(
                {
                    "type": "stream_end",
                    "message_id": saved_id,
                    "mode": self.active_mode,
                    "stopped": True,
                }
            )

    async def _send_json(self, payload):
        await self.send(text_data=json.dumps(payload))

    @database_sync_to_async
    def _user_owns_conversation(self):
        return Conversation.objects.filter(
            id=self.conversation_id, user=self.user
        ).exists()

    @database_sync_to_async
    def _persist_user_message(self, content):
        conversation = Conversation.objects.get(
            id=self.conversation_id, user=self.user
        )
        Message.objects.create(
            conversation=conversation,
            role=Message.ROLE_USER,
            content=content,
            mode=Message.MODE_SIMULATED,
        )

        new_title = None
        update_fields = ["updated_at"]
        if (
            conversation.messages.count() == 1
            and conversation.title == "New conversation"
        ):
            new_title = build_conversation_title(content)
            conversation.title = new_title
            update_fields.append("title")

        conversation.updated_at = timezone.now()
        conversation.save(update_fields=update_fields)

        history = list(
            conversation.messages.order_by("created_at").values("role", "content")
        )
        return new_title, history

    @database_sync_to_async
    def _persist_assistant_message(self, content, mode):
        conversation = Conversation.objects.get(
            id=self.conversation_id, user=self.user
        )
        message = Message.objects.create(
            conversation=conversation,
            role=Message.ROLE_ASSISTANT,
            content=content,
            mode=mode,
        )
        conversation.updated_at = timezone.now()
        conversation.save(update_fields=["updated_at"])
        return message
