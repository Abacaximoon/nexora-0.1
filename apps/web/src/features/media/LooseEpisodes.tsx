import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Checkbox, Input } from '@/components/ui/form';
import { SectionTitle } from '@/components/ui/headers';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { invalidateCatalog, mediaKey } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import type { LooseEpisode } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

type Edit = { selected: boolean; season: string; episode: string };

const number = (value: string, minimum: number) => (/^\d{1,5}$/.test(value) && Number(value) >= minimum ? Number(value) : null);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const code = (season: number | string, episode: number | string) => `T${season} E${episode}`;

/**
 * Episódios importados como obras soltas; só entram na série por ação explícita. `known` são os
 * "temporada:episódio" que a série já tem.
 */
export function LooseEpisodes({ mediaId, known }: { mediaId: string; known: ReadonlySet<string> }) {
  const client = useQueryClient();
  const toast = useToast();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();
  const url = `/api/media/${encodeURIComponent(mediaId)}/loose-episodes`;
  const loose = useQuery({
    queryKey: [...mediaKey(mediaId), 'loose-episodes'],
    queryFn: ({ signal }) => apiFetch<{ candidates: LooseEpisode[] }>(url, { signal }),
    retry: false,
  });

  if (loose.isError) {
    return (
      <div className="mt-6">
        <Notice tone="warning">Não foi possível procurar episódios soltos. {getErrorMessage(loose.error)}</Notice>
      </div>
    );
  }
  const candidates = loose.data?.candidates ?? [];
  if (!candidates.length) return null;

  const edit = (entry: LooseEpisode): Edit =>
    edits[entry.itemId] ?? { selected: false, season: String(entry.season), episode: String(entry.episode) };
  const change = (entry: LooseEpisode, next: Partial<Edit>) =>
    setEdits((current) => ({ ...current, [entry.itemId]: { ...edit(entry), ...next } }));
  const chosen = candidates.filter((entry) => edit(entry).selected);
  const items = chosen.map((entry) => ({
    itemId: entry.itemId,
    season: number(edit(entry).season, 0),
    episode: number(edit(entry).episode, 1),
  }));
  const valid = items.length > 0 && items.every((item) => item.season !== null && item.episode !== null);

  /** Para onde o arquivo vai com a numeração digitada, e o que merece atenção antes de juntar. */
  function review(entry: LooseEpisode) {
    const { selected, season, episode } = edit(entry);
    const target = { season: number(season, 0), episode: number(episode, 1) };
    if (target.season === null || target.episode === null) {
      return { label: null, version: false, warnings: ['Informe números válidos de temporada e episódio.'] };
    }
    const label = code(target.season, target.episode);
    const changed = target.season !== entry.season || target.episode !== entry.episode;
    const exists = known.has(`${target.season}:${target.episode}`) || (!changed && entry.exists);
    const shared =
      selected && items.filter((item) => item.season === target.season && item.episode === target.episode).length > 1;
    const warnings = [
      changed && `Numeração alterada: de ${code(entry.season, entry.episode)} para ${label}. Confira no vídeo se é essa mesma.`,
      !changed && entry.absolute && 'Numeração sem temporada no nome: confira antes de marcar.',
      exists && `${label} já existe: entra como outra versão desse episódio.`,
      shared && `Outro arquivo marcado também é ${label}: viram versões do mesmo episódio.`,
    ].filter((warning): warning is string => Boolean(warning));
    return { label, version: exists || shared, warnings };
  }

  async function group() {
    setConfirming(false);
    setPending(true);
    setError(null);
    try {
      const { grouped } = await apiFetch<{ grouped: number }>(url, { method: 'POST', body: { items } });
      toast.success(plural(grouped, 'episódio juntado à série', 'episódios juntados à série'));
      setEdits({});
      await invalidateCatalog(client);
    } catch (cause) {
      setError(getErrorMessage(cause));
      await loose.refetch();
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="Episódios soltos" className="mt-10 max-w-3xl">
      <SectionTitle>{plural(candidates.length, 'episódio solto encontrado', 'episódios soltos encontrados')}</SectionTitle>
      <p className="mb-3 text-sm text-muted">
        São arquivos desta biblioteca que parecem ser desta série, pelo nome. Confira a temporada e o episódio e marque só os que quer juntar.
      </p>
      {error && (
        <div className="mb-3">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
      <ul className="panel divide-y divide-line">
        {candidates.map((entry) => (
          <li key={entry.itemId} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0 flex-1 basis-56 break-all">
              <Checkbox label={entry.fileName} checked={edit(entry).selected} onChange={(selected) => change(entry, { selected })} />
              <div aria-live="polite" className="text-xs break-normal">
                {review(entry).warnings.map((warning) => (
                  <p key={warning} className="mt-1 text-fg">
                    {warning}
                  </p>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              {(['season', 'episode'] as const).map((field) => (
                <label key={field} className="flex flex-col gap-1 text-xs">
                  {field === 'season' ? 'Temporada' : 'Episódio'}
                  <Input
                    className="w-20"
                    inputMode="numeric"
                    aria-label={`${field === 'season' ? 'Temporada' : 'Episódio'} de ${entry.fileName}`}
                    value={edit(entry)[field]}
                    onChange={(event) => change(entry, { [field]: event.target.value })}
                  />
                </label>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <Button
        className="mt-3"
        loading={pending}
        disabled={!valid || pending}
        aria-describedby={chosen.length ? undefined : hintId}
        onClick={() => setConfirming(true)}
      >
        Juntar à série
      </Button>
      {!chosen.length && (
        <p id={hintId} className="mt-2 text-xs text-muted">
          Marque os arquivos que quer juntar.
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Juntar ${plural(chosen.length, 'episódio', 'episódios')} à série?`}
        description={
          <>
            {chosen.map((entry) => {
              const { label, version } = review(entry);
              return (
                <span key={entry.itemId} className="block break-all">
                  {entry.fileName} → {label}
                  {version ? ' (outra versão)' : ''}
                </span>
              );
            })}
            <span className="mt-2 block font-semibold">
              Não há como desfazer automaticamente: depois de juntar, o app não separa os arquivos de volta.
            </span>
            <span className="mt-1 block">Os arquivos não são movidos. O progresso e os favoritos são mantidos.</span>
          </>
        }
        confirmLabel="Juntar"
        onConfirm={() => void group()}
      />
    </section>
  );
}
