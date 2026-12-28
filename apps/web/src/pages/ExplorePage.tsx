import { Search, SearchX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useLibraries } from '@/features/libraries/queries';
import { MediaGrid, MediaGridSkeleton } from '@/features/media/MediaGrid';
import { useSearch } from '@/features/media/queries';
import { useDebounce, useDocumentTitle } from '@/lib/hooks';
import type { MediaType, SearchParams } from '@/lib/types';

const ALL = 'all';

const TYPE_LABELS: Record<MediaType, string> = {
  MOVIE: 'Filmes',
  SERIES: 'Séries',
  DOCUMENTARY: 'Documentários',
  SHOW: 'Programas',
  COURSE: 'Cursos',
  PERSONAL: 'Vídeos pessoais',
  OTHER: 'Outros',
};

const SORTS: { value: NonNullable<SearchParams['sort']>; label: string }[] = [
  { value: 'recent', label: 'Adicionados recentemente' },
  { value: 'title', label: 'Título (A–Z)' },
  { value: '-title', label: 'Título (Z–A)' },
  { value: '-year', label: 'Ano (mais novos)' },
  { value: 'year', label: 'Ano (mais antigos)' },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validYear = (value: string) => /^\d{4}$/.test(value) && Number(value) >= 1870 && Number(value) <= 2200;

/** Campo de texto ligado à URL: digita localmente e publica após uma pausa. */
function DebouncedInput({
  label,
  value,
  onCommit,
  error,
  ...props
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  error?: (draft: string) => string | null;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  inputMode?: 'numeric';
}) {
  const [draft, setDraft] = useState(value);
  const [previous, setPrevious] = useState(value);
  // Voltar/avançar no navegador atualiza o campo.
  if (value !== previous) {
    setPrevious(value);
    if (draft.trim() !== value) setDraft(value);
  }
  const debounced = useDebounce(draft, 300);
  const message = error?.(draft) ?? null;

  useEffect(() => {
    if (debounced === draft && debounced.trim() !== value && !error?.(debounced)) onCommit(debounced.trim());
    // Só a pausa na digitação publica o valor.
  }, [debounced]);

  return (
    <Field label={label} error={message}>
      {(control) => <Input {...control} {...props} value={draft} onChange={(event) => setDraft(event.target.value)} />}
    </Field>
  );
}

export function ExplorePage() {
  useDocumentTitle('Explorar');
  const [params, setParams] = useSearchParams();
  const libraries = useLibraries();
  const [resetKey, setResetKey] = useState(0);

  const q = (params.get('q') ?? '').slice(0, 200);
  const genre = (params.get('genre') ?? '').slice(0, 60);
  const year = params.get('year') ?? '';
  const libraryId = params.get('libraryId') ?? '';
  const type = params.get('type') ?? '';
  const watched = params.get('watched');
  const sortParam = params.get('sort');
  const sort = SORTS.find((option) => option.value === sortParam)?.value ?? 'recent';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);

  const results = useSearch({
    q: q || undefined,
    genre: genre || undefined,
    year: validYear(year) ? Number(year) : undefined,
    libraryId: UUID.test(libraryId) ? libraryId : undefined,
    type: type in TYPE_LABELS ? (type as MediaType) : undefined,
    watched: watched === 'true' || watched === 'false' ? watched : undefined,
    sort,
    page,
    limit: 40,
  });

  const set = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value && value !== ALL) next.set(key, value);
        else next.delete(key);
        if (key !== 'page') next.delete('page');
        return next;
      },
      { replace: key === 'q' || key === 'genre' || key === 'year', preventScrollReset: key !== 'page' },
    );

  const clear = () => {
    setResetKey((value) => value + 1);
    setParams({});
  };
  const filtered = ['q', 'genre', 'year', 'libraryId', 'type', 'watched', 'sort'].some((key) => params.has(key));

  return (
    <>
      <PageHeader title="Explorar" description="Busque em todo o acervo disponível para você." />

      <form role="search" onSubmit={(event) => event.preventDefault()} className="mb-6 flex flex-col gap-3">
        <div key={resetKey} className="grid gap-3 sm:grid-cols-[2fr_1fr_8rem]">
          <DebouncedInput label="Buscar" type="search" placeholder="Título, gênero ou pessoa" maxLength={200} value={q} onCommit={(value) => set('q', value)} />
          <DebouncedInput label="Gênero" placeholder="Ex.: drama" maxLength={60} value={genre} onCommit={(value) => set('genre', value)} />
          <DebouncedInput
            label="Ano"
            inputMode="numeric"
            maxLength={4}
            value={year}
            onCommit={(value) => (value === '' || validYear(value)) && set('year', value)}
            error={(draft) => (draft.length >= 4 && !validYear(draft.trim()) ? 'Ano entre 1870 e 2200.' : null)}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Select
            aria-label="Biblioteca"
            value={libraryId || ALL}
            onChange={(value) => set('libraryId', value)}
            options={[{ value: ALL, label: 'Todas as bibliotecas' }, ...(libraries.data ?? []).map((library) => ({ value: library.id, label: library.name }))]}
          />
          <Select
            aria-label="Tipo"
            value={type in TYPE_LABELS ? type : ALL}
            onChange={(value) => set('type', value)}
            options={[{ value: ALL, label: 'Todos os tipos' }, ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))]}
          />
          <Select
            aria-label="Assistido"
            value={watched === 'true' || watched === 'false' ? watched : ALL}
            onChange={(value) => set('watched', value)}
            options={[
              { value: ALL, label: 'Vistos e não vistos' },
              { value: 'true', label: 'Assistidos' },
              { value: 'false', label: 'Não assistidos' },
            ]}
          />
          <Select aria-label="Ordenar por" value={sort} onChange={(value) => set('sort', value)} options={SORTS} />
        </div>
        {filtered && (
          <Button variant="ghost" className="self-start" onClick={clear} icon={<SearchX aria-hidden className="size-4" />}>
            Limpar filtros
          </Button>
        )}
      </form>

      {results.isPending ? (
        <MediaGridSkeleton />
      ) : results.isError ? (
        <ErrorState error={results.error} onRetry={() => void results.refetch()} />
      ) : results.data.items.length === 0 ? (
        <EmptyState
          icon={<Search className="size-8" />}
          title={page > 1 && results.data.total > 0 ? 'Página vazia' : 'Nada encontrado'}
          description={filtered ? 'Tente outros termos ou remova filtros.' : 'Ainda não há mídias no acervo.'}
          action={
            page > 1 ? <Button onClick={() => set('page', '')}>Voltar à primeira página</Button> : filtered ? <Button onClick={clear}>Limpar filtros</Button> : undefined
          }
        />
      ) : (
        <>
          <p role="status" className="mb-3 text-sm text-muted">
            {results.data.total.toLocaleString('pt-BR')} {results.data.total === 1 ? 'resultado' : 'resultados'}
          </p>
          <MediaGrid items={results.data.items} stale={results.isPlaceholderData} />
          <Pagination page={page} totalPages={results.data.totalPages} onChange={(value) => set('page', String(value))} />
        </>
      )}
    </>
  );
}
