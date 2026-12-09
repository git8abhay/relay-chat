import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, X } from 'lucide-react';
import apiClient, { extractApiError, triggerAuthFailure } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useChatSocket } from '../hooks/useChatSocket';
import Sidebar from '../components/Sidebar';
import TopBar from '../components/TopBar';
import MessageFeed from '../components/MessageFeed';
import Composer from '../components/Composer';

export default function ChatPage() {
  const { user, accessToken, logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialConversationId = searchParams.get('c') || null;

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);

  const [activeConversationId, setActiveConversationId] = useState(initialConversationId);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(Boolean(initialConversationId));

  const [engineMode, setEngineMode] = useState('live');
  const userSelectedModeRef = useRef(false);
  const [bannerError, setBannerError] = useState('');

  // Keep track of streaming assistant message ID so chunk updates target the exact message
  const streamingMessageIdRef = useRef(null);
  // Adaptive 60fps smoothing buffer for incoming stream_chunk deltas
  const streamBufferRef = useRef('');
  const rafIdRef = useRef(null);
  // Skip reloading messages from API right after creating a brand-new conversation locally
  const skipNextFetchRef = useRef(false);
  // Prevent duplicate conversation creation on rapid double-clicks / double Enter
  const creatingConversationRef = useRef(false);

  const cancelScheduledDrain = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cancelScheduledDrain();
  }, [cancelScheduledDrain]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId) || null;

  // Fetch conversation list on mount
  useEffect(() => {
    let active = true;
    setLoadingConversations(true);
    apiClient
      .get('/api/conversations/')
      .then((res) => {
        if (!active) return;
        setConversations(Array.isArray(res.data) ? res.data : []);
      })
      .catch((err) => {
        if (!active) return;
        setBannerError(extractApiError(err, 'Failed to load conversations.'));
      })
      .finally(() => {
        if (active) setLoadingConversations(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Sync URL query param ?c=<conversationId>
  useEffect(() => {
    const currentParam = searchParams.get('c') || null;
    if (activeConversationId !== currentParam) {
      if (activeConversationId) {
        setSearchParams({ c: activeConversationId }, { replace: true });
      } else if (currentParam) {
        setSearchParams({}, { replace: true });
      }
    }
  }, [activeConversationId, searchParams, setSearchParams]);

  // Fetch messages whenever activeConversationId changes
  useEffect(() => {
    cancelScheduledDrain();
    streamBufferRef.current = '';

    if (!activeConversationId) {
      setMessages([]);
      setLoadingMessages(false);
      streamingMessageIdRef.current = null;
      return;
    }

    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      setLoadingMessages(false);
      return;
    }

    let active = true;
    streamingMessageIdRef.current = null;
    setLoadingMessages(true);
    setBannerError('');

    apiClient
      .get(`/api/conversations/${activeConversationId}/`)
      .then((res) => {
        if (!active) return;
        const conv = res.data;
        setMessages(Array.isArray(conv.messages) ? conv.messages : []);
        // Ensure sidebar entry title is fresh
        setConversations((prev) =>
          prev.map((item) =>
            item.id === conv.id
              ? { ...item, title: conv.title, updated_at: conv.updated_at }
              : item,
          ),
        );
      })
      .catch((err) => {
        if (!active) return;
        if (err?.response?.status === 404) {
          setActiveConversationId(null);
          setMessages([]);
          setBannerError('That conversation was not found or has been deleted.');
        } else {
          setBannerError(extractApiError(err, 'Failed to load conversation history.'));
        }
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });

    return () => {
      active = false;
    };
  }, [activeConversationId]);

  const handleConnectionReady = useCallback((payload) => {
    if (!userSelectedModeRef.current && typeof payload.llm_available === 'boolean') {
      setEngineMode(payload.llm_available ? 'live' : 'simulated');
    }
  }, []);

  const handleConversationUpdated = useCallback(
    (payload) => {
      if (!activeConversationId || !payload.title) return;
      const now = new Date().toISOString();
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? { ...conv, title: payload.title, updated_at: now }
            : conv,
        ),
      );
    },
    [activeConversationId],
  );

  const handleStreamStart = useCallback(
    (payload) => {
      cancelScheduledDrain();
      streamBufferRef.current = '';
      const tempId = payload.message_id || `assistant-${Date.now()}`;
      streamingMessageIdRef.current = tempId;

      setMessages((prev) => [
        ...prev,
        {
          id: tempId,
          role: 'assistant',
          content: '',
          mode: payload.mode || 'simulated',
          created_at: new Date().toISOString(),
          isStreaming: true,
        },
      ]);
    },
    [cancelScheduledDrain],
  );

  const drainStreamBuffer = useCallback(() => {
    rafIdRef.current = null;
    const pending = streamBufferRef.current;
    const targetId = streamingMessageIdRef.current;
    if (!pending || !targetId) return;

    const stepSize =
      pending.length > 240
        ? Math.ceil(pending.length / 8)
        : pending.length > 60
          ? Math.ceil(pending.length / 10)
          : Math.min(pending.length, 3);

    const slice = pending.slice(0, stepSize);
    streamBufferRef.current = pending.slice(stepSize);

    setMessages((prev) =>
      prev.map((msg) => (msg.id === targetId ? { ...msg, content: `${msg.content}${slice}` } : msg)),
    );

    if (streamBufferRef.current.length > 0) {
      rafIdRef.current = requestAnimationFrame(drainStreamBuffer);
    }
  }, []);

  const handleStreamChunk = useCallback(
    (payload) => {
      const delta = payload.delta;
      if (!delta || !streamingMessageIdRef.current) return;

      streamBufferRef.current += delta;
      if (rafIdRef.current === null) {
        rafIdRef.current = requestAnimationFrame(drainStreamBuffer);
      }
    },
    [drainStreamBuffer],
  );

  const handleStreamEnd = useCallback(
    (payload) => {
      cancelScheduledDrain();
      const remaining = streamBufferRef.current;
      streamBufferRef.current = '';

      const targetId = streamingMessageIdRef.current;
      streamingMessageIdRef.current = null;
      const now = new Date().toISOString();

      setMessages((prev) => {
        if (!targetId) return prev;
        return prev
          .map((msg) => {
            if (msg.id !== targetId) return msg;
            return {
              ...msg,
              content: remaining ? `${msg.content}${remaining}` : msg.content,
              id: payload.message_id || msg.id,
              mode: payload.mode || msg.mode,
              stopped: Boolean(payload.stopped),
              isStreaming: false,
            };
          })
          .filter(
            (msg) =>
              !(
                msg.id === (payload.message_id || targetId) &&
                msg.role === 'assistant' &&
                !msg.content.trim()
              ),
          );
      });

      if (activeConversationId) {
        setConversations((prev) => {
          const updated = prev.map((conv) =>
            conv.id === activeConversationId ? { ...conv, updated_at: now } : conv,
          );
          return [...updated].sort(
            (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
          );
        });
      }
    },
    [activeConversationId, cancelScheduledDrain],
  );

  const handleSocketError = useCallback((payload) => {
    setBannerError(payload?.detail || 'WebSocket error occurred.');
  }, []);

  const handleAuthError = useCallback(() => {
    triggerAuthFailure('Your session expired. Please sign in again.');
  }, []);

  const { connectionStatus, llmAvailable, isStreaming, sendMessage, stopGeneration } =
    useChatSocket({
      conversationId: activeConversationId,
      token: accessToken,
      onConnectionReady: handleConnectionReady,
      onConversationUpdated: handleConversationUpdated,
      onStreamStart: handleStreamStart,
      onStreamChunk: handleStreamChunk,
      onStreamEnd: handleStreamEnd,
      onError: handleSocketError,
      onAuthError: handleAuthError,
    });

  const handleSelectEngineMode = (mode) => {
    userSelectedModeRef.current = true;
    setEngineMode(mode);
  };

  const handleNewChat = () => {
    setBannerError('');
    setActiveConversationId(null);
    setMessages([]);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleSelectConversation = (id) => {
    setBannerError('');
    if (id !== activeConversationId) {
      setActiveConversationId(id);
    }
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleRenameConversation = async (id, title) => {
    try {
      const res = await apiClient.patch(`/api/conversations/${id}/`, { title });
      setConversations((prev) =>
        prev.map((conv) => (conv.id === id ? { ...conv, ...res.data } : conv)),
      );
    } catch (err) {
      setBannerError(extractApiError(err, 'Could not rename conversation.'));
    }
  };

  const handleDeleteConversation = async (id) => {
    try {
      await apiClient.delete(`/api/conversations/${id}/`);
      setConversations((prev) => prev.filter((conv) => conv.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      setBannerError(extractApiError(err, 'Could not delete conversation.'));
    }
  };

  const handleSendMessage = async (content) => {
    const trimmed = content.trim();
    if (!trimmed || creatingConversationRef.current) return;
    setBannerError('');

    let targetConversationId = activeConversationId;

    if (!targetConversationId) {
      creatingConversationRef.current = true;
      try {
        const res = await apiClient.post('/api/conversations/', {});
        const created = res.data;
        targetConversationId = created.id;
        skipNextFetchRef.current = true;
        setConversations((prev) => [created, ...prev]);
        setActiveConversationId(created.id);
      } catch (err) {
        setBannerError(extractApiError(err, 'Could not start a new conversation.'));
        return;
      } finally {
        creatingConversationRef.current = false;
      }
    }

    const optimisticUserMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      content: trimmed,
      mode: engineMode,
      created_at: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMessage]);
    sendMessage(trimmed, engineMode);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        conversations={conversations}
        activeConversationId={activeConversationId}
        loadingList={loadingConversations}
        user={user}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onLogout={logout}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={activeConversation?.title || 'New conversation'}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          engineMode={engineMode}
          onChangeEngineMode={handleSelectEngineMode}
          llmAvailable={llmAvailable}
          connectionStatus={connectionStatus}
          hasConversation={Boolean(activeConversationId)}
        />

        {bannerError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-[var(--danger)]/25 bg-[var(--danger-soft)] px-4 py-2 text-xs text-[var(--danger)]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError('')}
              aria-label="Dismiss error"
              className="rounded p-0.5 hover:bg-[var(--danger)]/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <MessageFeed
          conversationId={activeConversationId}
          messages={messages}
          loadingMessages={loadingMessages}
          onSelectStarterPrompt={handleSendMessage}
        />

        <Composer
          onSend={handleSendMessage}
          onStop={stopGeneration}
          isStreaming={isStreaming}
          disabled={loadingMessages}
        />
      </div>
    </div>
  );
}
