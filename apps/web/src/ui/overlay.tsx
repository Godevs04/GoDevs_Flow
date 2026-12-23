import { cn as clsx } from '../lib/cn';
import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Traps focus inside `root` and restores it on close. */
function useFocusTrap(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass a new onClose on every render; the trap must not restart then, or it would pull focus back
  // to the first field while someone is typing in another.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const root = ref.current;
    const focusables = () => Array.from(root?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []);
    (root?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus();
    };
  }, [open]);
  return ref;
}

export function Drawer({ open, onClose, title, subtitle, children, footer, width = 480 }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="anim-fade absolute inset-0 bg-ink/45" onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} style={{ width }} className="anim-drawer relative flex h-full max-w-full flex-col border-l border-line bg-solid shadow-[var(--shadow-lift)]">
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[17px] font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-ink-3">{subtitle}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="flex size-8 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-sunken hover:text-ink pointer-coarse:size-11">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line bg-canvas px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function Dialog({ open, onClose, title, children, footer, tone, wide }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  tone?: 'danger';
  wide?: boolean;
}) {
  const ref = useFocusTrap(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="anim-fade absolute inset-0 bg-ink/45" onClick={onClose} aria-hidden />
      <div ref={ref} role="alertdialog" aria-modal="true" aria-label={title} className={clsx('anim-pop relative max-h-[92vh] w-full overflow-y-auto rounded-[12px] border border-line bg-solid shadow-[var(--shadow-lift)]', wide ? 'max-w-2xl' : 'max-w-md')}>
        <div className="px-5 pt-5 pb-4">
          <h2 className={clsx('text-[17px] font-semibold', tone === 'danger' && 'text-danger')}>{title}</h2>
          <div className="mt-2 text-ink-2">{children}</div>
        </div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line bg-canvas px-5 py-3">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
