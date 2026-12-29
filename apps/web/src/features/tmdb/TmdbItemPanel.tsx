import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Unlink } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { SectionTitle } from '@/components/ui/headers';
import { Notice } from '@/components/ui/states';
import { invalidateCatalog, mediaKey } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import type { CommunityRating, MediaDetail, TmdbItemState, TmdbMediaKind, TmdbSearchResult } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { TmdbMatchDialog } from './TmdbMatchDialog';

export const ratingLabel = ({ average, votes }: CommunityRating) =>
  `TMDB ${average.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/10 (${votes.toLocaleString('pt-BR')} ${votes === 1 ? 'voto' : 'votos'})`;

const STATUS: Record<TmdbItemState['status'], string> = {
  NONE: 'Ainda sem dados do TMDB.',
  PENDING: 'Buscando dados no TMDB…',
  MATCHED: 'Vinculada ao TMDB.',
  AMBIGUOUS: 'Há mais de um resultado possível. Procure e escolha o certo.',
  NOT_FOUND: 'Nada foi encontrado automaticamente. Procure por outro título.',
  UNLINKED: 'Desvinculada: não entra na busca automática.',
};

/** Correspondência da obra; aparece para quem pode editar metadados. */
export function TmdbItemPanel({ media }: { media: MediaDetail }) {
  const client = useQueryClient();
  const [searching, setSearching] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [pending, setPending] = useState<'refresh' | 'unlink' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const status = media.tmdb?.status;
  const blockedId = useId();
  const previous = useRef(status);

  // Quando o servidor termina, os cartões também precisam das capas e dos títulos novos.
  useEffect(() => {
    if (previous.current === 'PENDING' && status !== 'PENDING') void invalidateCatalog(client);
    previous.current = status;
  }, [client, status]);

  if (!media.tmdb) return null;
  const { tmdbId, error: failure } = media.tmdb;
  const base = `/api/media/${encodeURIComponent(media.id)}/tmdb`;
  const kind: TmdbMediaKind = media.type === 'SERIES' ? 'tv' : 'movie';
  const busy = pending !== null || status === 'PENDING';
  const blocked = media.tmdb.ready === false;
  const describedBy = blocked ? blockedId : undefined;

  // O servidor respondeu 202: mostra a espera já e deixa a consulta periódica confirmar o fim.
  const markPending = () =>
    client.setQueryData<MediaDetail>(mediaKey(media.id), (current) =>
      current?.tmdb ? { ...current, tmdb: { ...current.tmdb, status: 'PENDING', error: null } } : current,
    );

  async function run(action: 'refresh' | 'unlink', task: () => Promise<void>) {
    setPending(action);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-label="Dados do TMDB" className="mt-10 max-w-3xl">
      <SectionTitle>Dados do TMDB</SectionTitle>
      <p role="status" className="mb-3 text-sm text-muted">
        {STATUS[media.tmdb.status]}
      </p>
      {(error || failure) && (
        <div className="mb-3">
          <Notice tone="danger">{error || failure}</Notice>
        </div>
      )}
      {blocked && (
        <p id={blockedId} className="mb-3 text-sm text-muted">
          Busca e atualização indisponíveis: um administrador precisa salvar a credencial e autorizar o envio em Administração › TMDB.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || blocked} aria-describedby={describedBy} onClick={() => setSearching(true)} icon={<Search aria-hidden className="size-4" />}>
          Procurar no TMDB
        </Button>
        {tmdbId !== null && (
          <>
            <Button
              loading={pending === 'refresh'}
              disabled={busy || blocked}
              aria-describedby={describedBy}
              icon={<RefreshCw aria-hidden className="size-4" />}
              onClick={() =>
                void run('refresh', async () => {
                  await apiFetch(`${base}/refresh`, { method: 'POST' });
                  markPending();
                })
              }
            >
              Atualizar dados
            </Button>
            <Button
              variant="ghost"
              loading={pending === 'unlink'}
              disabled={busy}
              icon={<Unlink aria-hidden className="size-4" />}
              onClick={() => setUnlinking(true)}
            >
              Desvincular
            </Button>
          </>
        )}
      </div>

      {searching && (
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
      <ConfirmDialog
        open={unlinking}
        onOpenChange={setUnlinking}
        title="Desvincular do TMDB?"
        description="Os dados vindos do TMDB são removidos e os anteriores voltam. Suas edições manuais ficam como estão."
        confirmLabel="Desvincular"
        onConfirm={() => {
          setUnlinking(false);
          void run('unlink', async () => {
            await apiFetch(base, { method: 'DELETE' });
            await invalidateCatalog(client);
          });
        }}
      />
    </section>
  );
}
