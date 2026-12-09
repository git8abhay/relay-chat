import { useCallback, useEffect, useRef, useState } from 'react';
import apiClient, { getAccessToken, refreshAccessToken, WS_BASE_URL } from '../api/client';

/**
 * Manages the WebSocket lifecycle for an active Relay conversation.
 * Handles JWT query auth, automatic single-shot token refresh on 4001,
 * exponential backoff reconnect on transient drops, streaming callbacks,
 * and React StrictMode cleanup without duplicate sockets.
 */
export function useChatSocket({
  conversationId,
  token,
  onConnectionReady,
  onConversationUpdated,
  onStreamStart,
  onStreamChunk,
  onStreamEnd,
  onError,
  onAuthError,
}) {
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [llmAvailable, setLlmAvailable] = useState(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const socketRef = useRef(null);
  const readyRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const pendingMessagesRef = useRef([]);
  const prevConversationIdRef = useRef(conversationId);
  const attemptedRefreshTokenRef = useRef(null);

  const callbacksRef = useRef({
    onConnectionReady,
    onConversationUpdated,
    onStreamStart,
    onStreamChunk,
    onStreamEnd,
    onError,
    onAuthError,
  });

  useEffect(() => {
    callbacksRef.current = {
      onConnectionReady,
      onConversationUpdated,
      onStreamStart,
      onStreamChunk,
      onStreamEnd,
      onError,
      onAuthError,
    };
  }, [
    onConnectionReady,
    onConversationUpdated,
    onStreamStart,
    onStreamChunk,
    onStreamEnd,
    onError,
    onAuthError,
  ]);

  useEffect(() => {
    const prevId = prevConversationIdRef.current;
    if (prevId && conversationId && prevId !== conversationId) {
      pendingMessagesRef.current = [];
    }
    prevConversationIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId || !token) {
      readyRef.current = false;
      setIsStreaming(false);
      setConnectionStatus('disconnected');
      return;
    }

    let disposed = false;
    let reconnectTimer = null;
    let activeWs = null;
    reconnectAttemptRef.current = 0;
    setIsStreaming(false);

    const flushPendingMessages = (ws) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      while (pendingMessagesRef.current.length > 0) {
        const nextMsg = pendingMessagesRef.current.shift();
        ws.send(
          JSON.stringify({
            type: 'user_message',
            content: nextMsg.content,
            mode: nextMsg.mode,
          }),
        );
      }
    };

    const connect = (isReconnect = false) => {
      if (disposed) return;

      readyRef.current = false;
      setConnectionStatus(isReconnect ? 'reconnecting' : 'connecting');

      const activeToken = getAccessToken() || token;
      if (!activeToken) {
        setConnectionStatus('disconnected');
        pendingMessagesRef.current = [];
        callbacksRef.current.onAuthError?.({ code: 4001 });
        return;
      }

      const url = `${WS_BASE_URL}/ws/chat/${conversationId}/?token=${encodeURIComponent(activeToken)}`;
      const ws = new WebSocket(url);
      activeWs = ws;
      socketRef.current = ws;
      let openedThisAttempt = false;

      ws.onopen = () => {
        if (disposed || socketRef.current !== ws) return;
        openedThisAttempt = true;
      };

      ws.onmessage = (event) => {
        if (disposed || socketRef.current !== ws) return;

        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        switch (payload.type) {
          case 'connection_ready': {
            readyRef.current = true;
            reconnectAttemptRef.current = 0;
            setConnectionStatus('connected');
            setLlmAvailable(Boolean(payload.llm_available));
            callbacksRef.current.onConnectionReady?.(payload);
            flushPendingMessages(ws);
            break;
          }
          case 'conversation_updated': {
            callbacksRef.current.onConversationUpdated?.(payload);
            break;
          }
          case 'stream_start': {
            setIsStreaming(true);
            callbacksRef.current.onStreamStart?.(payload);
            break;
          }
          case 'stream_chunk': {
            callbacksRef.current.onStreamChunk?.(payload);
            break;
          }
          case 'stream_end': {
            setIsStreaming(false);
            callbacksRef.current.onStreamEnd?.(payload);
            break;
          }
          case 'error': {
            callbacksRef.current.onError?.(payload);
            break;
          }
          default:
            break;
        }
      };

      ws.onerror = () => {
        // Reconnect and status handling occur reliably in onclose
      };

      ws.onclose = (event) => {
        if (disposed) return;

        if (socketRef.current === ws) {
          socketRef.current = null;
        }
        readyRef.current = false;
        setIsStreaming(false);

        // Daphne rejects unaccepted sockets (4001/4004) with HTTP 403 WSREJECT, which browsers report as code 1006 before onopen.
        const scheduleReconnect = () => {
          const attempt = reconnectAttemptRef.current;
          const baseDelay = Math.min(1000 * 2 ** attempt, 15000);
          const jitter = Math.floor(Math.random() * 250);
          reconnectAttemptRef.current = attempt + 1;
          setConnectionStatus('reconnecting');

          reconnectTimer = setTimeout(() => {
            if (!disposed) {
              connect(true);
            }
          }, baseDelay + jitter);
        };

        if (event.code === 4001) {
          if (attemptedRefreshTokenRef.current !== activeToken) {
            attemptedRefreshTokenRef.current = activeToken;
            setConnectionStatus('reconnecting');
            refreshAccessToken()
              .then((nextToken) => {
                if (disposed) return;
                if (nextToken === activeToken) {
                  setConnectionStatus('disconnected');
                  pendingMessagesRef.current = [];
                  callbacksRef.current.onAuthError?.(event);
                }
              })
              .catch((err) => {
                if (disposed) return;
                if (!err?.response) {
                  scheduleReconnect();
                  return;
                }
                setConnectionStatus('disconnected');
                pendingMessagesRef.current = [];
                callbacksRef.current.onAuthError?.(event);
              });
            return;
          }

          setConnectionStatus('disconnected');
          pendingMessagesRef.current = [];
          callbacksRef.current.onAuthError?.(event);
          return;
        }

        if (event.code === 4004 || event.code === 1000) {
          setConnectionStatus('disconnected');
          pendingMessagesRef.current = [];
          return;
        }

        if (event.code === 1006 && !openedThisAttempt) {
          if (attemptedRefreshTokenRef.current !== activeToken) {
            attemptedRefreshTokenRef.current = activeToken;
            setConnectionStatus('reconnecting');
            refreshAccessToken()
              .then((nextToken) => {
                if (disposed) return;
                // If token didn't change (e.g. token was already valid and 403 came from 4004), verify conversation
                if (nextToken === activeToken) {
                  scheduleReconnect();
                }
              })
              .catch((err) => {
                if (disposed) return;
                if (!err?.response) {
                  scheduleReconnect();
                  return;
                }
                setConnectionStatus('disconnected');
                pendingMessagesRef.current = [];
                callbacksRef.current.onAuthError?.(event);
              });
            return;
          }

          // Already refreshed once and still rejected before handshake: check if conversation exists (4004 vs transient)
          apiClient
            .get(`/api/conversations/${conversationId}/`)
            .then(() => {
              if (!disposed) scheduleReconnect();
            })
            .catch((err) => {
              if (disposed) return;
              if (err?.response?.status === 404 || err?.response?.status === 401) {
                setConnectionStatus('disconnected');
                pendingMessagesRef.current = [];
                if (err?.response?.status === 401) {
                  callbacksRef.current.onAuthError?.(event);
                }
              } else {
                scheduleReconnect();
              }
            });
          return;
        }

        scheduleReconnect();
      };
    };

    connect(false);

    return () => {
      disposed = true;
      readyRef.current = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      if (socketRef.current === activeWs) {
        socketRef.current = null;
      }
      if (activeWs) {
        activeWs.onopen = null;
        activeWs.onmessage = null;
        activeWs.onerror = null;
        activeWs.onclose = null;
        if (
          activeWs.readyState === WebSocket.OPEN ||
          activeWs.readyState === WebSocket.CONNECTING
        ) {
          activeWs.close(1000, 'Cleanup');
        }
      }
    };
  }, [conversationId, token]);

  const sendMessage = useCallback((content, mode = 'auto') => {
    const trimmed = (content || '').trim();
    if (!trimmed) return false;

    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && readyRef.current) {
      ws.send(
        JSON.stringify({
          type: 'user_message',
          content: trimmed,
          mode,
        }),
      );
      return true;
    }

    pendingMessagesRef.current.push({ content: trimmed, mode });
    return true;
  }, []);

  const stopGeneration = useCallback(() => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'stop_generation' }));
    }
  }, []);

  return {
    connectionStatus,
    llmAvailable,
    isStreaming,
    sendMessage,
    stopGeneration,
  };
}
