import asyncio
import json
import logging
import os
import re

import httpx

logger = logging.getLogger(__name__)

LLM_TIMEOUT = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)


def is_llm_configured():
    api_key = os.environ.get("LLM_API_KEY", "").strip()
    if not api_key:
        return False
    provider = os.environ.get("LLM_PROVIDER", "").strip().lower()
    return provider in ("", "gemini", "openai")


async def _stream_gemini(messages_history, api_key):
    model = os.environ.get("LLM_MODEL", "").strip() or "gemini-2.5-flash"
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:streamGenerateContent?alt=sse"
    )
    headers = {
        "x-goog-api-key": api_key,
        "Content-Type": "application/json",
    }
    contents = [
        {
            "role": "model" if msg.get("role") == "assistant" else "user",
            "parts": [{"text": msg["content"]}],
        }
        for msg in messages_history
        if msg.get("content")
    ]

    async with httpx.AsyncClient(timeout=LLM_TIMEOUT) as client:
        async with client.stream(
            "POST",
            url,
            headers=headers,
            json={"contents": contents},
        ) as response:
            if response.status_code >= 400:
                body = await response.aread()
                raise RuntimeError(
                    f"Gemini returned HTTP {response.status_code}: {body.decode('utf-8', 'ignore')[:200]}"
                )

            async for raw_line in response.aiter_lines():
                line = raw_line.strip()
                if not line.startswith("data:"):
                    continue
                payload_str = line[5:].strip()
                if not payload_str or payload_str == "[DONE]":
                    continue
                payload = json.loads(payload_str)
                candidates = payload.get("candidates") or []
                if not candidates:
                    continue
                parts = candidates[0].get("content", {}).get("parts") or []
                text = "".join(part.get("text", "") for part in parts)
                if text:
                    yield text


async def _stream_openai(messages_history, api_key):
    model = os.environ.get("LLM_MODEL", "").strip() or "gpt-4o-mini"
    base_url = (
        os.environ.get("LLM_BASE_URL", "").strip().rstrip("/")
        or "https://api.openai.com/v1"
    )
    url = (
        base_url
        if base_url.endswith("/chat/completions")
        else f"{base_url}/chat/completions"
    )
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    messages = [
        {"role": msg["role"], "content": msg["content"]}
        for msg in messages_history
        if msg.get("content")
    ]

    async with httpx.AsyncClient(timeout=LLM_TIMEOUT) as client:
        async with client.stream(
            "POST",
            url,
            headers=headers,
            json={"model": model, "messages": messages, "stream": True},
        ) as response:
            if response.status_code >= 400:
                body = await response.aread()
                raise RuntimeError(
                    f"OpenAI-compatible endpoint returned HTTP {response.status_code}: "
                    f"{body.decode('utf-8', 'ignore')[:200]}"
                )

            async for raw_line in response.aiter_lines():
                line = raw_line.strip()
                if not line.startswith("data:"):
                    continue
                payload_str = line[5:].strip()
                if not payload_str:
                    continue
                if payload_str == "[DONE]":
                    break
                payload = json.loads(payload_str)
                choices = payload.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta", {}).get("content")
                if delta:
                    yield delta


async def _stream_live(messages_history, api_key):
    provider = os.environ.get("LLM_PROVIDER", "").strip().lower()
    if provider == "gemini":
        async for chunk in _stream_gemini(messages_history, api_key):
            yield chunk
        return

    if provider in ("", "openai"):
        async for chunk in _stream_openai(messages_history, api_key):
            yield chunk
        return

    raise ValueError(f"Unsupported LLM_PROVIDER: {provider}")


def _extract_topic_phrase(prompt):
    cleaned = " ".join(prompt.strip().split())
    if len(cleaned) <= 72:
        return cleaned
    return f"{cleaned[:69].rstrip()}..."


def _build_simulated_reply(messages_history):
    last_prompt = ""
    for msg in reversed(messages_history):
        if msg.get("role") == "user":
            last_prompt = msg.get("content", "").strip()
            break

    lower = last_prompt.lower()
    is_followup = sum(1 for m in messages_history if m.get("role") == "user") > 1

    if re.match(r"^(hi|hello|hey|yo|sup|good\s+(morning|afternoon|evening))\b", lower):
        return (
            "Hey! What are we working on? Feel free to drop a snippet, a SQL query, "
            "or a bug you're chasing and we can dig into it."
        )

    if any(kw in lower for kw in ("keyset", "pagination", "postgres", "sql", "index", "query")):
        return (
            "With keyset (cursor) pagination, you filter by the last seen row instead of counting and discarding rows with `OFFSET`:\n\n"
            "```sql\n"
            "SELECT id, title, created_at\n"
            "FROM conversations\n"
            "WHERE user_id = $1\n"
            "  AND (created_at, id) < ($2, $3)\n"
            "ORDER BY created_at DESC, id DESC\n"
            "LIMIT 20;\n"
            "```\n\n"
            "Make sure there's a matching composite index so Postgres can do an index-only backward scan:\n\n"
            "```sql\n"
            "CREATE INDEX idx_conv_user_cursor\n"
            "ON conversations (user_id, created_at DESC, id DESC);\n"
            "```\n\n"
            "Including `id` as a tie-breaker avoids skipping or duplicating rows when two records share the exact same `created_at` timestamp."
        )

    if any(kw in lower for kw in ("channels", "wsgi", "asgi")):
        return (
            "WSGI is strictly synchronous—one request comes in, blocks a worker thread until the response finishes, and closes. "
            "That breaks down for WebSockets because an open socket can sit idle for minutes while waiting to push or receive frames.\n\n"
            "Django Channels runs on **ASGI** (`Daphne` / `Uvicorn`) instead:\n\n"
            "- `ProtocolTypeRouter` splits incoming traffic by protocol (`http` goes to standard Django views; `websocket` goes to `AsyncWebsocketConsumer`).\n"
            "- Everything runs on an `asyncio` event loop, so thousands of open sockets don't tie up OS threads.\n"
            "- Inside a consumer, you can run generation in a background `asyncio.Task` so `receive()` stays free to handle a `stop_generation` frame mid-stream."
        )

    if any(kw in lower for kw in ("jwt", "refresh", "401", "auth", "interceptor")):
        return (
            "The trickiest part of JWT refresh in a React client isn't the `401` retry itself—it's preventing five concurrent API calls from firing five separate refresh requests.\n\n"
            "Keep a single module-level `refreshPromise` in your Axios client:\n\n"
            "```js\n"
            "let refreshPromise = null;\n\n"
            "async function refreshAccessToken() {\n"
            "  if (!refreshPromise) {\n"
            "    refreshPromise = axios\n"
            "      .post('/api/auth/token/refresh/', { refresh: getRefreshToken() })\n"
            "      .then((res) => {\n"
            "        setTokens(res.data);\n"
            "        return res.data.access;\n"
            "      })\n"
            "      .finally(() => {\n"
            "        refreshPromise = null;\n"
            "      });\n"
            "  }\n"
            "  return refreshPromise;\n"
            "}\n"
            "```\n\n"
            "That way, if three requests fail with `401` at the same time, they all await the same refresh call and replay with the new access token."
        )

    if any(
        kw in lower
        for kw in (
            "react",
            "typescript",
            "tsx",
            "jsx",
            "websocket",
            "frontend",
            "hook",
            "useeffect",
        )
    ):
        return (
            "In React 18/19 StrictMode, effects mount, unmount, and remount immediately in dev, which often leaves behind ghost WebSockets if cleanup isn't careful.\n\n"
            "Track a local `disposed` flag per effect run and detach handlers before closing:\n\n"
            "```tsx\n"
            "useEffect(() => {\n"
            "  let disposed = false;\n"
            "  const ws = new WebSocket(`${wsUrl}?token=${accessToken}`);\n\n"
            "  ws.onmessage = (event) => {\n"
            "    if (disposed) return;\n"
            "    const payload = JSON.parse(event.data);\n"
            "    if (payload.type === \"stream_chunk\") {\n"
            "      appendDelta(payload.delta);\n"
            "    }\n"
            "  };\n\n"
            "  return () => {\n"
            "    disposed = true;\n"
            "    ws.onmessage = null;\n"
            "    ws.onclose = null;\n"
            "    ws.close(1000, \"Cleanup\");\n"
            "  };\n"
            "}, [conversationId, accessToken]);\n"
            "```\n\n"
            "Detaching `onclose` during cleanup also prevents your reconnect backoff timer from firing when switching conversations."
        )

    if any(
        kw in lower
        for kw in (
            "python",
            "django",
            "async",
            "taskgroup",
            "code",
            "function",
            "bug",
            "error",
            "api",
            "script",
        )
    ):
        return (
            "When cancelling an `asyncio` stream in Python, the main pitfall is swallowing `asyncio.CancelledError` inside a broad `except Exception`—no, wait, in Python 3.8+ `CancelledError` inherits from `BaseException`, so it escapes `except Exception`, **unless** you catch `BaseException` or swallow it inside `finally`.\n\n"
            "Keep the cancellation boundary explicit:\n\n"
            "```python\n"
            "async def stream_task(history):\n"
            "    chunks = []\n"
            "    try:\n"
            "        async for _, delta in stream_response(history):\n"
            "            chunks.append(delta)\n"
            "            await send_chunk(delta)\n"
            "    except asyncio.CancelledError:\n"
            "        # Let task cancellation propagate after any quick state flush\n"
            "        raise\n"
            "    return \"\".join(chunks)\n"
            "```\n\n"
            "If you have a specific traceback or snippet that's misbehaving, paste it in and we can look at the exact line."
        )

    if is_followup:
        return (
            "Got it. If you want to test that end-to-end, check the network/WebSocket frames in DevTools first—half the time what looks like a state bug is actually an out-of-order event or a stale closure holding an old ID.\n\n"
            "Want to walk through a specific file or narrow down the failure case?"
        )

    return (
        f"I'm running in **Simulated** mode right now (no external LLM call), so I don't have a live model answering \"{ _extract_topic_phrase(last_prompt) }\" directly.\n\n"
        "Switch the engine toggle in the top bar to **Live API** (with `LLM_API_KEY` set in `backend/.env`) for live model responses, or ask about SQL pagination, Django Channels, JWT refresh, React WebSockets, or Python `asyncio` to see a full technical example here."
    )


async def _stream_simulated(messages_history):
    reply = _build_simulated_reply(messages_history)
    # Yield steady, small word/whitespace slices at a uniform ~22ms cadence for smooth rendering
    tokens = re.findall(r"\S+\s*|\n+", reply)
    for token in tokens:
        await asyncio.sleep(0.022)
        yield token


async def stream_response(messages_history, requested_mode="auto"):
    """Yield (active_mode, delta) chunks from live LLM or simulated fallback."""
    api_key = os.environ.get("LLM_API_KEY", "").strip()
    should_try_live = bool(api_key) and requested_mode != "simulated"

    if should_try_live:
        yielded_any = False
        try:
            async for delta in _stream_live(messages_history, api_key):
                yielded_any = True
                yield ("live", delta)
            if yielded_any:
                return
            logger.warning("Live LLM returned an empty stream; falling back to simulated mode.")
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Live LLM stream failed (%s); falling back to simulated mode.", exc)
            if yielded_any:
                yield ("simulated", "\n\n")

    async for delta in _stream_simulated(messages_history):
        yield ("simulated", delta)
