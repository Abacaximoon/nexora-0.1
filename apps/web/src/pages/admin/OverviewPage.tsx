import { useQuery } from '@tanstack/react-query';
import { useVersionName } from '@/components/brand/VersionLabel';
import { useContext, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Card, SkeletonList } from '@/components/ui/display';
import { PageHeader, SectionTitle } from '@/components/ui/headers';
import { ErrorState, Notice } from '@/components/ui/states';
import { adminKeys } from '@/features/admin/queries';
import { StorageUsage } from '@/features/admin/StorageUsage';
import { useCan } from '@/features/auth/session';
import { UploadContext } from '@/features/uploads/context';
import { STORAGE_STATUS } from '@/features/libraries/meta';
import { apiFetch } from '@/lib/api';
import { formatBytes, formatDate, formatDuration } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AdminOverview } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

const METRICS: Record<string, string> = {
  users: 'Usuários',
  activeSessions: 'Sessões ativas',
  libraries: 'Bibliotecas',
  movies: 'Filmes',
  series: 'Séries',
  episodes: 'Episódios',
  mediaItems: 'Itens no acervo',
  libraryItems: 'Itens no acervo',
  storageTotalBytes: 'Capacidade total',
  storageFreeBytes: 'Espaço livre',
  storageUsedByMediaBytes: 'Usado por mídias',
  activeUploads: 'Uploads ativos',
  pendingJobs: 'Tarefas pendentes',
  activePlaybackSessions: 'Reproduções ativas',
};

const NAMES: Record<string, string> = {
  database: 'Banco de dados',
  redis: 'Redis',
  gpu: 'GPU',
  transcoding: 'Transcodificação',
  bandwidth: 'Banda',
  loadAverage: 'Carga média',
};

const formatMetric = (key: string, value: number | null) =>
  value == null ? 'Indisponível' : key.endsWith('Bytes') ? formatBytes(value) : value.toLocaleString('pt-BR');

const SERVICE_STATUS = {
  up: { label: 'Operacional', tone: 'success' },
  degraded: { label: 'Degradado', tone: 'warning' },
  down: { label: 'Fora do ar', tone: 'danger' },
} as const;

function Definitions({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map(([term, value]) => (
        <div key={term} className="flex flex-wrap justify-between gap-2 py-2">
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
  const links: Record<string, string | undefined> = { pendingJobs: '/admin/jobs' };
  // Os envios em andamento ficam na central de Transferências, não na Caixa de entrada.
  const actions: Record<string, (() => void) | undefined> = {
    activeUploads: can('media.upload') ? uploads?.openCenter : undefined,
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Visão geral" description={`${versionName} · no ar há ${formatDuration(data.uptimeSeconds)} (desde ${formatDate(data.startedAt)})`} />
      {overview.isError && <Notice tone="warning">Exibindo os últimos dados recebidos. {getErrorMessage(overview.error)}</Notice>}

      <section aria-label="Números do acervo">
        <dl className="ui-metrics grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-5">
          {Object.entries(data.metrics).map(([key, value]) => (
            <div key={key} className="relative flex flex-col-reverse justify-end bg-surface p-4 has-[a,button]:hover:bg-surface-2">
              <dt className="text-xs text-muted">
                {links[key] ? (
                  // O link cobre o cartão inteiro.
                  <Link to={links[key]} className="underline after:absolute after:inset-0">
                    {METRICS[key] ?? key}
                  </Link>
                ) : actions[key] ? (
                  <button type="button" onClick={actions[key]} className="text-left underline after:absolute after:inset-0">
                    {METRICS[key] ?? key}
                  </button>
                ) : (
                  (METRICS[key] ?? key)
                )}
              </dt>
              <dd className="font-display text-2xl font-bold tabular-nums">{formatMetric(key, value)}</dd>
            </div>
          ))}
        </dl>
        {data.notes.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {data.notes.map((note) => (
              <li key={note.metric} className="flex flex-wrap items-baseline gap-2">
                <Badge tone="warning">Indisponível</Badge>
                <span className="font-medium">{NAMES[note.metric] ?? METRICS[note.metric] ?? note.metric}</span>
                <span className="text-muted">{note.message.replace(/^Indisponível:\s*/, '')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <SectionTitle>Sistema</SectionTitle>
          <Card>
            <Definitions
              rows={[
                ['Processador', `${system.cpuCores} núcleos`],
                ['Carga média (1, 5, 15 min)', system.loadAverage ? system.loadAverage.map((value) => value.toFixed(2)).join(' · ') : 'Indisponível'],
                ['Memória livre', `${formatBytes(system.memoryFreeBytes)} de ${formatBytes(system.memoryTotalBytes)}`],
                ['Memória do processo', formatBytes(system.processMemoryRssBytes)],
                ['Host ligado há', formatDuration(system.hostUptimeSeconds)],
                ['Plataforma', `${system.platform}${system.isContainer ? ' (container)' : ''}`],
                ['Node.js', system.nodeVersion],
              ]}
            />
          </Card>
        </section>
        <section>
          <SectionTitle>Serviços</SectionTitle>
          <Card>
            <ul className="divide-y divide-line">
              {data.services.map((service) => (
                <li key={service.name} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{NAMES[service.name] ?? service.name}</p>
                    {service.message && <p className="text-xs break-words text-muted">{service.message}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {service.latencyMs != null && <span className="text-xs text-muted tabular-nums">{service.latencyMs} ms</span>}
                    <Badge tone={SERVICE_STATUS[service.status].tone}>{SERVICE_STATUS[service.status].label}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      </div>

      <section>
        <SectionTitle>Armazenamento</SectionTitle>
        {data.storage.length === 0 ? (
          <p className="text-sm text-muted">Nenhum local de armazenamento cadastrado.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.storage.map((location) => (
              <Card key={location.locationId}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold break-words">{location.name}</h3>
                  <Badge tone={STORAGE_STATUS[location.status].tone}>{STORAGE_STATUS[location.status].label}</Badge>
                </div>
                <StorageUsage {...location} />
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
