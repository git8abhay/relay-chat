# Relay

Real-time streaming chatbot built with **Django**, **Django Channels (ASGI)**, **PostgreSQL**, and **React** — featuring JWT-authenticated WebSockets and dual-mode (Live LLM + Simulated) token streaming.

[![Architecture diagram of git8abhay/relay-chat](https://gitdiagram.com/git8abhay/relay-chat/diagram.png)](https://gitdiagram.com/git8abhay/relay-chat?utm_source=readme&utm_medium=picture)
---

## Key Features

- **Real-time WebSocket streaming:** Token-by-token responses over Django Channels with mid-stream cancellation (`stop_generation`) and partial output persistence.
- **Smooth 60fps rendering:** Frontend adaptive `requestAnimationFrame` smoothing buffer (`ChatPage.jsx`) prevents bursty multi-word jumps from live LLM APIs while staying synced with `stream_end`.
- **Dual-mode response engine:** Switch live between **Live API** (OpenRouter, OpenAI, or Gemini) and **Simulated** mode (grounded engineering responses with automatic fallback if no key is configured).
- **JWT authentication & session resilience:** Email/password auth with Axios `401` single-flight token refresh, cross-tab `localStorage` sync, and automatic WebSocket handshake recovery on expired tokens.
- **Persistent workspace:** PostgreSQL-backed conversation history, search/filter, inline rename, delete, GFM Markdown with per-block code copy, smart auto-scroll, and Warm Stone / Soft Charcoal dual themes.

---

## Architecture Overview

### Why ASGI (Daphne + Django Channels) over WSGI
Traditional WSGI is synchronous and bound to a single request-response cycle per worker thread, making it unsuitable for long-lived, bidirectional connections. Relay runs on **ASGI** (`daphne` + `channels`) via `ProtocolTypeRouter` in `backend/config/asgi.py`:
- **HTTP (`"http"`):** Handled by Django and Django REST Framework for authentication (`/api/auth/*`) and conversation CRUD (`/api/conversations/*`).
- **WebSockets (`"websocket"`):** Handled asynchronously by `ChatConsumer` (`backend/chat/consumers.py`), keeping connections open for low-latency token streaming while concurrently listening for `stop_generation` frames.

### JWT WebSocket Authentication
Because the browser `WebSocket` API does not support custom `Authorization` headers during the upgrade handshake, Relay passes the short-lived JWT access token via query string:
1. Client connects to `ws://localhost:8000/ws/chat/<conversation_id>/?token=<access_jwt>`.
2. `JWTAuthMiddleware` (`backend/chat/middleware.py`) validates the `SimpleJWT` access token and attaches the user to `scope["user"]`.
3. `ChatConsumer.connect()` rejects unauthorized sockets (`4001`) and non-owned or missing conversations (`4004`) before `accept()`, which Daphne returns as `WSREJECT` (`HTTP 403` / browser close code `1006`).
4. On the frontend, `useChatSocket` (`frontend/src/hooks/useChatSocket.js`) detects pre-handshake auth rejections (`4001` or `1006` before `onopen`), performs a single deduplicated token refresh via `POST /api/auth/token/refresh/`, and reconnects transparently—or redirects to `/login` if the refresh token is invalid/expired.

### Dual-Mode Streaming (`Live API` & `Simulated`)
Inside `ChatConsumer`, generation runs in an `asyncio.Task` so the consumer's `receive()` loop stays unblocked:
- **Live API (`live`):** When `LLM_API_KEY` is configured (`LLM_PROVIDER` set to `openai` or `gemini`), `backend/chat/services/streamer.py` streams Server-Sent Events asynchronously via `httpx.AsyncClient`. If the upstream call fails or no key is set, it falls back cleanly to Simulated mode.
- **Simulated (`simulated`):** Streams grounded technical Markdown responses at a steady cadence over the exact same WebSocket event contract so streaming, persistence, and cancellation can be verified without external API keys.

---

## Prerequisites

- **Docker & Docker Compose** (for PostgreSQL 16)
- **Python 3.12+**
- **Node.js 20+** and **npm**

---

## Quick Start

### 1. Start PostgreSQL
```bash
docker compose up -d
```

### 2. Backend Setup (`http://localhost:8000`)
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
python manage.py migrate
python manage.py seed_demo

daphne -b 0.0.0.0 -p 8000 config.asgi:application
```

#### Optional Live LLM Configuration (`backend/.env`)
- **OpenRouter (OpenAI-compatible):**
  ```env
  LLM_PROVIDER=openai
  LLM_API_KEY=sk-or-v1-...
  LLM_MODEL=google/gemma-4-26b-a4b-it:free
  LLM_BASE_URL=https://openrouter.ai/api/v1
  ```
- **OpenAI:**
  ```env
  LLM_PROVIDER=openai
  LLM_API_KEY=sk-...
  LLM_MODEL=gpt-4o-mini
  LLM_BASE_URL=
  ```
- **Google Gemini:**
  ```env
  LLM_PROVIDER=gemini
  LLM_API_KEY=AIza...
  LLM_MODEL=gemini-2.5-flash
  LLM_BASE_URL=
  ```

> Restart Daphne after updating `backend/.env` so environment changes take effect.

### 3. Frontend Setup (`http://localhost:5173`)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

### Demo Credentials
- **Email:** `demo@relay.dev`
- **Password:** `DemoPass123!`

You can also click **Use demo account** on `/login` to auto-fill these credentials.

---

## WebSocket Event Contract

Endpoint: `ws/chat/<uuid:conversation_id>/?token=<access_jwt>`

### Client → Server

| Event Type | Payload | Description |
| --- | --- | --- |
| `user_message` | `{ "type": "user_message", "content": "...", "mode": "auto" \| "live" \| "simulated" }` | Persists the user prompt in PostgreSQL, auto-titles new conversations, and starts an async streaming task. |
| `stop_generation` | `{ "type": "stop_generation" }` | Cancels the active `asyncio.Task`, persists any partial assistant output, and emits `stream_end` (`stopped: true`). |

### Server → Client

| Event Type | Payload | Description |
| --- | --- | --- |
| `connection_ready` | `{ "type": "connection_ready", "llm_available": boolean }` | Sent immediately after handshake acceptance; indicates whether a backend `LLM_API_KEY` is configured. |
| `conversation_updated` | `{ "type": "conversation_updated", "title": "..." }` | Emitted when the first prompt auto-generates a title for a `"New conversation"`. |
| `stream_start` | `{ "type": "stream_start", "message_id": "<temp_uuid>", "mode": "live" \| "simulated" }` | Signals the beginning of an assistant reply stream. |
| `stream_chunk` | `{ "type": "stream_chunk", "delta": "..." }` | Incremental text/Markdown token delta for the active assistant message. |
| `stream_end` | `{ "type": "stream_end", "message_id": "<saved_uuid \| null>", "mode": "live" \| "simulated", "stopped": boolean }` | Signals completion (or interruption) after the assistant message has been persisted to PostgreSQL. |
| `error` | `{ "type": "error", "detail": "..." }` | Reports validation, JSON parsing, or upstream generation errors without crashing the socket. |

---

## Running Tests & Production Build

```bash
# Backend test suite (REST auth, conversation CRUD/isolation, streamer, Channels WebSocket tests)
cd backend && ./venv/bin/python manage.py test

# Frontend production bundle
cd frontend && npm run build
```
