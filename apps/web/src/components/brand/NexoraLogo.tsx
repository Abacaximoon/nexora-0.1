import { cn } from '@/lib/utils';

/**
 * Dois blocos separados por um corte diagonal, como a emenda de uma película: juntos, leem-se "N".
 * Usa a cor do texto, para acompanhar o fundo.
 */
export function NexoraMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      className={cn('size-6 shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d="M4 7.500 17.500 28H4z" />
      <path d="M28 24.500 14.500 4H28z" />
    </svg>
  );
}

export function NexoraLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <NexoraMark />
      <span className="text-lg font-semibold tracking-tight">Nexora</span>
    </span>
  );
}
