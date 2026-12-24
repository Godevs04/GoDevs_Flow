import clsx from 'clsx';
import { Building2, Check, Clock, Handshake, Minus, Plug, Plus, Store, Users, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SUPPORT_EMAIL } from '@godevsflow/shared/site';
import { KIND, type Capability, type Cell, type CellKind, type PlanId } from './content';
import { InfoTip } from './InfoTip';

export const mailTo = (subject: string) => `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;

export const PLAN_ICON: Record<PlanId, LucideIcon> = { starter: Store, growth: Users, professional: Plug, enterprise: Building2 };

/** Sizes are in px: the root font size is 14 px, so `h-11` would be too small for a finger. */
export const buttonClass = (tone: 'solid' | 'outline' | 'onDark', small = false) => clsx(
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-control text-center font-semibold transition-colors',
  small ? 'px-2 text-[13.5px] leading-[18px]' : 'px-5 text-[14.5px]',
  tone === 'solid' && 'brand-gradient text-white hover:bg-brand-strong',
  tone === 'outline' && 'border border-line-strong bg-white text-ink hover:border-ink-3 hover:bg-sunken',
  tone === 'onDark' && 'bg-white text-night hover:bg-white/90',
);

export function SectionHead({ id, eyebrow, title, body }: { id: string; eyebrow: string; title: ReactNode; body?: string }) {
  return (
    <div id={id} className="scroll-mt-24">
      <p className="text-[15px] font-semibold text-brand">{eyebrow}</p>
      <h2 className="mt-2 max-w-[720px] text-[30px] leading-[1.15] font-semibold text-balance tracking-[-0.02em] sm:text-[38px]">{title}</h2>
      {body && <p className="mt-3 max-w-[640px] text-[16px] leading-relaxed text-ink-2">{body}</p>}
    </div>
  );
}

const MARK: Record<CellKind, { icon?: LucideIcon; big?: boolean; className: string }> = {
  yes: { icon: Check, className: 'bg-brand text-white' },
  limited: { className: 'scale-[0.85] border-2 border-accent bg-[linear-gradient(90deg,var(--color-accent)_50%,transparent_50%)]' },
  addon: { icon: Plus, className: 'border border-brand text-brand' },
  agreement: { icon: Handshake, big: true, className: 'text-night' },
  planned: { icon: Clock, className: 'border border-dashed border-ink-3 text-ink-2' },
  no: { icon: Minus, className: 'text-ink-3' },
};

/** `soon`: part of a plan that nobody can have yet, so the tick is only outlined. */
export function KindMark({ kind, soon }: { kind: CellKind; soon?: boolean }) {
  const { icon: Icon, big, className: usual } = MARK[kind];
  const className = kind === 'yes' && soon ? 'border border-brand bg-white text-brand' : usual;
  return <span aria-hidden className={clsx('flex size-[20px] shrink-0 items-center justify-center rounded-full', className)}>{Icon && <Icon className={big ? 'size-[18px]' : 'size-[12px]'} strokeWidth={big ? 2 : 2.5} />}</span>;
}

/** What a plan has of one capability. The kind is always said in words too, never by the mark alone. */
export function CellValue({ cell, note, soon }: { cell: Cell; note?: string; soon?: boolean }) {
  const detail = cell.detail ?? (cell.kind === 'yes' ? note : undefined);
  const { label } = KIND[cell.kind];
  return (
    <span className="flex items-start gap-2 text-[13.5px] leading-[20px]">
      <KindMark kind={cell.kind} soon={soon} />
      <span className="min-w-0">
        {cell.text && <span className="sr-only">{label}: </span>}
        <span className={cell.kind === 'no' ? 'text-ink-3' : 'font-medium text-ink'}>{cell.text ?? label}</span>
        {detail && <span className="block text-[12.5px] leading-[17px] text-ink-3"><span className="sr-only">. </span>{detail}</span>}
      </span>
    </span>
  );
}

/** The name of a capability with one line about it, and a longer explanation where the word needs one. */
export function CapabilityName({ row }: { row: Capability }) {
  // The sign stays on the line of the last word.
  const words = row.name.split(' ');
  const last = words.pop();
  return (
    <>
      <span className="block text-[14.5px] leading-[20px] font-medium">
        {words.join(' ')} <span className="whitespace-nowrap">{last}{row.tip && <span className="-my-[2px] ml-1 inline-flex align-middle"><InfoTip about={row.name}>{row.tip}</InfoTip></span>}</span>
      </span>
      <span className="mt-0.5 block text-[13px] leading-[18px] text-ink-3">{row.summary}</span>
    </>
  );
}
