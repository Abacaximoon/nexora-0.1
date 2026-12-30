import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';
import { formatDate } from '@/lib/format';
import type { EngineItemState, EngineProviderId } from '@/lib/types';
import { FIELD_LABEL, STATUS_LABEL } from './itemShared';
import { providerName, safeUrl } from './shared';

export function ExternalLink({ href, children }: { href: string | null | undefined; children: string }) {
  const url = safeUrl(href);
  if (!url) return <>{children}</>;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="underline">
      {children}
    </a>
  );
}

export function Thumb({ src, title }: { src: string | null; title: string }) {
  // Só imagens da própria API: o navegador não contata o provedor.
  return src?.startsWith('/api/') ? (
    <img src={src} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded-sm object-cover" />
  ) : (
    <span aria-hidden className="flex h-24 w-16 shrink-0 items-center justify-center rounded-sm bg-surface-2 text-2xl font-bold">
      {[...title.trim()][0]?.toUpperCase() ?? '?'}
    </span>
  );
}

export function EntryList({ state, anime }: { state: EngineItemState; anime: boolean }) {
  if (!state.entries.length) return null;
  return (
    <ul aria-label={anime ? 'Temporada local e obra no provedor' : 'Obra vinculada'} className="mt-1 divide-y divide-line">
      {state.entries.map((entry) => (
        <li key={`${entry.externalId}-${entry.seasonNumber}`} className="py-1.5 break-words">
          {anime && (
            <span className="text-muted">
              {entry.seasonNumber === null ? 'Sem temporada' : entry.seasonNumber === 0 ? 'Especiais' : `Temporada ${entry.seasonNumber}`}
              {' ← '}
            </span>
          )}
          <span className="font-medium">{entry.title ?? entry.externalId}</span>
          <span className="block text-xs text-muted">
            {[
              entry.startDate?.slice(0, 4),
              entry.format,
              entry.episodesCount ? `${entry.episodesCount} episódios` : null,
              `id ${entry.externalId}`,
              entry.primary ? 'principal' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function StatusSection({
  title,
  state,
  anime,
  disabled,
  onUse,
}: {
  title: string;
  state: EngineItemState | null;
  anime: boolean;
  disabled: boolean;
  onUse: (provider: EngineProviderId, externalId: string) => void;
}) {
  const status = state?.status ?? 'NONE';
  const sources = new Map<string, string[]>();
  for (const field of state?.fields ?? []) {
    sources.set(field.source, [...(sources.get(field.source) ?? []), FIELD_LABEL[field.field] ?? field.field]);
  }
  return (
    <section aria-labelledby="engine-status" className="flex flex-col gap-2 text-sm">
      <h3 id="engine-status" className="text-base font-semibold">
        Situação
      </h3>
      <p className="font-medium break-words">{title}</p>
      <p role="status">{STATUS_LABEL[status]}</p>
      {state?.error && <Notice tone="danger">{state.error}</Notice>}
      {state?.primary && status === 'MATCHED' && (
        <p>
          Provedor principal: <ExternalLink href={state.url}>{providerName(state.primary)}</ExternalLink>
          {state.confidence !== null && ` · confiança ${Math.round(state.confidence * 100)}%`}
          {state.manual && ' · escolhida manualmente'}
        </p>
      )}
      {state && <EntryList state={state} anime={anime} />}
      {state?.nextEpisode && (
        <p>
          Próximo episódio: {state.nextEpisode.number}
          {state.nextEpisode.airDate && ` em ${formatDate(state.nextEpisode.airDate).split(',')[0]}`}
        </p>
      )}
      {state && (status === 'AMBIGUOUS' || status === 'NOT_FOUND') && state.candidates.length > 0 && (
        <div>
          <h4 className="font-semibold">Sugestões para confirmar</h4>
          <ul className="mt-2 flex flex-col gap-2">
            {state.candidates.map((candidate) => (
              <li key={`${candidate.provider}-${candidate.externalId}`} className="panel flex gap-3 p-3">
                <Thumb src={candidate.imageUrl} title={candidate.title} />
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span className="font-semibold break-words">
                    {candidate.title}
                    {candidate.year ? ` (${candidate.year})` : ''}
                  </span>
                  <span className="text-xs text-muted">{providerName(candidate.provider)}</span>
                  <Button
                    size="sm"
                    disabled={disabled}
                    aria-label={`Usar esta: ${candidate.title} (${providerName(candidate.provider)})`}
                    onClick={() => onUse(candidate.provider, candidate.externalId)}
                  >
                    Usar esta
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {Boolean(state?.ratings.length) && (
        <p>
          Avaliações:{' '}
          {state!.ratings.map((rating, index) => (
            <span key={rating.source}>
              {index > 0 && ', '}
              <ExternalLink href={rating.url}>{providerName(rating.source)}</ExternalLink>{' '}
              {rating.value.toLocaleString('pt-BR')}/{rating.scale}
            </span>
          ))}
        </p>
      )}
      {Boolean(state?.related.length) && (
        <div>
          <h4 className="font-semibold">Obras relacionadas</h4>
          <ul>
            {state!.related.map((related) => (
              <li key={`${related.provider}-${related.externalId}-${related.relation}`} className="break-words">
                <ExternalLink href={related.url}>{related.title ?? related.externalId}</ExternalLink>
                <span className="text-muted"> ({[related.relation, related.format, related.year].filter(Boolean).join(', ')})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sources.size > 0 && (
        <div>
          <h4 className="font-semibold">Origem das informações</h4>
          <ul>
            {[...sources].map(([source, fields]) => (
              <li key={source} className="break-words">
                {providerName(source)}: <span className="text-muted">{fields.join(', ')}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {state && <Attribution state={state} />}
    </section>
  );
}

export function Attribution({ state }: { state: Pick<EngineItemState, 'attribution'> }) {
  if (!state.attribution?.length) return null;
  return (
    <ul aria-label="Créditos dos dados" className="text-xs text-muted">
      {state.attribution.map((entry) => (
        <li key={entry.provider} className="break-words">
          <ExternalLink href={entry.url}>{entry.name}</ExternalLink>: {entry.text} Licença:{' '}
          <ExternalLink href={entry.licenseUrl}>{entry.license}</ExternalLink>
        </li>
      ))}
    </ul>
  );
}
