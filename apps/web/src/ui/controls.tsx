import { cn as clsx } from '../lib/cn';
import { Loader2 } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'bg-brand text-white border border-brand-strong/40 shadow-[0_1px_2px_rgb(16_24_40/0.08),inset_0_1px_0_rgb(255_255_255/0.12)] hover:bg-brand-strong disabled:opacity-50',
  secondary: 'bg-solid text-ink border border-line-strong shadow-[0_1px_2px_rgb(16_24_40/0.04)] hover:bg-sunken disabled:text-ink-3',
  ghost: 'bg-transparent text-ink-2 border border-transparent hover:bg-sunken hover:text-ink disabled:text-ink-3',
  danger: 'bg-solid text-danger border border-danger/30 hover:bg-danger-soft disabled:opacity-50',
};
const sizes: Record<Size, string> = { sm: 'h-8 px-2.5 text-[13px] gap-1.5', md: 'h-9 px-3.5 text-[13.5px] gap-2', lg: 'h-11 px-5 text-[15px] gap-2' };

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
        'inline-flex shrink-0 items-center justify-center rounded-control font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed',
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
  'w-full rounded-control border bg-solid text-ink shadow-[0_1px_2px_rgb(16_24_40/0.04)] placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 focus:outline-none focus:ring-4 focus:ring-brand/12 focus:border-brand disabled:bg-sunken disabled:text-ink-3';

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
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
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
  return <kbd className="rounded-[5px] border border-line-strong bg-solid px-1.5 font-mono text-2xs text-ink-3 shadow-[0_1px_0_rgb(16_24_40/0.06)]">{children}</kbd>;
}
