import type { ReactNode } from 'react';
import { Card } from '@/components/ui/display';
import { formatBytes, formatDate } from '@/lib/format';
import { ENGINE_PROVIDERS, type EngineDashboard, type EngineProviderHealth } from '@/lib/types';
import { providerName } from './shared';

const HEALTH: Record<EngineProviderHealth['state'], string> = {
  ok: 'Disponível',
  degraded: 'Instável',
  unavailable: 'Indisponível',
  disabled: 'Desativado',
  unknown: 'Ainda não verificado',
};

function Tile({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={`min-w-0 ${className ?? ''}`}>
      <h3 className="text-sm font-medium text-muted">{title}</h3>
      {children}
    </Card>
  );
}

const Figure = ({ value }: { value: number }) => <p className="text-2xl font-bold tabular-nums">{value.toLocaleString('pt-BR')}</p>;

export function MonitorCards({ data, lastOutcome }: { data: EngineDashboard; lastOutcome: string | null }) {
  const { stats, cache, legacy, activeJob } = data;
  const health = new Map(data.providers.map((entry) => [entry.provider, entry]));
  const providers = [
    ...ENGINE_PROVIDERS.map((id) => ({ name: providerName(id), state: HEALTH[health.get(id)?.state ?? 'unknown'] })),
    { name: 'TVmaze', state: legacy.tvmaze.consent ? 'Ativo' : 'Inativo' },
    { name: 'TMDB', state: legacy.tmdb.configured && legacy.tmdb.consent ? 'Ativo' : 'Inativo' },
  ];
  return (
    <section aria-labelledby="engine-monitor">
      <h2 id="engine-monitor" className="mb-3 text-lg font-semibold">
        Acompanhamento
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tile title="Mídias identificadas">
          <Figure value={stats.identified} />
          <p className="text-xs text-muted">de {stats.total.toLocaleString('pt-BR')} no acervo</p>
        </Tile>
        <Tile title="Pendentes">
          <Figure value={stats.pending} />
        </Tile>
        <Tile title="Sem correspondência">
          <Figure value={stats.unmatched} />
        </Tile>
        <Tile title="Imagens ausentes">
          <Figure value={stats.missingImages} />
        </Tile>
        <Tile title="Última sincronização">
          <p className="font-semibold">{data.lastSyncAt ? formatDate(data.lastSyncAt) : 'Ainda não houve'}</p>
        </Tile>
        <Tile title="Cache">
          <p className="font-semibold">
            {formatBytes(cache.bytes)} · {cache.entries.toLocaleString('pt-BR')} {cache.entries === 1 ? 'entrada' : 'entradas'}
          </p>
          <p className="text-xs text-muted">Imagens: {formatBytes(cache.imagesBytes)}</p>
        </Tile>
        <Tile title="Progresso das pesquisas" className="sm:col-span-2 lg:col-span-3">
          <p className="text-sm">
            {activeJob && activeJob.status !== 'COMPLETED' && activeJob.status !== 'FAILED' && activeJob.status !== 'CANCELLED'
              ? `Em andamento: ${Math.round(activeJob.progress)}%`
              : 'Nenhuma pesquisa em andamento'}
          </p>
          {lastOutcome && <p className="text-xs text-muted">Última: {lastOutcome}</p>}
        </Tile>
        <Tile title="Provedores disponíveis e indisponíveis" className="sm:col-span-2 lg:col-span-1">
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {providers.map((entry) => (
              <li key={entry.name} className="flex flex-wrap justify-between gap-x-3">
                <span className="min-w-0 break-words">{entry.name}</span>
                <span className="font-semibold">{entry.state}</span>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile title="Erros de sincronização" className="sm:col-span-2">
          {data.errors.length === 0 ? (
            <p className="text-sm">Nenhum erro registrado</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-2 text-sm">
              {data.errors.slice(0, 5).map((error, index) => (
                <li key={`${error.at}-${index}`} className="break-words">
                  <span className="block text-xs text-muted">
                    {formatDate(error.at)} · {providerName(error.provider)}
                  </span>
                  {error.message}
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>
    </section>
  );
}
