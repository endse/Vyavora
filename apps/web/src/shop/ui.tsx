import Link from 'next/link';
import { ArrowLeft, Search } from 'lucide-react';
import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import type { DrawingName } from '@vyavora/contracts';
import { HelpButton } from './help';
import { Drawing } from './touches';

export { formatPaiseToInr as money } from '@vyavora/contracts';

const control =
  'w-full rounded-xl border border-line bg-surface px-3.5 text-[16px] text-ink outline-none placeholder:text-faint focus:border-lime focus:ring-2 focus:ring-lime/25 disabled:opacity-60';

const buttonLook = {
  primary: 'bg-limefill text-limeink hover:brightness-110',
  secondary: 'border border-line bg-surface text-ink hover:bg-surface2',
  quiet: 'text-lime hover:bg-lime/10',
  danger: 'border border-danger/40 text-danger hover:bg-danger/10',
};
type Look = keyof typeof buttonLook;

/** Names a control for the walkthroughs. `done` says what was chosen in it; a new choice moves the walkthrough on. */
export const spot = (name: string, done?: string | null) => ({ 'data-guide': name, ...(done === undefined ? {} : { 'data-done': done ?? '' }) });
export type Spot = ReturnType<typeof spot>;

const buttonClass = (look: Look, big = false, className?: string) =>
  cn(
    'focus-ring inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-semibold transition-colors',
    big ? 'h-14 px-6 text-[17px]' : 'h-11 px-4 text-[15px]',
    buttonLook[look],
    className,
  );

export function Btn({
  look = 'secondary',
  big,
  className,
  type = 'button',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; big?: boolean }) {
  return <button type={type} className={buttonClass(look, big, className)} {...props} />;
}

export function LinkBtn({ href, look = 'secondary', big, className, children }: { href: string; look?: Look; big?: boolean; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={buttonClass(look, big, className)}>
      {children}
    </Link>
  );
}

export function Page({ title, back, actions, children, wide }: { title: string; back?: { href: string; label: string }; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <main className={cn('mx-auto w-full px-4 pb-24 pt-5 sm:px-8 sm:pt-7', wide ? 'max-w-[1400px]' : 'max-w-[1080px]')}>
      {back && (
        <Link href={back.href} className="focus-ring mb-2 inline-flex items-center gap-1.5 rounded-lg py-1 text-[15px] font-medium text-muted hover:text-ink">
          <ArrowLeft size={17} /> {back.label}
        </Link>
      )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1">
          <h1 className="m-0 min-w-0 text-[26px] font-bold tracking-[-0.02em]">{title}</h1>
          <HelpButton />
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
      {children}
    </main>
  );
}

export function Card({ title, children, className, mark }: { title?: string; children: ReactNode; className?: string; mark?: Spot }) {
  return (
    <section {...mark} className={cn('rounded-2xl border border-linesoft bg-surface p-5', className)}>
      {title && <h2 className="m-0 mb-3 text-[17px] font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  inputRef,
  mark,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string | false; inputRef?: Ref<HTMLInputElement>; mark?: Spot }) {
  const id = useId();
  return (
    <div {...mark} className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-medium">
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className={cn(control, 'h-12', error && 'border-danger')}
        {...props}
      />
      {(error || hint) && (
        <p id={`${id}-note`} className={cn('m-0 mt-1.5 text-[14px]', error ? 'text-danger' : 'text-muted')}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function Choice({ label, children, className, mark, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; mark?: Spot }) {
  const id = useId();
  return (
    <div {...mark} className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-medium">
        {label}
      </label>
      <select id={id} className={cn(control, 'h-12')} {...props}>
        {children}
      </select>
    </div>
  );
}

export function SearchBox({ label, inputRef, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; inputRef?: Ref<HTMLInputElement> }) {
  return (
    <div className={cn('relative', className)}>
      <Search size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
      <input ref={inputRef} type="search" aria-label={label} placeholder={label} autoComplete="off" className={cn(control, 'h-13 pl-11')} {...props} />
    </div>
  );
}

const noticeLook = {
  problem: 'border-danger/40 bg-danger/8 text-danger',
  careful: 'border-warning/40 bg-warning/8 text-warning',
  good: 'border-positive/40 bg-positive/8 text-positive',
  plain: 'border-line bg-surface2 text-ink',
};
export function Notice({ look = 'plain', children, className }: { look?: keyof typeof noticeLook; children: ReactNode; className?: string }) {
  return (
    <div role={look === 'problem' ? 'alert' : 'status'} className={cn('rounded-xl border px-4 py-3 text-[15px]', noticeLook[look], className)}>
      {children}
    </div>
  );
}

/** A page's list while it loads, when it fails and when there is nothing in it. */
export function Loading({ error, onRetry }: { error: string; onRetry: () => void }) {
  if (!error) return <p className="text-[15px] text-muted">Loading…</p>;
  return (
    <Notice look="problem" className="flex flex-wrap items-center justify-between gap-3">
      <span>{error}</span>
      <Btn onClick={onRetry}>Try again</Btn>
    </Notice>
  );
}

export const Nothing = ({ art, children }: { art?: DrawingName | undefined; children: ReactNode }) => (
  <div className={cn('rounded-2xl border border-dashed border-line px-5 text-center text-[15px] text-muted', art ? 'py-7' : 'py-10')}>
    {art && <Drawing name={art} />}
    <p className="m-0">{children}</p>
  </div>
);

/** 2026-12-25 → 25 Dec 2026 */
export const showDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
