import { isLinked, otherProviderMessage } from '@/features/metadata/linked';
import { ProviderItemPanel } from '@/features/metadata/ProviderItemPanel';
import { apiFetch } from '@/lib/api';
import type { MediaDetail, TvmazeSearchResult } from '@/lib/types';
import { TvmazeMatchDialog } from './TvmazeMatchDialog';

export interface TvmazeItemPanelProps {
  media: MediaDetail;
  /** Controlado pela página: a orientação de série sem capa abre a mesma busca. */
  searching: boolean;
  onSearchingChange: (searching: boolean) => void;
}

export function TvmazeItemPanel({ media, searching, onSearchingChange }: TvmazeItemPanelProps) {
  if (!media.tvmaze) return null;
  const { status, tvmazeId, error, ready } = media.tvmaze;
  const base = `/api/media/${encodeURIComponent(media.id)}/tvmaze`;

  return (
    <ProviderItemPanel
      mediaId={media.id}
      name="TVmaze"
      field="tvmaze"
      status={status}
      externalId={tvmazeId}
      failure={error}
      blocked={
        isLinked(media.tmdb, media.tmdb?.tmdbId)
          ? otherProviderMessage('TMDB')
          : ready === false
            ? 'Busca e atualização indisponíveis: um administrador precisa autorizar o envio ao TVmaze em Administração › Metadados e provedores.'
            : null
      }
      searching={searching}
      onSearchingChange={onSearchingChange}
      dialog={(markPending) => (
        <TvmazeMatchDialog
          open
          onOpenChange={onSearchingChange}
          initialTitle={media.title}
          initialYear={media.year}
          search={async ({ query, year }) => {
            const params = new URLSearchParams({ query });
            if (year) params.set('year', String(year));
            else params.set('ignoreYear', 'true');
            return (await apiFetch<{ results: TvmazeSearchResult[] }>(`${base}/search?${params}`)).results;
          }}
          apply={async ({ tvmazeId: chosen }) => {
            await apiFetch(base, { method: 'PUT', body: { tvmazeId: chosen } });
            markPending();
          }}
        />
      )}
    />
  );
}
