import { cn as clsx } from '../lib/cn';
import { Loader2 } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'brand-gradient text-white border border-white/10 shadow-[0_6px_18px_-6px_rgb(81_70_229/0.55)] hover:shadow-[0_10px_24px_-8px_rgb(81_70_229/0.7)] hover:brightness-110 active:brightness-95 disabled:opacity-50 disabled:shadow-none',
  secondary: 'bg-solid/90 text-ink border border-line-strong/80 shadow-[0_1px_2px_rgb(20_24_50/0.05)] hover:bg-solid hover:border-brand/40 disabled:text-ink-3',
  ghost: 'bg-transparent text-ink-2 border border-transparent hover:bg-brand-soft/60 hover:text-brand-strong disabled:text-ink-3',
  danger: 'bg-solid/90 text-danger border border-danger/30 hover:bg-danger-soft disabled:opacity-50',
};
const sizes: Record<Size, string> = { sm: 'h-7 px-2.5 text-[13px] gap-1.5', md: 'h-9 px-3.5 gap-2', lg: 'h-11 px-5 text-[15px] gap-2' };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-control font-medium whitespace-nowrap transition-all duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

const controlBase =
  'w-full rounded-control border bg-solid/90 text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-4 focus:ring-brand/15 focus:border-brand disabled:bg-sunken disabled:text-ink-3';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={clsx(controlBase, 'h-9 px-3', invalid ? 'border-danger' : 'border-line-strong', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select(
  { className, invalid, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={clsx(controlBase, 'h-9 px-2.5 pr-7', invalid ? 'border-danger' : 'border-line-strong', className)} {...rest}>
      {children}
    </select>
  );
});

/** Label + control + hint/error, wired with ids for screen readers. */
export function Field({
  label,
  error,
  hint,
  children,
  optional,
  className,
}: {
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  className?: string;
  children: (props: { id: string; 'aria-describedby'?: string; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className={clsx('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-ink-2">
        {label}
        {optional && <span className="ml-1 font-normal text-ink-3"> (optional)</span>}
      </label>
      {children({ id, 'aria-describedby': error || hint ? msgId : undefined, invalid: Boolean(error) })}
      {error ? (
        <p id={msgId} role="alert" className="anim-fade text-[12px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="text-[12px] text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ label, description, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className={clsx('flex cursor-pointer items-start gap-2 select-none', rest.disabled && 'cursor-not-allowed opacity-60', className)}>
      <input id={id} type="checkbox" className="mt-0.5 size-4 rounded border-line-strong accent-brand" {...rest} />
      <span className="flex flex-col">
        <span className="text-ink">{label}</span>
        {description && <span className="text-[12px] text-ink-3">{description}</span>}
      </span>
    </label>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[5px] border border-line-strong bg-solid px-1.5 font-mono text-2xs text-ink-3 shadow-[0_1px_0_rgb(20_24_50/0.08)]">{children}</kbd>;
}
