import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { SkeletonList } from '@/components/ui/display';
import { Select } from '@/components/ui/select';
import { ErrorState, Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useCan } from '@/features/auth/session';
import { EpisodeEditDialog, MediaEditDialog } from '@/features/media/EditDialogs';
import { invalidateCatalog, useMediaDetail } from '@/features/media/queries';
import { ApiError, apiFetch, type ApiOptions } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type {
  EngineGrouping,
  EngineIdentifyInput,
  EngineItemMetadata,
  EngineProviderId,
  Episode,
  MediaDetail,
} from '@/lib/types';
import { itemKey, itemUrl, pendingData } from './itemShared';
import { SearchSection } from './SearchSection';
import { engineErrorMessage, providerName, useEngineDashboard } from './shared';
import { EntryList, StatusSection } from './StatusSection';

const ACTION_LABEL: Record<string, string> = {
  apply: 'Identificação aplicada',
  link: 'Obra escolhida manualmente',
  unlink: 'Vínculo desfeito',
  restore: 'Histórico restaurado',
};

interface Confirmation {
  title: string;
  description: string;
  label: string;
  run: () => void;
}

export function EngineIdentifyDialog({ mediaId, onClose }: { mediaId: string; onClose: () => void }) {
  const media = useMediaDetail(mediaId);
  const item = useQuery({
    queryKey: itemKey(mediaId),
    queryFn: async ({ signal }) => {
      const data = await apiFetch<EngineItemMetadata>(itemUrl(mediaId), { signal });
      return { state: data?.state ?? null, history: data?.history ?? [] };
    },
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.state?.status === 'PENDING' ? 2_000 : false),
  });

  return (
    <Dialog
      open
      wide
      title="Corrigir identificação"
      description="Confira de qual obra vêm os dados e escolha outra se estiver errado."
      onOpenChange={(open) => !open && onClose()}
    >
      {media.data && item.data ? (
        <Content media={media.data} data={item.data} />
      ) : media.isError || item.isError ? (
        <ErrorState
          error={item.error ?? media.error}
          onRetry={() => {
            void media.refetch();
            void item.refetch();
          }}
        />
      ) : (
        <SkeletonList rows={3} label="Carregando identificação" />
      )}
    </Dialog>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 id={id} className="text-base font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Content({ media, data }: { media: MediaDetail; data: EngineItemMetadata }) {
  const client = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const dashboard = useEngineDashboard(can('settings.manage'));
  const { state, history } = data;
  const status = state?.status ?? 'NONE';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentMissing, setConsentMissing] = useState(false);
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [grouping, setGrouping] = useState<EngineGrouping | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingEpisode, setEditingEpisode] = useState<Episode | null>(null);

  const isSeries = media.type === 'SERIES';
  const episodes = (media.series?.seasons ?? []).flatMap((season) => season.episodes);
  const anime =
    isSeries &&
    (Boolean(state?.entries.some((entry) => entry.seasonNumber !== null)) ||
      ['anilist', 'jikan', 'kitsu'].includes(state?.primary ?? '') ||
      Boolean(state?.grouping));
  const pending = status === 'PENDING';
  const matched = status === 'MATCHED';
  const gated = consentMissing || dashboard.data?.settings.consent === false;
  const disabled = busy || pending;
  const chosenGrouping = grouping ?? state?.grouping ?? 'group';
  const base = itemUrl(media.id);

  // Quando o servidor termina, a obra e os cartões precisam das capas e dos textos novos.
  const previous = useRef(status);
  useEffect(() => {
    if (previous.current === 'PENDING' && status !== 'PENDING') {
      void invalidateCatalog(client);
      void client.invalidateQueries({ queryKey: itemKey(media.id) });
    }
    previous.current = status;
  }, [client, media.id, status]);

  async function act(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (cause) {
      const message = engineErrorMessage(cause);
      if (cause instanceof ApiError && cause.code === 'METADATA_CONSENT_REQUIRED') setConsentMissing(true);
      setError(message);
      toast.error('Não foi possível concluir', message);
    } finally {
      setBusy(false);
    }
  }

  /** O servidor respondeu 202: mostra a espera já e deixa a consulta periódica confirmar o fim. */
  const queue = (path: string, body?: object) =>
    void act(async () => {
      await apiFetch(`${base}/${path}`, { method: 'POST', body });
      await client.cancelQueries({ queryKey: itemKey(media.id) });
      client.setQueryData<EngineItemMetadata>(itemKey(media.id), pendingData);
      void invalidateCatalog(client);
    });

  const change = <T,>(url: string, options: ApiOptions, done: (result: T) => string) =>
    void act(async () => {
      const result = await apiFetch<T>(url, options);
      await Promise.all([client.invalidateQueries({ queryKey: itemKey(media.id) }), invalidateCatalog(client)]);
      toast.success(done(result));
    });

  const use = (provider: EngineProviderId, externalId: string) =>
    queue('identify', { provider, externalId } satisfies EngineIdentifyInput);

  const removeImage = (kind: 'poster' | 'backdrop' | 'still', what: string, episodeId?: string) =>
    setConfirm({
      title: `Remover ${what}?`,
      description:
        kind === 'still'
          ? 'A imagem do provedor sai deste episódio. Entram a miniatura do vídeo e, por último, o fundo da série.'
          : 'A imagem do provedor sai desta obra. Entra a arte local, quando houver.',
      label: 'Remover',
      run: () =>
        change<{ removed: number }>(
          `${base}/images`,
          { method: 'DELETE', body: { kind, episodeId } },
          ({ removed }) => (removed ? `${removed} ${removed === 1 ? 'imagem removida' : 'imagens removidas'}` : 'Não havia imagem de provedor'),
        ),
    });

  const regenerate = (episodeId?: string) =>
    change<{ queued: number }>(
      `/api/media/${encodeURIComponent(media.id)}/thumbnails/regenerate`,
      { method: 'POST', body: { episodeId } },
      ({ queued }) => (queued ? `${queued} ${queued === 1 ? 'miniatura na fila' : 'miniaturas na fila'}` : 'Nenhuma miniatura a gerar'),
    );

  return (
    <div className="flex flex-col gap-5">
      {pending && <Notice>Identificando… As ações voltam quando terminar.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <StatusSection title={media.title} state={state} anime={anime} disabled={disabled || gated} onUse={use} />

      <div className="border-t border-line pt-5">
        <SearchSection media={media} disabled={disabled || gated} gated={gated} onUse={use} />
      </div>

      <Section id="engine-grouping" title="Temporadas e episódios">
        {!anime ? (
          <p className="text-sm text-muted">Disponível para animes.</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              Agrupar evita que temporadas e partes virem obras independentes; separar mantém só a obra escolhida.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="sm:flex-1">
                <Select
                  aria-label="Temporadas do anime"
                  value={chosenGrouping}
                  disabled={disabled || !matched || gated}
                  onChange={(value) => setGrouping(value === 'separate' ? 'separate' : 'group')}
                  options={[
                    { value: 'group', label: 'Agrupar temporadas em uma série' },
                    { value: 'separate', label: 'Separar em obras independentes' },
                  ]}
                />
              </div>
              <Button disabled={disabled || !matched || gated} onClick={() => queue('grouping', { grouping: chosenGrouping })}>
                Aplicar
              </Button>
            </div>
            {!matched && <p className="text-sm text-muted">Identifique a obra para escolher.</p>}
            {state && <div className="text-sm"><EntryList state={state} anime /></div>}
          </>
        )}
      </Section>

      <Section id="engine-images" title="Imagens e miniaturas">
        <p className="text-sm text-muted">Atualizar só completa o que falta e não sobrescreve edições manuais.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={disabled || !matched || gated} onClick={() => queue('refresh')}>
            Atualizar imagens dos provedores
          </Button>
          <Button disabled={disabled || !matched} onClick={() => removeImage('poster', 'a capa do provedor')}>
            Remover capa do provedor
          </Button>
          <Button disabled={disabled || !matched} onClick={() => removeImage('backdrop', 'o fundo do provedor')}>
            Remover fundo do provedor
          </Button>
          {!isSeries && (
            <Button disabled={disabled} onClick={() => regenerate()}>
              Regerar miniatura local
            </Button>
          )}
        </div>
        {!matched && <p className="text-sm text-muted">Imagens de provedores só existem em obras identificadas.</p>}
        {isSeries &&
          (episodes.length === 0 ? (
            <p className="text-sm text-muted">Nenhum episódio indexado.</p>
          ) : (
            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-medium">Episódios ({episodes.length})</summary>
              <p className="pb-2 text-muted">
                Sem imagem do provedor, o episódio usa a miniatura do vídeo (FFmpeg) e, por último, o fundo da série.
              </p>
              <ul className="divide-y divide-line">
                {episodes.map((episode) => {
                  const code = `T${episode.seasonNumber} E${episode.number}`;
                  return (
                    <li key={episode.id} className="flex flex-col gap-1.5 py-2">
                      <span className="break-words">
                        {code} · {episode.title || `Episódio ${episode.number}`}
                      </span>
                      <span className="flex flex-wrap gap-2">
                        <Button size="sm" disabled={disabled} aria-label={`Regerar miniatura local de ${code}`} onClick={() => regenerate(episode.id)}>
                          Regerar miniatura local
                        </Button>
                        <Button
                          size="sm"
                          disabled={disabled || !matched}
                          aria-label={`Remover imagem do provedor de ${code}`}
                          onClick={() => removeImage('still', `a imagem de ${code}`, episode.id)}
                        >
                          Remover imagem do provedor
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Editar ${code}`} onClick={() => setEditingEpisode(episode)}>
                          Editar
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
      </Section>

      <Section id="engine-edit" title="Editar e travar campos">
        <p className="text-sm text-muted">
          Campos editados manualmente ficam protegidos das atualizações automáticas. Não há um botão separado de travar: salvar a
          edição já protege o campo.
          {isSeries &&
            ' Nos episódios, as atualizações automáticas só preenchem o que está vazio, mas escolher outra obra manualmente pode substituir sinopse, data e duração.'}
        </p>
        <div>
          <Button onClick={() => setEditing(true)}>Editar informações</Button>
        </div>
      </Section>

      <Section id="engine-history" title="Histórico">
        {history.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma alteração registrada.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {history.map((entry) => {
              const label = ACTION_LABEL[entry.action] ?? entry.action;
              const when = formatDate(entry.createdAt);
              return (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words">
                    <span className="block font-medium">{label}</span>
                    <span className="block text-xs text-muted">
                      {[entry.provider ? providerName(entry.provider) : null, entry.reason, when].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    disabled={disabled}
                    aria-label={`Restaurar: ${label}, ${when}`}
                    onClick={() =>
                      setConfirm({
                        title: 'Restaurar este ponto?',
                        description:
                          'A obra volta a como estava antes desta ação. Campos que você editou continuam como estão, e os valores restaurados não são sobrescritos por atualizações.',
                        label: 'Restaurar',
                        run: () =>
                          change(`${base}/restore`, { method: 'POST', body: { historyId: entry.id } }, () => 'Histórico restaurado'),
                      })
                    }
                  >
                    Restaurar
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section id="engine-unlink" title="Desvincular">
        <p className="text-sm text-muted">
          Remove o vínculo e os dados vindos destes provedores, voltando aos valores anteriores. Edições manuais feitas depois ficam.
        </p>
        <div>
          <Button
            variant="danger"
            disabled={disabled || status === 'NONE' || status === 'UNLINKED'}
            onClick={() =>
              setConfirm({
                title: 'Desvincular a obra?',
                description:
                  'O vínculo e os dados vindos dos provedores são removidos e os anteriores voltam. A obra sai da identificação automática.',
                label: 'Desvincular',
                run: () => change(base, { method: 'DELETE' }, () => 'Obra desvinculada'),
              })
            }
          >
            Desvincular
          </Button>
        </div>
      </Section>

      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm.title}
          description={confirm.description}
          confirmLabel={confirm.label}
          onConfirm={() => {
            setConfirm(null);
            confirm.run();
          }}
        />
      )}
      {editing && <MediaEditDialog media={media} onClose={() => setEditing(false)} />}
      {editingEpisode && <EpisodeEditDialog episode={editingEpisode} onClose={() => setEditingEpisode(null)} />}
    </div>
  );
}
