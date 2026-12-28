import { History, Play } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useCan } from '@/features/auth/session';
import { Artwork } from '@/features/media/Artwork';
import { detailLink, watchLink } from '@/features/media/logic';
import { useHistory } from '@/features/media/queries';
import { formatClock, formatDate } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { HistoryItem } from '@/lib/types';

function actionLabel(item: HistoryItem) {
  const percent = item.media.progressPercent ?? 0;
  return percent >= 100 ? 'Assistir novamente' : percent > 0 ? 'Continuar' : 'Assistir';
}

export function HistoryPage() {
  useDocumentTitle('Histórico');
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const history = useHistory(page);
  const goTo = (value: number) => setParams(value > 1 ? { page: String(value) } : {});

  return (
    <>
      <PageHeader title="Histórico" description="O que você assistiu, do mais recente ao mais antigo." />
      {history.isPending ? (
        <SkeletonList rows={4} />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.items.length === 0 ? (
        <EmptyState
          icon={<History className="size-9" />}
          title={page > 1 ? 'Página vazia' : 'Nenhuma reprodução ainda'}
          description={page > 1 ? undefined : 'Quando você assistir algo, aparece aqui.'}
          action={
            page > 1 ? (
              <Button onClick={() => goTo(1)}>Voltar à primeira página</Button>
            ) : (
              <Link to="/explore" className={buttonClass('primary')}>
                Explorar o acervo
              </Link>
            )
          }
        />
      ) : (
        <>
          <ol className="ui-list max-w-4xl divide-y divide-line">
            {history.data.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-4 py-4">
                <div aria-hidden className="aspect-video w-32 shrink-0 overflow-hidden rounded-md bg-surface sm:w-40">
                  <Artwork src={item.media.backdropUrl ?? item.media.posterUrl} title={item.media.title} showTitle={false} />
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <h2 className="font-sans text-sm font-semibold tracking-normal break-words">
                    <Link to={detailLink(item.media)} className="rounded-sm hover:underline">
                      {item.media.title}
                    </Link>
                  </h2>
                  <p className="text-xs text-muted">
                    <time dateTime={item.playedAt}>{formatDate(item.playedAt)}</time> · parou em {formatClock(item.positionSeconds)}
                  </p>
                  {item.media.availability === 'UNAVAILABLE' && (
                    <Badge tone="danger" className="mt-1">
                      Indisponível
                    </Badge>
                  )}
                </div>
                {can('playback.watch') && item.media.availability === 'AVAILABLE' && (
                  <Link to={watchLink(item.media)} className={buttonClass('secondary', 'sm')} aria-label={`${actionLabel(item)}: ${item.media.title}`}>
                    <Play aria-hidden className="size-4" />
                    {actionLabel(item)}
                  </Link>
                )}
              </li>
            ))}
          </ol>
          <Pagination page={page} totalPages={history.data.totalPages} onChange={goTo} />
        </>
      )}
    </>
  );
}
