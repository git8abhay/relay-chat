import { PanelLeft } from 'lucide-react';

function StatusPill({ status, hasConversation }) {
  if (!hasConversation) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/60" aria-hidden="true" />
        <span>Ready</span>
      </div>
    );
  }

  const config = {
    connected: {
      dot: 'bg-[var(--success)]',
      label: 'Live',
      text: 'text-[var(--text-primary)]',
    },
    connecting: {
      dot: 'bg-[var(--warning)] animate-pulse',
      label: 'Connecting',
      text: 'text-[var(--text-muted)]',
    },
    reconnecting: {
      dot: 'bg-[var(--warning)] animate-pulse',
      label: 'Reconnecting',
      text: 'text-[var(--warning)]',
    },
    disconnected: {
      dot: 'bg-[var(--text-muted)]',
      label: 'Offline',
      text: 'text-[var(--text-muted)]',
    },
  }[status] || {
    dot: 'bg-[var(--text-muted)]',
    label: 'Offline',
    text: 'text-[var(--text-muted)]',
  };

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium ${config.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} aria-hidden="true" />
      <span>{config.label}</span>
    </div>
  );
}

export default function TopBar({
  title,
  sidebarOpen,
  onToggleSidebar,
  engineMode,
  onChangeEngineMode,
  llmAvailable,
  connectionStatus,
  hasConversation,
}) {
  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <h1 className="truncate text-sm font-medium text-[var(--text-primary)]">
          {title || 'New conversation'}
        </h1>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {/* Engine Mode Switcher */}
        <div
          role="group"
          aria-label="Response engine mode"
          title={
            llmAvailable === false
              ? 'Backend LLM_API_KEY is not configured — Live API falls back to Simulated'
              : llmAvailable === true
                ? 'Backend Live LLM API is configured'
                : 'Select response engine mode'
          }
          className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5 text-xs"
        >
          <button
            type="button"
            onClick={() => onChangeEngineMode('live')}
            aria-pressed={engineMode === 'live'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
              engineMode === 'live'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                llmAvailable === true
                  ? 'bg-[var(--success)]'
                  : llmAvailable === false
                    ? 'border border-[var(--text-muted)]/70'
                    : 'bg-[var(--text-muted)]/50'
              }`}
            />
            <span>Live API</span>
            {llmAvailable === false && (
              <span className="hidden text-[10px] font-normal text-[var(--text-muted)] sm:inline">
                (fallback)
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeEngineMode('simulated')}
            aria-pressed={engineMode === 'simulated'}
            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
              engineMode === 'simulated'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Simulated
          </button>
        </div>

        <StatusPill status={connectionStatus} hasConversation={hasConversation} />
      </div>
    </header>
  );
}
