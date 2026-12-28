import { useId } from 'react';
import { cn } from '@/lib/utils';

export function NexoraMark({ className, title }: { className?: string; title?: string }) {
  const gradientId = useId();
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-7 shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="32" x2="32" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#397BFF" />
          <stop offset="1" stopColor="#895CFF" />
        </linearGradient>
      </defs>
      {/* Duas hastes ligadas por uma diagonal: um "N" de conexão. */}
      <path fill={`url(#${gradientId})`} d="M4 4h7.5L21 17.5V4h7v24h-7.5L11 14.5V28H4z" />
    </svg>
  );
}

export function NexoraLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <NexoraMark />
      <span className="font-display text-xl font-extrabold tracking-[-0.04em]">Nexora</span>
    </span>
  );
}
