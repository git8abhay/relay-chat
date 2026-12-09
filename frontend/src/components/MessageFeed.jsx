import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUpRight, Check, Copy } from 'lucide-react';
import MarkdownRenderer from './MarkdownRenderer';
import { formatMessageTime } from '../utils/time';

const STARTER_PROMPTS = [
  {
    title: 'Django Channels vs WSGI',
    prompt: 'Explain how Django Channels handles WebSockets vs WSGI',
  },
  {
    title: 'Keyset pagination in SQL',
    prompt: 'Write a PostgreSQL query for keyset pagination',
  },
  {
    title: 'JWT refresh rotation',
    prompt: 'Design a JWT refresh token rotation flow in React and Axios',
  },
  {
    title: 'Async task cancellation',
    prompt: 'Compare asyncio cancellation patterns in Python for streaming tasks',
  },
];

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Copied message' : 'Copy message'}
      title={copied ? 'Copied' : 'Copy'}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[var(--success)]" aria-hidden="true" />
          <span className="text-[var(--success)]">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" aria-hidden="true" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

export default function MessageFeed({
  conversationId,
  messages,
  loadingMessages,
  onSelectStarterPrompt,
}) {
  const scrollContainerRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const scrollToBottom = useCallback((behavior = 'auto') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    isNearBottomRef.current = nearBottom;
    setShowJumpButton(!nearBottom && messages.length > 0);
  }, [messages.length]);

  // Reset scroll position to bottom when switching conversations
  useEffect(() => {
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    const id = requestAnimationFrame(() => scrollToBottom('auto'));
    return () => cancelAnimationFrame(id);
  }, [conversationId, scrollToBottom]);

  // Auto-scroll when messages arrive or stream chunks append if user is near bottom
  useEffect(() => {
    if (isNearBottomRef.current) {
      scrollToBottom('auto');
    }
  }, [messages, scrollToBottom]);

  const handleJumpToLatest = () => {
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    scrollToBottom('smooth');
  };

  if (loadingMessages) {
    return (
      <div className="flex flex-1 items-center justify-center px-4">
        <div className="w-full max-w-3xl space-y-6 py-8">
          <div className="ml-auto h-12 w-2/5 animate-pulse rounded-xl bg-[var(--border-subtle)]/40" />
          <div className="space-y-2.5">
            <div className="h-4 w-3/4 animate-pulse rounded bg-[var(--border-subtle)]/40" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--border-subtle)]/40" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--border-subtle)]/40" />
          </div>
        </div>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-10">
        <div className="w-full max-w-2xl">
          <div className="mb-8">
            <p className="text-xs font-medium tracking-wider text-[var(--accent)] uppercase">
              Relay Workspace
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              What are we building today?
            </h2>
            <p className="mt-1.5 text-sm text-[var(--text-muted)]">
              Ask an architecture question, draft a query, or debug a snippet. Responses stream live over WebSockets.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {STARTER_PROMPTS.map((item) => (
              <button
                key={item.prompt}
                type="button"
                onClick={() => onSelectStarterPrompt(item.prompt)}
                className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {item.title}
                  </span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]"
                    aria-hidden="true"
                  />
                </div>
                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                  {item.prompt}
                </p>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 py-6 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';

            if (isUser) {
              return (
                <div key={msg.id} className="group flex flex-col items-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[var(--border-subtle)] bg-[var(--bg-user-bubble)] px-4 py-2.5 text-[0.9375rem] leading-relaxed text-[var(--text-primary)] sm:max-w-[75%]">
                    <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 px-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    {msg.created_at && (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {formatMessageTime(msg.created_at)}
                      </span>
                    )}
                    <CopyButton text={msg.content} />
                  </div>
                </div>
              );
            }

            const isLive = msg.mode === 'live';

            return (
              <article key={msg.id} className="group flex flex-col items-start">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                    Relay
                  </span>
                  <span
                    className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                      isLive
                        ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isLive ? 'Live' : 'Simulated'}
                  </span>
                  {msg.stopped && (
                    <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                      Stopped
                    </span>
                  )}
                  {msg.created_at && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {formatMessageTime(msg.created_at)}
                    </span>
                  )}
                  {!msg.isStreaming && msg.content && (
                    <div className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <CopyButton text={msg.content} />
                    </div>
                  )}
                </div>

                <div className="w-full min-w-0">
                  <MarkdownRenderer content={msg.content} isStreaming={Boolean(msg.isStreaming)} />
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {showJumpButton && (
        <div className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center">
          <button
            type="button"
            onClick={handleJumpToLatest}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-sm transition-colors hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Jump to latest</span>
          </button>
        </div>
      )}
    </div>
  );
}
