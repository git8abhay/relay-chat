import asyncio
import os
from unittest.mock import patch

from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from config.asgi import application
from .models import Conversation, Message
from .services.streamer import stream_response

User = get_user_model()


class _FakeStreamResponse:
    def __init__(self, status_code, lines):
        self.status_code = status_code
        self._lines = lines

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def aread(self):
        return b"upstream error"

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeAsyncClient:
    def __init__(self, response):
        self._response = response

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    def stream(self, method, url, **kwargs):
        return self._response


class ConversationAPITests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user(
            username="alice", email="alice@example.com", password="Password123!"
        )
        self.bob = User.objects.create_user(
            username="bob", email="bob@example.com", password="Password123!"
        )

    def _auth_as(self, user):
        token = str(RefreshToken.for_user(user).access_token)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def test_conversation_crud_and_ownership_isolation(self):
        list_url = reverse("conversation-list")
        unauth = self.client.get(list_url)
        self.assertEqual(unauth.status_code, status.HTTP_401_UNAUTHORIZED)

        self._auth_as(self.alice)
        create_resp = self.client.post(list_url, {}, format="json")
        self.assertEqual(create_resp.status_code, status.HTTP_201_CREATED)
        conv_id = create_resp.data["id"]
        self.assertEqual(create_resp.data["title"], "New conversation")

        conv = Conversation.objects.get(id=conv_id)
        Message.objects.create(
            conversation=conv,
            role=Message.ROLE_USER,
            content="Explain Django ASGI channels briefly.",
        )
        Message.objects.create(
            conversation=conv,
            role=Message.ROLE_ASSISTANT,
            content="Channels routes HTTP and WebSocket scopes asynchronously.",
            mode=Message.MODE_SIMULATED,
        )

        bob_conv = Conversation.objects.create(user=self.bob, title="Bob secret")

        list_resp = self.client.get(list_url)
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_resp.data), 1)
        self.assertEqual(list_resp.data[0]["id"], conv_id)
        self.assertEqual(list_resp.data[0]["message_count"], 2)
        self.assertIn("Channels routes HTTP", list_resp.data[0]["last_message_preview"])

        detail_url = reverse("conversation-detail", kwargs={"id": conv_id})
        detail_resp = self.client.get(detail_url)
        self.assertEqual(detail_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(detail_resp.data["messages"]), 2)
        self.assertEqual(detail_resp.data["messages"][0]["role"], "user")
        self.assertEqual(detail_resp.data["messages"][1]["role"], "assistant")

        bob_detail_url = reverse("conversation-detail", kwargs={"id": bob_conv.id})
        self.assertEqual(
            self.client.get(bob_detail_url).status_code, status.HTTP_404_NOT_FOUND
        )

        patch_resp = self.client.patch(
            detail_url, {"title": "Django ASGI Deep Dive"}, format="json"
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(patch_resp.data["title"], "Django ASGI Deep Dive")

        delete_resp = self.client.delete(detail_url)
        self.assertEqual(delete_resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Conversation.objects.filter(id=conv_id).exists())


class StreamerServiceTests(APITestCase):
    def test_simulated_mode_streams_markdown(self):
        async def collect():
            chunks = []
            async for mode, delta in stream_response(
                [{"role": "user", "content": "Show a Python async function example"}],
                requested_mode="simulated",
            ):
                chunks.append((mode, delta))
            return chunks

        chunks = asyncio.run(collect())
        self.assertTrue(len(chunks) > 3)
        self.assertTrue(all(mode == "simulated" for mode, _ in chunks))
        full_text = "".join(delta for _, delta in chunks)
        self.assertIn("```python", full_text)

    def test_live_openai_stream_and_fallback_on_error(self):
        async def run_live():
            fake_resp = _FakeStreamResponse(
                200,
                [
                    'data: {"choices": [{"delta": {"content": "Hello "}}]}',
                    'data: {"choices": [{"delta": {"content": "world!"}}]}',
                    "data: [DONE]",
                ],
            )
            with patch.dict(
                os.environ,
                {"LLM_API_KEY": "test-key", "LLM_PROVIDER": "openai"},
                clear=False,
            ), patch("chat.services.streamer.httpx.AsyncClient", return_value=_FakeAsyncClient(fake_resp)):
                return [
                    item
                    async for item in stream_response(
                        [{"role": "user", "content": "hi"}],
                        requested_mode="live",
                    )
                ]

        live_chunks = asyncio.run(run_live())
        self.assertEqual(live_chunks, [("live", "Hello "), ("live", "world!")])

        async def run_fallback():
            error_resp = _FakeStreamResponse(500, [])
            with patch.dict(
                os.environ,
                {"LLM_API_KEY": "test-key", "LLM_PROVIDER": "gemini"},
                clear=False,
            ), patch("chat.services.streamer.httpx.AsyncClient", return_value=_FakeAsyncClient(error_resp)):
                return [
                    item
                    async for item in stream_response(
                        [{"role": "user", "content": "Explain JWT auth"}],
                        requested_mode="auto",
                    )
                ]

        fallback_chunks = asyncio.run(run_fallback())
        self.assertTrue(len(fallback_chunks) > 0)
        self.assertTrue(all(mode == "simulated" for mode, _ in fallback_chunks))


class ChatWebSocketTests(TransactionTestCase):
    def setUp(self):
        self.alice = User.objects.create_user(
            username="alice_ws", email="alice_ws@example.com", password="Password123!"
        )
        self.bob = User.objects.create_user(
            username="bob_ws", email="bob_ws@example.com", password="Password123!"
        )
        self.alice_conv = Conversation.objects.create(user=self.alice)
        self.bob_conv = Conversation.objects.create(user=self.bob)
        self.alice_token = str(RefreshToken.for_user(self.alice).access_token)

    def test_ws_rejects_unauthenticated_and_non_owner(self):
        async def run():
            unauth = WebsocketCommunicator(
                application, f"/ws/chat/{self.alice_conv.id}/"
            )
            connected, code = await unauth.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4001)

            non_owner = WebsocketCommunicator(
                application,
                f"/ws/chat/{self.bob_conv.id}/?token={self.alice_token}",
            )
            connected, code = await non_owner.connect()
            self.assertFalse(connected)
            self.assertEqual(code, 4004)

        asyncio.run(run())

    def test_ws_streaming_persists_messages_and_handles_stop(self):
        async def run():
            comm = WebsocketCommunicator(
                application,
                f"/ws/chat/{self.alice_conv.id}/?token={self.alice_token}",
            )
            connected, _ = await comm.connect()
            self.assertTrue(connected)

            ready = await comm.receive_json_from()
            self.assertEqual(ready["type"], "connection_ready")
            self.assertIn("llm_available", ready)

            await comm.send_json_to(
                {
                    "type": "user_message",
                    "content": "Explain PostgreSQL indexing best practices for real-time apps",
                    "mode": "simulated",
                }
            )

            events = []
            while True:
                event = await comm.receive_json_from(timeout=10)
                events.append(event)
                if event["type"] == "stream_end":
                    break

            event_types = [e["type"] for e in events]
            self.assertEqual(event_types[0], "conversation_updated")
            self.assertEqual(event_types[1], "stream_start")
            self.assertIn("stream_chunk", event_types)
            self.assertEqual(event_types[-1], "stream_end")
            self.assertFalse(events[-1]["stopped"])
            self.assertEqual(events[-1]["mode"], "simulated")

            # Now test stop_generation mid-stream
            await comm.send_json_to(
                {
                    "type": "user_message",
                    "content": "Write a comprehensive React TypeScript WebSocket guide",
                    "mode": "simulated",
                }
            )
            start_evt = await comm.receive_json_from(timeout=5)
            self.assertEqual(start_evt["type"], "stream_start")
            first_chunk = await comm.receive_json_from(timeout=5)
            self.assertEqual(first_chunk["type"], "stream_chunk")

            await comm.send_json_to({"type": "stop_generation"})

            stop_events = []
            while True:
                evt = await comm.receive_json_from(timeout=5)
                stop_events.append(evt)
                if evt["type"] == "stream_end":
                    break

            self.assertTrue(stop_events[-1]["stopped"])
            self.assertIsNotNone(stop_events[-1]["message_id"])

            await comm.disconnect()

        asyncio.run(run())

        self.alice_conv.refresh_from_db()
        self.assertNotEqual(self.alice_conv.title, "New conversation")
        self.assertLessEqual(len(self.alice_conv.title), 45)
        self.assertEqual(self.alice_conv.messages.count(), 4)
