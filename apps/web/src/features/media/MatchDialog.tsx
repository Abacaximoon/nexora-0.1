import { Search } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { cn, getErrorMessage } from '@/lib/utils';

/** Como um resultado aparece na lista, qualquer que seja a fonte. */
export interface MatchView {
  id: number;
  title: string;
  originalTitle?: string | null;
  year: number | null;
  /** O que separa obras de mesmo nome: emissora, país, idioma. */
  details?: string;
  overview: string | null;
  posterUrl: string | null;
}

export interface MatchDialogProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  heading: string;
  description: string;
  emptyMessage: string;
  initialTitle: string;
  initialYear: number | null;
  search: (input: { query: string; year: number | null }) => Promise<T[]>;
  apply: (candidate: T) => Promise<unknown>;
  view: (candidate: T) => MatchView;
  /** Atribuição da fonte, ao pé da lista. */
  note?: ReactNode;
}

export function MatchDialog<T>(props: MatchDialogProps<T>) {
  const { open, onOpenChange, heading, description, emptyMessage, initialTitle, initialYear, search, apply, view, note } = props;
  const [title, setTitle] = useState(initialTitle);
  const [year, setYear] = useState(initialYear ? String(initialYear) : '');
  const [results, setResults] = useState<T[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [pending, setPending] = useState<'search' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const group = useId();
  const choice = results?.find((result) => view(result).id === selected);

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
      title={heading}
      description={description}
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
            {results.length === 0 ? emptyMessage : results.length === 1 ? '1 resultado' : `${results.length} resultados`}
          </p>
          <fieldset className="mt-2 flex min-w-0 flex-col gap-2">
            <legend className="sr-only">Resultados</legend>
            {results.map((candidate) => {
              const result = view(candidate);
              return (
                <label
                  key={result.id}
                  className={cn(
                    'panel flex cursor-pointer gap-3 p-3 hover:border-line-strong has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                    selected === result.id && 'border-accent! ring-1 ring-accent',
                  )}
                >
                  <input
                    type="radio"
                    name={group}
                    className="mt-1 shrink-0"
                    checked={selected === result.id}
                    onChange={() => setSelected(result.id)}
                  />
                  {/* Só imagens da própria API: o navegador não contata o serviço de origem. */}
                  {result.posterUrl?.startsWith('/api/') && (
                    <img src={result.posterUrl} alt="" loading="lazy" className="h-24 w-16 shrink-0 rounded-sm object-cover" />
                  )}
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold break-words">
                      {result.title}
                      {result.year ? ` (${result.year})` : ''}
                    </span>
                    {result.details && <span className="block text-xs break-words">{result.details}</span>}
                    {result.originalTitle && result.originalTitle !== result.title && (
                      <span className="block text-xs text-muted">{result.originalTitle}</span>
                    )}
                    {result.overview && <span className="mt-1 line-clamp-3 block text-xs text-muted">{result.overview}</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
        </>
      )}
      {note && <div className="mt-4">{note}</div>}
    </Dialog>
  );
}
