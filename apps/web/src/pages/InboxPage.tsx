import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useCan } from '@/features/auth/session';
import { InboxDetail } from '@/features/inbox/InboxDetail';
import { STATUS_META, suggestionSummary } from '@/features/inbox/logic';
import { useInboxItem, useInboxList } from '@/features/inbox/queries';
import { useLibraries } from '@/features/libraries/queries';
import { useUploads } from '@/features/uploads/context';
import { formatBytes } from '@/lib/format';
import { useDocumentTitle, useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Pendentes' },
  ...Object.entries(STATUS_META).map(([value, meta]) => ({ value, label: meta.label })),
];

export default function InboxPage() {
  useDocumentTitle('Caixa de entrada');
  const [params, setParams] = useSearchParams();
  const rawStatus = params.get('status') ?? '';
  const status = rawStatus in STATUS_META ? rawStatus : '';
  const libraryId = params.get('library') ?? '';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const selected = params.get('item');

  const can = useCan();
  const { openManual } = useUploads();
  const libraries = useLibraries();
  const list = useInboxList({ page, status, libraryId });
  const detail = useInboxItem(selected);
  const wide = useMediaQuery('(min-width: 1024px)');

  const update = (changes: Record<string, string>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { preventScrollReset: true },
    );
  const close = () => update({ item: '' });

  const panel = !selected ? (
    <p className="text-sm text-muted">Selecione um item para revisar.</p>
  ) : detail.isPending ? (
    <SkeletonList />
  ) : detail.isError && !detail.data ? (
    <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
  ) : (
    <InboxDetail key={detail.data.id} item={detail.data} onIgnored={close} />
  );

  const send = can('media.upload') ? (
    <Button variant="primary" onClick={() => openManual(libraryId || undefined)} aria-haspopup="dialog">
      Envio manual
    </Button>
  ) : undefined;

  return (
    <>
      <PageHeader title="Caixa de entrada" description="Revise os arquivos antes de adicioná-los às bibliotecas." actions={send} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <Select
          aria-label="Filtrar por situação"
          className="sm:w-56"
          value={status || 'pending'}
          onChange={(value) => update({ status: value === 'pending' ? '' : value, page: '' })}
          options={STATUS_OPTIONS}
        />
        <Select
          aria-label="Filtrar por biblioteca"
          className="sm:w-64"
          value={libraryId || 'all'}
          onChange={(value) => update({ library: value === 'all' ? '' : value, page: '' })}
          options={[
            { value: 'all', label: 'Todas as bibliotecas' },
            ...(libraries.data ?? []).map((library) => ({ value: library.id, label: library.name })),
          ]}
        />
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <div className="min-w-0">
          {list.isPending ? (
            <SkeletonList rows={4} />
          ) : list.isError && !list.data ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : list.data.items.length === 0 ? (
            <EmptyState
              title={page > 1 ? 'Página vazia' : status || libraryId ? 'Nenhum item com este filtro' : 'Nada pendente'}
              description={page > 1 || status || libraryId ? undefined : 'Arquivos que precisam de revisão aparecem aqui.'}
              action={page > 1 ? <Button onClick={() => update({ page: '' })}>Voltar à primeira página</Button> : send}
            />
          ) : (
            <>
              <p role="status" className="mb-2 text-sm text-muted">
                {list.data.total.toLocaleString('pt-BR')} {list.data.total === 1 ? 'item' : 'itens'}
              </p>
              <ul className={cn('ui-rows panel divide-y divide-line', list.isPlaceholderData && 'opacity-60')} aria-busy={list.isPlaceholderData}>
                {list.data.items.map((item) => {
                  const meta = STATUS_META[item.status];
                  const summary = suggestionSummary(item.suggestion);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={selected === item.id ? 'true' : undefined}
                        onClick={() => update({ item: item.id })}
                        className={cn(
                          'flex w-full flex-col gap-1 p-3 text-left -outline-offset-2 hover:bg-surface-2',
                          selected === item.id && 'bg-surface-2',
                        )}
                      >
                        <span className="flex w-full items-start justify-between gap-2">
                          <span className="min-w-0 text-sm font-medium break-all">{item.fileName}</span>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </span>
                        {summary && <span className="text-sm break-words">{summary}</span>}
                        <span className="text-xs text-muted">
                          {formatBytes(item.bytes)} · {item.source === 'UPLOAD' ? 'Upload' : 'Disco'} ·{' '}
                          {item.libraryName ?? 'Sem biblioteca'}
                        </span>
                        {item.error && <span className="text-xs break-words text-warning">{item.error}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <Pagination page={page} totalPages={list.data.totalPages} onChange={(next) => update({ page: String(next) })} />
            </>
          )}
        </div>

        {wide && (
          <section aria-label="Detalhes do item" className="ui-inbox-detail panel sticky top-18 max-h-[calc(100dvh-5.5rem)] overflow-y-auto p-4">
            {panel}
          </section>
        )}
      </div>

      {!wide && (
        <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && close()} title="Revisar item" wide>
          {panel}
        </Dialog>
      )}
    </>
  );
}
