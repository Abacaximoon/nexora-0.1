import { useState } from 'react';
import { isLinked, otherProviderMessage } from '@/features/metadata/linked';
import { ProviderItemPanel } from '@/features/metadata/ProviderItemPanel';
import { apiFetch } from '@/lib/api';
import type { MediaDetail, TmdbMediaKind, TmdbSearchResult } from '@/lib/types';
import { TmdbMatchDialog } from './TmdbMatchDialog';

/** Correspondência da obra; aparece para quem pode editar metadados. */
export function TmdbItemPanel({ media }: { media: MediaDetail }) {
  const [searching, setSearching] = useState(false);
  if (!media.tmdb) return null;
  const { status, tmdbId, error, ready } = media.tmdb;
  const base = `/api/media/${encodeURIComponent(media.id)}/tmdb`;
  const kind: TmdbMediaKind = media.type === 'SERIES' ? 'tv' : 'movie';

  return (
    <ProviderItemPanel
      mediaId={media.id}
      name="TMDB"
      field="tmdb"
      status={status}
      externalId={tmdbId}
      failure={error}
      blocked={
        isLinked(media.tvmaze, media.tvmaze?.tvmazeId)
          ? otherProviderMessage('TVmaze')
          : ready === false
            ? 'Busca e atualização indisponíveis: um administrador precisa salvar a credencial e autorizar o envio em Administração › Metadados e provedores.'
            : null
      }
      searching={searching}
      onSearchingChange={setSearching}
      dialog={(markPending) => (
        <TmdbMatchDialog
          open
          onOpenChange={setSearching}
          kind={kind}
          initialTitle={media.title}
          initialYear={media.year}
          search={async ({ query, year }) => {
            const params = new URLSearchParams({ query });
            if (year) params.set('year', String(year));
            return (await apiFetch<{ results: TmdbSearchResult[] }>(`${base}/search?${params}`)).results;
          }}
          apply={async (result) => {
            await apiFetch(base, { method: 'PUT', body: { tmdbId: result.tmdbId, mediaType: result.mediaType } });
            markPending();
          }}
        />
      )}
    />
  );
}
