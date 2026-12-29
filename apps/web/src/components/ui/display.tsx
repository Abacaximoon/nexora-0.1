import * as RadixProgress from '@radix-ui/react-progress';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { cn, initials } from '@/lib/utils';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const tones: Record<Tone, string> = {
  neutral: 'border-line-strong text-muted',
  info: 'border-brand/50 bg-brand/10 text-[#9dbdff]',
  success: 'border-success/40 bg-success/10 text-success',
  warning: 'border-warning/40 bg-warning/10 text-warning',
  danger: 'border-danger/40 bg-danger/10 text-[#ff8a98]',
};

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('panel p-4 sm:p-5', className)} {...props} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton', className)} />;
}

export function SkeletonList({ rows = 3, label = 'Carregando' }: { rows?: number; label?: string }) {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-20 w-full" />
      ))}
    </div>
  );
}

export function Progress({ value, label, tone = 'info' }: { value: number; label: string; tone?: 'info' | 'warning' | 'danger' }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <RadixProgress.Root
      value={clamped}
      aria-label={label}
      data-tone={tone}
      data-complete={clamped >= 100 || undefined}
      className="ui-progress h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <RadixProgress.Indicator
        className={cn(
          'h-full transition-[width]',
          tone === 'info' && 'brand-gradient',
          tone === 'warning' && 'bg-warning',
          tone === 'danger' && 'bg-danger',
        )}
        style={{ width: `${clamped}%` }}
      />
    </RadixProgress.Root>
  );
}

export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  // Guarda o endereço que falhou: um endereço novo é tentado outra vez.
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span aria-hidden className={cn('brand-gradient flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-bg', className)}>
      {src && src !== broken ? (
        <img src={src} alt="" className="size-full object-cover" onError={() => setBroken(src)} />
      ) : (
        initials(name)
      )}
    </span>
  );
}
