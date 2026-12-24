import React from 'react';
import { Search, X } from 'lucide-react';

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ');
}

export function GlassPanel({
  children,
  className,
  strong = false,
}: {
  children: React.ReactNode;
  className?: string;
  strong?: boolean;
}) {
  return (
    <div
      className={cx(
        'rounded-2xl',
        strong ? 'glass-surface-strong border' : 'glass-panel',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function GlassCard({
  children,
  className,
  interactive = false,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  onClick?: () => void;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cx(
          'text-left rounded-2xl glass-card',
          interactive && 'glass-card-interactive cursor-pointer',
          className,
        )}
      >
        {children}
      </button>
    );
  }
  return (
    <div
      className={cx(
        'rounded-2xl glass-card',
        interactive && 'glass-card-interactive',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function GlassSidebar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <aside
      className={cx(
        'glass-surface-strong border-r flex flex-col shrink-0 overflow-y-auto',
        className,
      )}
    >
      {children}
    </aside>
  );
}

export function GlassNavigation({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <nav className={cx('flex flex-col gap-0.5', className)}>
      {children}
    </nav>
  );
}

export function GlassToolbar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cx(
        'glass-surface-strong border-b flex items-center justify-between gap-3 px-4',
        className,
      )}
    >
      {children}
    </header>
  );
}

export function GlassDialog({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-black/45 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cx('w-full max-w-2xl rounded-2xl glass-dialog overflow-hidden', className)}
        onClick={(e) => e.stopPropagation()}
      >
        {title && (
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/60 dark:border-white/10">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            <GlassIconButton onClick={onClose} aria-label="Close dialog">
              <X className="w-4 h-4" />
            </GlassIconButton>
          </div>
        )}
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function GlassBottomSheet({
  open,
  onClose,
  title,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  if (!open) return null;
  return (
    <div
      className={cx(
        'glass-surface-strong border-t rounded-t-2xl flex flex-col max-h-[38vh] z-30',
        className,
      )}
    >
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200/60 dark:border-white/10 shrink-0">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{title}</span>
        <GlassIconButton onClick={onClose} aria-label="Collapse panel">
          <X className="w-3.5 h-3.5" />
        </GlassIconButton>
      </div>
      <div className="overflow-y-auto p-3">{children}</div>
    </div>
  );
}

export function GlassTabBar<T extends string>({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  active: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cx(
        'inline-flex flex-wrap items-center gap-1 p-1 rounded-xl glass-subtle w-fit',
        className,
      )}
      role="tablist"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cx(
              'px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0',
              isActive
                ? 'bg-teal-600/90 text-white shadow-sm border border-teal-400/40'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white',
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function GlassButton({
  children,
  variant = 'secondary',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
}) {
  const styles =
    variant === 'primary'
      ? 'bg-teal-600/95 hover:bg-teal-500 text-white border border-teal-400/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
      : variant === 'danger'
        ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 border border-rose-500/35'
        : variant === 'ghost'
          ? 'hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 border border-transparent'
          : 'glass-subtle hover:bg-white/80 dark:hover:bg-white/10 text-slate-800 dark:text-slate-100';

  return (
    <button
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl transition-all active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap shrink-0',
        styles,
        className,
      )}
    >
      {children}
    </button>
  );
}

export function GlassIconButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cx(
        'inline-flex items-center justify-center p-1.5 rounded-xl glass-subtle text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-white/12 transition-all active:scale-[0.96] disabled:opacity-40',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function GlassSearchField({
  value,
  onChange,
  placeholder,
  className,
  onKeyDown,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  autoFocus?: boolean;
}) {
  return (
    <div className={cx('relative flex items-center', className)}>
      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
      <input
        type="text"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="glass-input w-full pl-9 pr-3 py-1.5 text-xs rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
      />
    </div>
  );
}

export function GlassInput({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        'glass-input px-2.5 py-1.5 text-xs rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400',
        className,
      )}
    />
  );
}

export function GlassDropdown({
  className,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={cx(
        'glass-input px-2.5 py-1.5 text-xs rounded-xl text-slate-900 dark:text-slate-100 cursor-pointer',
        className,
      )}
    >
      {children}
    </select>
  );
}

export function GlassTooltip({
  text,
  children,
}: {
  text: string;
  children: React.ReactNode;
}) {
  return (
    <span className="relative group inline-flex items-center">
      {children}
      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 rounded-lg glass-dialog text-[11px] font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap z-50">
        {text}
      </span>
    </span>
  );
}

export function GlassChartContainer({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('density-pad rounded-2xl glass-panel flex flex-col gap-3', className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function GlassDataTable({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('rounded-2xl glass-panel overflow-x-auto', className)}>
      {children}
    </div>
  );
}

export function GlassStatusIndicator({
  tone = 'neutral',
  label,
  className,
}: {
  tone?: 'ok' | 'warn' | 'error' | 'info' | 'neutral';
  label: string;
  className?: string;
}) {
  const dot =
    tone === 'ok'
      ? 'bg-teal-500'
      : tone === 'warn'
        ? 'bg-amber-500'
        : tone === 'error'
          ? 'bg-rose-500'
          : tone === 'info'
            ? 'bg-sky-500'
            : 'bg-slate-400';

  const txt =
    tone === 'ok'
      ? 'text-teal-700 dark:text-teal-300'
      : tone === 'warn'
        ? 'text-amber-700 dark:text-amber-300'
        : tone === 'error'
          ? 'text-rose-600 dark:text-rose-400'
          : tone === 'info'
            ? 'text-sky-700 dark:text-sky-300'
            : 'text-slate-600 dark:text-slate-400';

  return (
    <span className={cx('inline-flex items-center gap-1.5 text-[11px] font-mono font-medium', txt, className)}>
      <span className={cx('w-1.5 h-1.5 rounded-full shrink-0', dot)} />
      {label}
    </span>
  );
}
