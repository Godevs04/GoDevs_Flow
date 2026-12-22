import { cn as clsx } from '../lib/cn';
import type { ReactNode, ThHTMLAttributes, TdHTMLAttributes } from 'react';

/** Compact page header for operational screens (no oversized headings). */
export function PageHeader({ title, description, actions, meta }: { title: string; description?: string; actions?: ReactNode; meta?: ReactNode }) {
  return (
    <div className="anim-rise flex flex-wrap items-end justify-between gap-3 pb-5">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-8 font-semibold tracking-[-0.025em] text-ink">{title}</h1>
        {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
        {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ children, className, title, actions, flush }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; flush?: boolean }) {
  return (
    <section className={clsx('glass rounded-panel', className)}>
      {(title || actions) && (
        <header className="flex min-h-[52px] items-center justify-between gap-3 px-4 pt-3 pb-2">
          <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          {actions}
        </header>
      )}
      <div className={flush ? (title || actions ? 'px-2 pb-2' : 'p-2') : title || actions ? 'px-4 pb-4' : 'p-4'}>{children}</div>
    </section>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={clsx('w-full border-collapse text-left', className)}>{children}</table>
    </div>
  );
}

export function Th({ className, align, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { align?: 'right' | 'center' }) {
  return (
    <th
      scope="col"
      className={clsx(
        'sticky top-0 z-[1] h-9 bg-sunken px-3 text-[12px] font-medium whitespace-nowrap text-ink-3 first:rounded-l-[10px] last:rounded-r-[10px]',
        align === 'right' && 'text-right',
        align === 'center' && 'text-center',
        className,
      )}
      {...rest}
    />
  );
}

export function Td({ className, align, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { align?: 'right' | 'center' }) {
  return <td className={clsx('h-11 border-b border-line px-3 align-middle', align === 'right' && 'text-right tabular', align === 'center' && 'text-center', className)} {...rest} />;
}

export function Tr({ children, onClick, selected, className }: { children: ReactNode; onClick?: () => void; selected?: boolean; className?: string }) {
  return (
    <tr
      onClick={onClick}
      onKeyDown={onClick ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick()) : undefined}
      tabIndex={onClick ? 0 : undefined}
      className={clsx(
        'transition-colors duration-75',
        onClick && 'cursor-pointer hover:bg-sunken/80 focus-visible:bg-brand-soft focus-visible:outline-none',
        selected && 'bg-brand-soft/70',
        className,
      )}
    >
      {children}
    </tr>
  );
}

/** Key/value list for detail panes. */
export function Meta({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-[13px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className="min-w-0 text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
