import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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

/** Episódios importados como obras soltas; só entram na série por ação explícita. */
export function LooseEpisodes({ mediaId }: { mediaId: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    edits[entry.itemId] ?? { selected: true, season: String(entry.season), episode: String(entry.episode) };
  const change = (entry: LooseEpisode, next: Partial<Edit>) =>
    setEdits((current) => ({ ...current, [entry.itemId]: { ...edit(entry), ...next } }));
  const chosen = candidates.filter((entry) => edit(entry).selected);
  const items = chosen.map((entry) => ({
    itemId: entry.itemId,
    season: number(edit(entry).season, 0),
    episode: number(edit(entry).episode, 1),
  }));
  const valid = items.length > 0 && items.every((item) => item.season !== null && item.episode !== null);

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
        São arquivos desta biblioteca que parecem ser desta série. Confira a temporada e o episódio antes de juntar.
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
              {(entry.exists || entry.absolute) && (
                <p className="text-xs break-normal text-muted">
                  {[entry.absolute && 'Numeração sem temporada: confira.', entry.exists && 'O episódio já existe: entra como outra versão.']
                    .filter(Boolean)
                    .join(' ')}
                </p>
              )}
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
      <Button className="mt-3" loading={pending} disabled={!valid || pending} onClick={() => setConfirming(true)}>
        Juntar à série
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Juntar ${plural(chosen.length, 'episódio', 'episódios')} à série?`}
        description="Os arquivos não são movidos. O progresso e os favoritos são mantidos."
        confirmLabel="Juntar"
        onConfirm={() => void group()}
      />
    </section>
  );
}
