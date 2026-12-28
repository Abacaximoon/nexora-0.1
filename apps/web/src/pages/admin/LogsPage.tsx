import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { adminKeys } from '@/features/admin/queries';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AuditLogEntry, Paged } from '@/lib/types';
import { cn } from '@/lib/utils';

export default function LogsPage() {
  useDocumentTitle('Registros');
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const logs = useQuery({
    queryKey: [...adminKeys.logs, page],
    queryFn: ({ signal }) => apiFetch<Paged<AuditLogEntry>>(`/api/admin/audit-logs?page=${page}&limit=50`, { signal }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Registros de auditoria" description="Ações realizadas no servidor." />
      {logs.isPending ? (
        <SkeletonList />
      ) : logs.isError ? (
        <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
      ) : logs.data.items.length === 0 ? (
        <EmptyState
          title="Nenhum registro"
          action={page > 1 ? <Button onClick={() => setParams({})}>Voltar à primeira página</Button> : undefined}
        />
      ) : (
        <>
          <div
            role="region"
            aria-label="Tabela de auditoria"
            tabIndex={0}
            className={cn('panel overflow-x-auto', logs.isPlaceholderData && 'opacity-60')}
          >
            <table className="w-full min-w-2xl text-left text-sm">
              <caption className="sr-only">Registros de auditoria</caption>
              <thead className="border-b border-line-strong text-xs text-muted">
                <tr>
                  {['Data', 'Usuário', 'Ação', 'Entidade', 'IP'].map((heading) => (
                    <th key={heading} scope="col" className="px-3 py-2.5 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {logs.data.items.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDate(entry.createdAt)}</td>
                    <td className="px-3 py-2">{entry.userName ?? entry.userId ?? 'Sistema'}</td>
                    <td className="px-3 py-2 font-mono text-xs">{entry.action}</td>
                    <td className="px-3 py-2">
                      {entry.entityType ?? '—'}
                      {entry.entityId && <span className="block max-w-48 truncate text-xs text-muted" title={entry.entityId}>{entry.entityId}</span>}
                    </td>
                    <td className="px-3 py-2">{entry.ipAddress ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Paginação" className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-muted">
              {logs.data.total.toLocaleString('pt-BR')} registros · página {page} de {Math.max(1, logs.data.totalPages)}
            </span>
            <div className="flex gap-2">
              <Button size="sm" disabled={page <= 1} onClick={() => setParams({ page: String(page - 1) })} icon={<ChevronLeft aria-hidden className="size-4" />}>
                Anterior
              </Button>
              <Button size="sm" disabled={page >= logs.data.totalPages} onClick={() => setParams({ page: String(page + 1) })}>
                Próxima
                <ChevronRight aria-hidden className="size-4" />
              </Button>
            </div>
          </nav>
        </>
      )}
    </>
  );
}
