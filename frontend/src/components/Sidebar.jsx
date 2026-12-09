import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import { formatRelativeTime } from '../utils/time';

function getUserInitials(user) {
  if (!user) return 'U';
  const name = (user.first_name || '').trim();
  if (name) {
    const parts = name.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const email = (user.email || user.username || 'U').trim();
  return email.slice(0, 2).toUpperCase();
}

export default function Sidebar({
  isOpen,
  onCloseMobile,
  conversations,
  activeConversationId,
  loadingList,
  user,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onLogout,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const renameInputRef = useRef(null);

  useEffect(() => {
    if (editingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (conv) =>
        (conv.title || '').toLowerCase().includes(q) ||
        (conv.last_message_preview || '').toLowerCase().includes(q),
    );
  }, [conversations, searchQuery]);

  const startRename = (conv, e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setEditingTitle(conv.title || '');
  };

  const commitRename = async (conv) => {
    const trimmed = editingTitle.trim();
    setEditingId(null);
    if (!trimmed || trimmed === conv.title) return;
    await onRenameConversation(conv.id, trimmed);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const handleRequestDelete = (id, e) => {
    e.stopPropagation();
    setEditingId(null);
    setConfirmDeleteId(id);
  };

  const handleConfirmDelete = async (id, e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    await onDeleteConversation(id);
  };

  const handleCancelDelete = (e) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
  };

  const sidebarContent = (
    <aside
      aria-label="Conversations sidebar"
      className="flex h-full w-[272px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2.5">
        <div className="flex items-center gap-2 px-1">
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold tracking-tight text-[var(--text-primary)]"
          >
            R
          </span>
          <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">Relay</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="px-3.5 pb-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter conversations..."
            aria-label="Filter conversations"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pr-7 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 transition-colors focus:border-[var(--accent)] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2 py-1">
        {loadingList ? (
          <div className="space-y-1.5 px-2 py-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-11 animate-pulse rounded-lg bg-[var(--border-subtle)]/40"
              />
            ))}
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MessageSquare className="mx-auto mb-2 h-4 w-4 text-[var(--text-muted)]/60" aria-hidden="true" />
            <p className="text-xs text-[var(--text-muted)]">
              {searchQuery.trim() ? 'No matching conversations.' : 'No conversations yet.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {filteredConversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isEditing = editingId === conv.id;
              const isConfirmingDelete = confirmDeleteId === conv.id;

              return (
                <li key={conv.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!isEditing) onSelectConversation(conv.id);
                    }}
                    onKeyDown={(e) => {
                      if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onSelectConversation(conv.id);
                      }
                    }}
                    className={`group relative flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] ${
                      isActive
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs ring-1 ring-[var(--border-subtle)]'
                        : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={() => commitRename(conv)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitRename(conv);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelRename();
                            }
                          }}
                          aria-label="Conversation title"
                          className="w-full rounded border border-[var(--accent)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
                        />
                      ) : (
                        <>
                          <p className="truncate text-[13px] font-medium leading-snug">
                            {conv.title || 'New conversation'}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                            {formatRelativeTime(conv.updated_at)}
                          </p>
                        </>
                      )}
                    </div>

                    {/* Hover / Confirm actions */}
                    {!isEditing && (
                      <div
                        className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
                          isConfirmingDelete
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                        }`}
                      >
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => handleConfirmDelete(conv.id, e)}
                              aria-label="Confirm delete"
                              title="Confirm delete"
                              className="rounded p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelDelete}
                              aria-label="Cancel delete"
                              title="Cancel"
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(e) => startRename(conv, e)}
                              aria-label={`Rename ${conv.title || 'conversation'}`}
                              title="Rename"
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleRequestDelete(conv.id, e)}
                              aria-label={`Delete ${conv.title || 'conversation'}`}
                              title="Delete"
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-[var(--border-subtle)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-primary)]"
            >
              {getUserInitials(user)}
            </div>
            <div className="min-w-0">
              {user?.first_name && (
                <p className="truncate text-xs font-medium text-[var(--text-primary)]">{user.first_name}</p>
              )}
              <p className="truncate text-[11px] text-[var(--text-muted)]">{user?.email || user?.username}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle className="h-7 w-7 px-0 py-0" />
            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out"
              title="Log out"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <div
        className={`hidden h-full overflow-hidden transition-[width] duration-200 ease-out md:block ${
          isOpen ? 'w-[272px]' : 'w-0'
        }`}
      >
        {sidebarContent}
      </div>

      {/* Mobile drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-black/35 transition-opacity"
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
