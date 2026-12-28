import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, apiFetch } from '@/lib/api';
import type { Episode, MediaDetail } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { changedFields, parseGenres } from './logic';
import { invalidateCatalog } from './queries';

/** Campo numérico opcional: '' vira null; fora do intervalo é erro. */
function parseNumber(value: string, min: number, max: number): { value: number | null; error: string | null } {
  if (!value.trim()) return { value: null, error: null };
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max
    ? { value: number, error: null }
    : { value: null, error: `Use um número inteiro de ${min} a ${max}.` };
}

const text = (value: string) => value.trim() || null;

function useSave(path: string, onClose: () => void, success: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: object) => apiFetch<unknown>(path, { method: 'PATCH', body }),
    onSuccess: async () => {
      await invalidateCatalog(client);
      toast.success(success);
      onClose();
    },
  });
}

function EditShell({
  title,
  pending,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <Dialog
      open
      wide
      title={title}
      onOpenChange={(open) => !open && !pending && onClose()}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" form="metadata-form" variant="primary" loading={pending}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="metadata-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error && <Notice tone="danger">{error}</Notice>}
        {children}
      </form>
    </Dialog>
  );
}

export function MediaEditDialog({ media, onClose }: { media: MediaDetail; onClose: () => void }) {
  const [initial] = useState(() => ({
    title: media.title,
    originalTitle: media.originalTitle ?? '',
    year: media.year?.toString() ?? '',
    contentRating: media.contentRating ?? '',
    runtimeMinutes: media.runtimeMinutes?.toString() ?? '',
    overview: media.overview ?? '',
    genres: media.genres.join(', '),
  }));
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<typeof initial>) => setForm((current) => ({ ...current, ...patch }));
  const save = useSave(`/api/media/${media.id}`, onClose, 'Metadados atualizados');

  const year = parseNumber(form.year, 1870, 2200);
  const runtime = parseNumber(form.runtimeMinutes, 0, 100_000);
  const genres = parseGenres(form.genres);
  const titleError = form.title.trim() ? null : 'Informe o título.';
  const genresError = genres.length > 30 || genres.some((genre) => genre.length > 60) ? 'Até 30 gêneros de 60 caracteres.' : null;

  const toBody = (values: typeof initial) => ({
    title: values.title.trim(),
    originalTitle: text(values.originalTitle),
    year: parseNumber(values.year, 1870, 2200).value,
    contentRating: text(values.contentRating),
    runtimeMinutes: parseNumber(values.runtimeMinutes, 0, 100_000).value,
    overview: text(values.overview),
    genres: parseGenres(values.genres),
  });

  return (
    <EditShell
      title="Editar metadados"
      pending={save.isPending}
      error={save.isError ? getErrorMessage(save.error) : null}
      onClose={onClose}
      onSubmit={() => {
        if (titleError || year.error || runtime.error || genresError) return;
        const body = changedFields(toBody(initial), toBody(form));
        if (Object.keys(body).length) save.mutate(body);
        else onClose();
      }}
    >
      <Field label="Título" error={titleError}>
        {(control) => <Input {...control} maxLength={200} value={form.title} onChange={(event) => set({ title: event.target.value })} />}
      </Field>
      <Field label="Título original">
        {(control) => <Input {...control} maxLength={200} value={form.originalTitle} onChange={(event) => set({ originalTitle: event.target.value })} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ano" error={year.error}>
          {(control) => <Input {...control} inputMode="numeric" value={form.year} onChange={(event) => set({ year: event.target.value })} />}
        </Field>
        <Field label="Classificação">
          {(control) => <Input {...control} maxLength={20} value={form.contentRating} onChange={(event) => set({ contentRating: event.target.value })} />}
        </Field>
        <Field label="Duração (min)" error={runtime.error}>
          {(control) => <Input {...control} inputMode="numeric" value={form.runtimeMinutes} onChange={(event) => set({ runtimeMinutes: event.target.value })} />}
        </Field>
      </div>
      <Field label="Sinopse">
        {(control) => <Textarea {...control} rows={5} maxLength={10_000} value={form.overview} onChange={(event) => set({ overview: event.target.value })} />}
      </Field>
      <Field label="Gêneros" hint="Separados por vírgula." error={genresError}>
        {(control) => <Input {...control} value={form.genres} onChange={(event) => set({ genres: event.target.value })} />}
      </Field>
    </EditShell>
  );
}

export function EpisodeEditDialog({ episode, onClose }: { episode: Episode; onClose: () => void }) {
  const [initial] = useState(() => ({
    title: episode.title ?? '',
    overview: episode.overview ?? '',
    runtimeMinutes: episode.runtimeMinutes?.toString() ?? '',
    absoluteNumber: episode.absoluteNumber?.toString() ?? '',
    seasonNumber: String(episode.seasonNumber),
    episodeNumber: String(episode.number),
    airDate: episode.airDate ?? '',
  }));
  const [form, setForm] = useState(initial);
  const set = (patch: Partial<typeof initial>) => setForm((current) => ({ ...current, ...patch }));
  const save = useSave(`/api/episodes/${episode.id}`, onClose, 'Episódio atualizado');

  const runtime = parseNumber(form.runtimeMinutes, 0, 100_000);
  const absolute = parseNumber(form.absoluteNumber, 1, 100_000);
  const season = parseNumber(form.seasonNumber, 0, 999);
  const number = parseNumber(form.episodeNumber, 1, 100_000);
  const seasonError = season.error ?? (season.value === null ? 'Informe a temporada.' : null);
  const numberError = number.error ?? (number.value === null ? 'Informe o número.' : null);

  const toBody = (values: typeof initial) => ({
    title: text(values.title),
    overview: text(values.overview),
    runtimeMinutes: parseNumber(values.runtimeMinutes, 0, 100_000).value,
    absoluteNumber: parseNumber(values.absoluteNumber, 1, 100_000).value,
    seasonNumber: Number(values.seasonNumber),
    episodeNumber: Number(values.episodeNumber),
    airDate: values.airDate || null,
  });

  const conflict = save.error instanceof ApiError && save.error.status === 409;

  return (
    <EditShell
      title="Editar episódio"
      pending={save.isPending}
      error={
        save.isError
          ? conflict
            ? 'Já existe um episódio com essa temporada e esse número. Escolha outra combinação.'
            : getErrorMessage(save.error)
          : null
      }
      onClose={onClose}
      onSubmit={() => {
        if (runtime.error || absolute.error || seasonError || numberError) return;
        const body = changedFields(toBody(initial), toBody(form));
        if (Object.keys(body).length) save.mutate(body);
        else onClose();
      }}
    >
      <Field label="Título">
        {(control) => <Input {...control} maxLength={200} value={form.title} onChange={(event) => set({ title: event.target.value })} />}
      </Field>
      <Field label="Sinopse">
        {(control) => <Textarea {...control} rows={4} maxLength={10_000} value={form.overview} onChange={(event) => set({ overview: event.target.value })} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Temporada" hint="0 = especiais" error={seasonError}>
          {(control) => <Input {...control} inputMode="numeric" value={form.seasonNumber} onChange={(event) => set({ seasonNumber: event.target.value })} />}
        </Field>
        <Field label="Episódio" error={numberError}>
          {(control) => <Input {...control} inputMode="numeric" value={form.episodeNumber} onChange={(event) => set({ episodeNumber: event.target.value })} />}
        </Field>
        <Field label="Número absoluto" error={absolute.error}>
          {(control) => <Input {...control} inputMode="numeric" value={form.absoluteNumber} onChange={(event) => set({ absoluteNumber: event.target.value })} />}
        </Field>
        <Field label="Duração (min)" error={runtime.error}>
          {(control) => <Input {...control} inputMode="numeric" value={form.runtimeMinutes} onChange={(event) => set({ runtimeMinutes: event.target.value })} />}
        </Field>
        <Field label="Data de exibição" className="sm:col-span-2">
          {(control) => <Input {...control} type="date" value={form.airDate} onChange={(event) => set({ airDate: event.target.value })} />}
        </Field>
      </div>
    </EditShell>
  );
}
