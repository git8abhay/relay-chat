import ThemeToggle from './ThemeToggle';

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold tracking-tight text-[var(--text-primary)]"
          >
            R
          </span>
          <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">Relay</span>
        </div>
        <ThemeToggle showLabel />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-4">
        <div className="w-full max-w-[400px]">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 shadow-xs">
            <div className="mb-6">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{title}</h1>
              {subtitle && <p className="mt-1.5 text-sm text-[var(--text-muted)]">{subtitle}</p>}
            </div>

            {children}
          </div>

          {footer && <div className="mt-5 text-center text-sm text-[var(--text-muted)]">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
