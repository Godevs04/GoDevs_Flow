import { Info } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const WIDTH = 300;
const EDGE = 12;

/**
 * A short explanation next to a word. Opens on hover, on keyboard focus and on tap; a click keeps it open.
 * Escape, a click elsewhere or leaving it closes it. It is placed so that it stays inside the window.
 */
export function InfoTip({ about, children }: { about: string; children: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const leaving = useRef<number>(undefined);
  const [open, setOpen] = useState<false | 'passing' | 'kept'>(false);
  const [at, setAt] = useState<{ left: number; top: number; width: number }>();

  const enter = (e: React.PointerEvent) => {
    window.clearTimeout(leaving.current);
    if (e.pointerType === 'mouse') setOpen((o) => o || 'passing');
  };
  const leave = (e: React.PointerEvent) => {
    // A moment to move the pointer from the button onto the text.
    if (e.pointerType === 'mouse') leaving.current = window.setTimeout(() => setOpen((o) => (o === 'passing' ? false : o)), 150);
  };
  useEffect(() => () => window.clearTimeout(leaving.current), []);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = button.current?.getBoundingClientRect();
      if (!b) return;
      const view = document.documentElement.clientWidth;
      const width = Math.min(WIDTH, view - 2 * EDGE);
      const height = panel.current?.offsetHeight ?? 0;
      const left = Math.min(Math.max(b.left + b.width / 2 - width / 2, EDGE), view - width - EDGE);
      const below = b.bottom + 6;
      const top = below + height + EDGE <= window.innerHeight ? below : Math.max(EDGE, b.top - height - 6);
      setAt({ left, top, width });
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    place();
    window.addEventListener('scroll', place, { passive: true, capture: true });
    window.addEventListener('resize', place);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button} type="button" aria-label={`About ${about}`} aria-describedby={id}
        onPointerEnter={enter} onPointerLeave={leave}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setOpen((o) => o || 'passing'); }}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((o) => (o === 'kept' ? false : 'kept'))}
        className="relative inline-flex size-[24px] scroll-mt-[136px] scroll-mb-4 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors before:absolute before:-inset-[10px] before:content-[''] hover:text-brand md:pointer-fine:before:inset-0"
      >
        <Info className="size-[15px]" aria-hidden />
      </button>
      <span id={id} hidden>{children}</span>
      {open && createPortal(
        <div
          ref={panel} role="tooltip" onPointerEnter={enter} onPointerLeave={leave}
          style={{ left: at?.left ?? 0, top: at?.top ?? 0, width: at?.width ?? WIDTH, visibility: at ? 'visible' : 'hidden' }}
          className="fixed z-50 rounded-[10px] bg-night px-4 py-3 text-[13.5px] leading-relaxed text-white shadow-[var(--shadow-lift)]"
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
