import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';

export default function Composer({
  onSend,
  onStop,
  isStreaming,
  disabled = false,
}) {
  const [text, setText] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 200);
    el.style.height = `${Math.max(nextHeight, 44)}px`;
  }, [text]);

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming || disabled) return;
    onSend(trimmed);
    setText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = '44px';
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSend = text.trim().length > 0 && !disabled;

  return (
    <div className="shrink-0 bg-[var(--bg-canvas)] px-4 pt-2 pb-4 sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex items-end gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-2xs transition-colors focus-within:border-[var(--border-strong)]">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message Relay..."
            aria-label="Message Relay"
            disabled={disabled}
            className="max-h-[200px] min-h-[44px] flex-1 resize-none bg-transparent px-2.5 py-2.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              title="Stop generating"
              className="mb-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSend}
              aria-label="Send message"
              title="Send message"
              className="mb-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <p className="mt-2 hidden text-center text-[11px] text-[var(--text-muted)]/80 sm:block">
          Press <kbd className="rounded border border-[var(--border-subtle)] px-1 py-0.5 text-[10px]">Enter</kbd> to send,{' '}
          <kbd className="rounded border border-[var(--border-subtle)] px-1 py-0.5 text-[10px]">Shift</kbd> +{' '}
          <kbd className="rounded border border-[var(--border-subtle)] px-1 py-0.5 text-[10px]">Enter</kbd> for a new line
        </p>
      </div>
    </div>
  );
}
