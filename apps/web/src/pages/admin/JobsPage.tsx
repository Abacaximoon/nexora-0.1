import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge, Progress, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { JOB_STATUS, JOB_TYPES, providerLabel, resultSummary } from '@/features/admin/jobs';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { Job, Paged } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

export default function JobsPage() {
  useDocumentTitle('Processamento');
  const [filters, setFilters] = useState({ status: 'all', type: 'all', page: 1 });
  const client = useQueryClient();
  const toast = useToast();

  const jobs = useQuery({
    queryKey: ['admin', 'jobs', filters],
    queryFn: ({ signal }) => {
      const search = new URLSearchParams({ page: String(filters.page), limit: '20' });
      if (filters.status !== 'all') search.set('status', filters.status);
      if (filters.type !== 'all') search.set('type', filters.type);
      return apiFetch<Paged<Job>>(`/api/admin/jobs?${search}`, { signal });
    },
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchInterval: (query) =>
      query.state.data?.items.some((job) => job.status === 'QUEUED' || job.status === 'RUNNING') ? 3000 : false,
  });

  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'retry' | 'cancel' }) =>
      apiFetch<Job>(`/api/admin/jobs/${id}/${kind}`, { method: 'POST' }),
    onSuccess: (_job, { kind }) => toast.success(kind === 'retry' ? 'Tarefa reenfileirada' : 'Tarefa cancelada'),
    onError: (error) => toast.error('Não foi possível concluir a ação', getErrorMessage(error)),
    onSettled: () => client.invalidateQueries({ queryKey: ['admin', 'jobs'] }),
  });

  const filter = (key: 'status' | 'type', value: string) => setFilters((current) => ({ ...current, [key]: value, page: 1 }));

  return (
    <>
      <PageHeader title="Processamento" description="Tarefas executadas em segundo plano pelo servidor." />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <Select
          aria-label="Filtrar por situação"
          className="sm:w-52"
          value={filters.status}
          onChange={(value) => filter('status', value)}
          options={[
            { value: 'all', label: 'Todas as situações' },
            ...Object.entries(JOB_STATUS).map(([value, { label }]) => ({ value, label })),
          ]}
        />
        <Select
          aria-label="Filtrar por tipo"
          className="sm:w-56"
          value={filters.type}
          onChange={(value) => filter('type', value)}
          options={[{ value: 'all', label: 'Todos os tipos' }, ...Object.entries(JOB_TYPES).map(([value, label]) => ({ value, label }))]}
        />
      </div>

      {jobs.isPending ? (
        <SkeletonList rows={4} />
      ) : !jobs.data ? (
        <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
      ) : jobs.data.items.length === 0 ? (
        <EmptyState
          title="Nenhuma tarefa"
          description="Não há tarefas para os filtros atuais."
          action={filters.page > 1 ? <Button onClick={() => setFilters((current) => ({ ...current, page: 1 }))}>Voltar à primeira página</Button> : undefined}
        />
      ) : (
        <>
          {jobs.isError && <Notice tone="warning">Exibindo os últimos dados recebidos. {getErrorMessage(jobs.error)}</Notice>}
          <ul className="ui-rows panel divide-y divide-line" aria-busy={jobs.isPlaceholderData}>
            {jobs.data.items.map((job) => {
              const status = JOB_STATUS[job.status];
              const summary = resultSummary(job.result, job.provider);
              const running = action.isPending && action.variables.id === job.id;
              const type = JOB_TYPES[job.type] ?? job.type;
              const name = job.provider ? `${type} · ${providerLabel(job.provider)}` : type;
              return (
                <li key={job.id} className="flex flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-sans text-sm font-semibold tracking-normal">{name}</h2>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {job.type === 'METADATA' &&
                        job.targetId &&
                        (job.targetId === 'bulk' ? (
                          <span className="text-sm text-muted">Lote do acervo</span>
                        ) : (
                          <Link to={`/media/${encodeURIComponent(job.targetId)}`} className="text-sm underline">
                            Abrir obra
                          </Link>
                        ))}
                    </div>
                    {(job.status === 'FAILED' || job.status === 'CANCELLED') && (
                      <Button size="sm" loading={running} disabled={action.isPending} onClick={() => action.mutate({ id: job.id, kind: 'retry' })}>
                        Repetir
                      </Button>
                    )}
                    {job.status === 'QUEUED' && (
                      <Button size="sm" loading={running} disabled={action.isPending} onClick={() => action.mutate({ id: job.id, kind: 'cancel' })}>
                        Cancelar
                      </Button>
                    )}
                  </div>
                  {job.status === 'RUNNING' && job.progress != null && job.progress >= 0 && job.progress <= 100 && (
                    <div className="flex items-center gap-3">
                      <Progress value={job.progress} label={`Progresso: ${name}`} />
                      <span className="text-xs text-muted tabular-nums">{job.progress}%</span>
                    </div>
                  )}
                  {job.error && <p className="text-sm break-words text-danger-text">{job.error}</p>}
                  {summary && <p className="text-sm">{summary}</p>}
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span>Tentativas: {job.attempts}</span>
                    <span>Criada: {formatDate(job.createdAt)}</span>
                    {job.startedAt && <span>Iniciada: {formatDate(job.startedAt)}</span>}
                    {job.finishedAt && <span>Finalizada: {formatDate(job.finishedAt)}</span>}
                  </p>
                </li>
              );
            })}
          </ul>
          <Pagination
            page={filters.page}
            totalPages={jobs.data.totalPages}
            onChange={(page) => setFilters((current) => ({ ...current, page }))}
          />
        </>
      )}
    </>
  );
}
