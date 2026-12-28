import { Inbox, RotateCcw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn, getErrorMessage } from '@/lib/utils';
import { Button } from './button';

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('ui-empty flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-12 text-center', className)}>
      <div aria-hidden className="text-muted">
        {icon ?? <Inbox className="size-8" />}
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  error,
  title = 'Não foi possível carregar',
  onRetry,
}: {
  error?: unknown;
  title?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="ui-error flex flex-col items-center gap-3 rounded-lg border border-danger/40 px-6 py-10 text-center">
      <TriangleAlert aria-hidden className="size-8 text-danger" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-muted">{getErrorMessage(error)}</p>
      {onRetry && (
        <Button onClick={onRetry} icon={<RotateCcw aria-hidden className="size-4" />}>
          Tentar novamente
        </Button>
      )}
    </div>
  );
}

/** Aviso em linha para erros de formulário/ação. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'danger'; children: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'note'}
      className={cn(
        'rounded-md border px-3.5 py-3 text-sm',
        tone === 'info' && 'border-brand/40 bg-brand/10',
        tone === 'warning' && 'border-warning/40 bg-warning/10',
        tone === 'danger' && 'border-danger/50 bg-danger/10',
      )}
    >
      {children}
    </div>
  );
}
