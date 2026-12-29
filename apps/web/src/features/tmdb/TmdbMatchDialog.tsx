import { Search } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { cn, getErrorMessage } from '@/lib/utils';
import type { TmdbMediaKind, TmdbSearchResult } from '@/lib/types';

export interface TmdbMatchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: TmdbMediaKind;
  initialTitle: string;
  initialYear: number | null;
  search: (input: { query: string; year: number | null }) => Promise<TmdbSearchResult[]>;
  apply: (candidate: TmdbSearchResult) => Promise<unknown>;
}

function summary(count: number, kind: TmdbMediaKind) {
  if (!count) return kind === 'tv' ? 'Nenhuma série encontrada. Tente outro título ou retire o ano.' : 'Nenhum filme encontrado. Tente outro título ou retire o ano.';
  return count === 1 ? '1 resultado' : `${count} resultados`;
}

export function TmdbMatchDialog({ open, onOpenChange, kind, initialTitle, initialYear, search, apply }: TmdbMatchDialogProps) {
  const [title, setTitle] = useState(initialTitle);
  const [year, setYear] = useState(initialYear ? String(initialYear) : '');
  const [results, setResults] = useState<TmdbSearchResult[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState<'search' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const group = useId();
  const choice = results?.find((result) => result.tmdbId === selected);

  async function run(action: 'search' | 'apply', task: () => Promise<void>) {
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

  function submit(event: FormEvent) {
    event.preventDefault();
    const query = title.trim();
    if (!query || pending) return;
    void run('search', async () => {
      setSelected(null);
      setResults(await search({ query, year: /^\d{4}$/.test(year) ? Number(year) : null }));
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => pending !== 'apply' && onOpenChange(next)}
      title={kind === 'tv' ? 'Corrigir série no TMDB' : 'Corrigir filme no TMDB'}
      description="O título e o ano abaixo são enviados ao TMDB quando você busca."
      wide
      footer={
        <>
          <Button disabled={pending === 'apply'} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            loading={pending === 'apply'}
            disabled={!choice || pending !== null}
            onClick={() =>
              choice &&
              void run('apply', async () => {
                await apply(choice);
                onOpenChange(false);
              })
            }
          >
            Usar este resultado
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Field label="Título" className="min-w-48 flex-1">
          {(control) => <Input {...control} value={title} onChange={(event) => setTitle(event.target.value)} />}
        </Field>
        <Field label="Ano" className="w-24">
          {(control) => (
            <Input {...control} inputMode="numeric" maxLength={4} value={year} onChange={(event) => setYear(event.target.value)} />
          )}
        </Field>
        <Button type="submit" loading={pending === 'search'} disabled={!title.trim() || pending !== null} icon={<Search aria-hidden className="size-4" />}>
          Buscar
        </Button>
      </form>

      {error && (
        <div className="mt-4">
          <Notice tone="danger">{error}</Notice>
        </div>
      )}
      {results && (
        <>
          <p role="status" className="mt-4 text-sm text-muted">
            {summary(results.length, kind)}
          </p>
          <fieldset className="mt-2 flex min-w-0 flex-col gap-2">
            <legend className="sr-only">Resultados</legend>
            {results.map((result) => (
              <label
                key={result.tmdbId}
                className={cn(
                  'panel flex cursor-pointer gap-3 p-3 hover:border-line-strong has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                  selected === result.tmdbId && 'border-accent! ring-1 ring-accent',
                )}
              >
                <input
                  type="radio"
                  name={group}
                  className="mt-1 shrink-0"
                  checked={selected === result.tmdbId}
                  onChange={() => setSelected(result.tmdbId)}
                />
                {result.posterUrl && <img src={result.posterUrl} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded-sm object-cover" />}
                <span className="min-w-0">
                  <span className="block text-sm font-semibold break-words">
                    {result.title}
                    {result.year ? ` (${result.year})` : ''}
                  </span>
                  {result.originalTitle && result.originalTitle !== result.title && (
                    <span className="block text-xs text-muted">{result.originalTitle}</span>
                  )}
                  {result.overview && <span className="mt-1 line-clamp-3 block text-xs text-muted">{result.overview}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}
    </Dialog>
  );
}
