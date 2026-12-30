import { useQuery } from '@tanstack/react-query';
import { useVersionName } from '@/components/brand/VersionLabel';
import { useContext, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader, SectionTitle } from '@/components/ui/headers';
import { ErrorState, Notice } from '@/components/ui/states';
import { adminKeys } from '@/features/admin/queries';
import { StorageUsage } from '@/features/admin/StorageUsage';
import { useCan } from '@/features/auth/session';
import { UploadContext } from '@/features/uploads/context';
import { STORAGE_STATUS } from '@/features/libraries/meta';
import { apiFetch } from '@/lib/api';
import { formatBytes, formatDuration, plural } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AdminOverview } from '@/lib/types';
import { cn, getErrorMessage } from '@/lib/utils';

const NAMES: Record<string, string> = { database: 'Banco de dados', redis: 'Redis' };

const SERVICE_STATUS = {
  up: { label: 'Operacional', tone: 'success' },
  degraded: { label: 'Degradado', tone: 'warning' },
  down: { label: 'Fora do ar', tone: 'danger' },
} as const;

interface Issue {
  tone: 'warning' | 'danger';
  title: string;
  text: string;
  to?: string;
}

/** Só o que pede uma ação, do mais grave ao menos grave. */
export function attention({ services, storage }: Pick<AdminOverview, 'services' | 'storage'>): Issue[] {
  const issues: Issue[] = services
    .filter((service) => service.status !== 'up')
    .map((service) => ({
      tone: 'danger',
      title: `${NAMES[service.name] ?? service.name}: ${SERVICE_STATUS[service.status].label.toLowerCase()}`,
      text: service.message ?? 'O serviço não respondeu.',
    }));
  for (const location of storage) {
    const { name, status, totalBytes, freeBytes } = location;
    if (status === 'MISSING' || status === 'UNAVAILABLE') {
      issues.push({ tone: 'danger', title: `${name}: ${STORAGE_STATUS[status].label.toLowerCase()}`, text: 'Os vídeos desta pasta não podem ser assistidos agora.', to: '/admin/storage' });
    } else if (totalBytes && freeBytes != null && (totalBytes - freeBytes) / totalBytes >= 0.9) {
      issues.push({ tone: 'warning', title: `${name}: pouco espaço`, text: `Restam ${formatBytes(freeBytes)} de ${formatBytes(totalBytes)}.`, to: '/admin/storage' });
    }
  }
  return issues.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));
}

function Definitions({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line border-y border-line text-sm">
      {rows.map(([term, value]) => (
        <div key={term} className="flex flex-wrap justify-between gap-2 py-2.5">
          <dt className="text-muted">{term}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function OverviewPage() {
  useDocumentTitle('Visão geral');
  const can = useCan();
  const versionName = useVersionName();
  const uploads = useContext(UploadContext);
  const overview = useQuery({
    queryKey: adminKeys.overview,
    queryFn: ({ signal }) => apiFetch<AdminOverview>('/api/admin/overview', { signal }),
    refetchInterval: 15_000,
  });

  if (overview.isPending) return <SkeletonList rows={4} />;
  if (!overview.data) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;

  const { data } = overview;
  const { system } = data;
  const { metrics } = data;
  const issues = attention(data);
  const count = (value: number | null | undefined) => (value == null ? 'Indisponível' : value.toLocaleString('pt-BR'));
  const openTransfers = can('media.upload') ? uploads?.openCenter : undefined;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="Visão geral" description={`${versionName}, no ar há ${formatDuration(data.uptimeSeconds)}`} />
      {overview.isError && <Notice tone="warning">Exibindo os últimos dados recebidos. {getErrorMessage(overview.error)}</Notice>}

      <section aria-labelledby="atencao">
        <h2 id="atencao" className="text-lg font-semibold">
          {issues.length ? 'Precisa de atenção' : 'Nada precisa de atenção'}
        </h2>
        {issues.length ? (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {issues.map((issue) => (
              <li key={issue.title} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <TriangleAlert aria-hidden className={cn('mt-0.5 size-4 shrink-0', issue.tone === 'danger' ? 'text-danger' : 'text-warning')} />
                  <div className="min-w-0">
                    <p className="font-medium break-words">{issue.title}</p>
                    <p className="text-sm break-words text-muted">{issue.text}</p>
                  </div>
                </div>
                {issue.to && (
                  <Link to={issue.to} className={buttonClass('secondary', 'sm')}>
                    Ver armazenamento
                  </Link>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">Serviços e discos respondem normalmente.</p>
        )}
      </section>

      <div className="grid items-start gap-10 lg:grid-cols-2">
        <section>
          <SectionTitle>Discos</SectionTitle>
          {data.storage.length === 0 ? (
            <p className="text-sm text-muted">Nenhum local de armazenamento cadastrado.</p>
          ) : (
            <ul className="flex flex-col gap-6">
              {data.storage.map((location) => (
                <li key={location.locationId}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium break-words">{location.name}</h3>
                    {location.status !== 'READY' && (
                      <Badge tone={STORAGE_STATUS[location.status].tone}>{STORAGE_STATUS[location.status].label}</Badge>
                    )}
                  </div>
                  <StorageUsage {...location} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <SectionTitle>Agora</SectionTitle>
          <Definitions
            rows={[
              ['Assistindo', count(metrics.activePlaybackSessions)],
              [
                'Envios em andamento',
                openTransfers ? (
                  <button type="button" onClick={openTransfers} className="underline">
                    {count(metrics.activeUploads)}
                  </button>
                ) : (
                  count(metrics.activeUploads)
                ),
              ],
              [
                'Tarefas na fila',
                <Link key="jobs" to="/admin/jobs" className="underline">
                  {count(metrics.pendingJobs)}
                </Link>,
              ],
              ['Aparelhos conectados', count(metrics.activeSessions)],
            ]}
          />
        </section>

        <section>
          <SectionTitle>Acervo</SectionTitle>
          <Definitions
            rows={[
              ['Filmes', count(metrics.movies)],
              ['Séries', `${count(metrics.series)} (${plural(metrics.episodes ?? 0, 'episódio', 'episódios')})`],
              ['Bibliotecas', count(metrics.libraries)],
              ['Usuários', count(metrics.users)],
              ['Espaço usado pelos vídeos', formatBytes(metrics.storageUsedByMediaBytes)],
            ]}
          />
        </section>

        <section>
          <SectionTitle>Servidor</SectionTitle>
          <Definitions
            rows={[
              ...data.services.map((service): [string, ReactNode] => [
                NAMES[service.name] ?? service.name,
                `${SERVICE_STATUS[service.status].label}${service.latencyMs != null ? `, ${service.latencyMs} ms` : ''}`,
              ]),
              ['Processador', plural(system.cpuCores, 'núcleo', 'núcleos')],
              ...(system.loadAverage
                ? [['Carga (1, 5 e 15 min)', system.loadAverage.map((value) => value.toFixed(2)).join('  ')] as [string, ReactNode]]
                : []),
              ['Memória livre', `${formatBytes(system.memoryFreeBytes)} de ${formatBytes(system.memoryTotalBytes)}`],
              ['Memória do Nexora', formatBytes(system.processMemoryRssBytes)],
              ['Máquina ligada há', formatDuration(system.hostUptimeSeconds)],
              ['Plataforma', `${system.platform}${system.isContainer ? ', em contêiner' : ''}, Node.js ${system.nodeVersion}`],
            ]}
          />
        </section>
      </div>
    </div>
  );
}
