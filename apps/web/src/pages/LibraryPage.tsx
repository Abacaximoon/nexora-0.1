import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { Select } from '@/components/ui/select';
import { ScanButton } from '@/features/admin/ScanButton';
import { useCan } from '@/features/auth/session';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { MediaCard } from '@/features/libraries/MediaCard';
import { detailLink } from '@/features/media/logic';
import { aspectRatio, libraryIcon, libraryTypeLabel } from '@/features/libraries/meta';
import { useLibrary, useLibraryItems, type ItemSort } from '@/features/libraries/queries';
import { useDebounce, useDocumentTitle } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const SORTS = [
  { value: 'recent', label: 'Adicionados recentemente' },
  { value: 'title', label: 'Título' },
  { value: '-year', label: 'Ano (mais novos)' },
];

export function LibraryPage() {
  const { id = '' } = useParams();
  // A key zera busca e estado ao trocar de biblioteca.
  return <LibraryView key={id} id={id} />;
}

function LibraryView({ id }: { id: string }) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const sort = (SORTS.some((option) => option.value === params.get('sort')) ? params.get('sort') : 'recent') as ItemSort;
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);

  const [search, setSearch] = useState(q);
  const debounced = useDebounce(search.trim());
  useEffect(() => {
    if (debounced === q || debounced !== search.trim()) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (debounced) next.set('q', debounced);
        else next.delete('q');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  }, [debounced, q, search, setParams]);

  const update = (key: 'sort' | 'page', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, value);
        if (key === 'sort') next.delete('page');
        return next;
      },
      { preventScrollReset: key === 'sort' },
    );

  const can = useCan();
  const library = useLibrary(id);
  const items = useLibraryItems(id, { page, q, sort });
  useDocumentTitle(library.data?.name ?? 'Biblioteca');

  if (library.isError) {
    return <ErrorState title="Não foi possível abrir a biblioteca" error={library.error} onRetry={() => void library.refetch()} />;
  }
  if (library.isPending) return <Skeleton className="h-40" />;

  const data = library.data;
  const Icon = libraryIcon(data);
  const wide = data.layout === 'BACKDROP';
  const aspect = aspectRatio(data.coverAspect, data.layout);
  const gridClass = cn(
    'grid gap-x-4 gap-y-6',
    wide
      ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))]'
      : 'grid-cols-[repeat(auto-fill,minmax(min(9rem,42%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]',
  );

  return (
    <>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <Icon aria-hidden className="size-4" />
            {libraryTypeLabel(data.type)}
          </span>
        }
        title={data.name}
        description={data.description}
        actions={can('library.manage') ? <ScanButton library={data} /> : undefined}
      />

      <div role="search" className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-md">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="field pl-9!"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar nesta biblioteca"
            aria-label="Buscar nesta biblioteca"
          />
        </div>
        <Select aria-label="Ordenar por" className="sm:w-64" value={sort} onChange={(value) => update('sort', value)} options={SORTS} />
      </div>

      {items.isPending ? (
        <div role="status" className={gridClass}>
          <span className="sr-only">Carregando itens</span>
          {Array.from({ length: 10 }, (_, index) => (
            <div key={index} className="skeleton" style={{ aspectRatio: aspect }} />
          ))}
        </div>
      ) : items.isError ? (
        <ErrorState error={items.error} onRetry={() => void items.refetch()} />
      ) : items.data.items.length === 0 ? (
        <EmptyState
          title={q ? 'Nada encontrado' : page > 1 ? 'Página vazia' : 'Biblioteca vazia'}
          description={
            q
              ? `Nenhum item corresponde a “${q}”.`
              : page > 1
                ? 'Não há itens nesta página.'
                : 'Ainda não há mídias indexadas nesta biblioteca.'
          }
          action={
            q ? (
              <Button onClick={() => setSearch('')}>Limpar busca</Button>
            ) : page > 1 ? (
              <Button onClick={() => update('page', '1')}>Voltar à primeira página</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted" role="status">
            {items.data.total.toLocaleString('pt-BR')} {items.data.total === 1 ? 'item' : 'itens'}
          </p>
          <ul className={cn(gridClass, items.isPlaceholderData && 'opacity-60')} aria-busy={items.isPlaceholderData}>
            {items.data.items.map((item) => (
              <li key={item.id} className="min-w-0">
                <MediaCard item={item} aspect={aspect} wide={wide} to={item.type === 'EPISODE' ? undefined : detailLink(item)} />
              </li>
            ))}
          </ul>
          {items.data.totalPages > 1 && (
            <nav aria-label="Paginação" className="mt-8 flex items-center justify-center gap-4">
              <Button disabled={page <= 1} onClick={() => update('page', String(page - 1))} icon={<ChevronLeft aria-hidden className="size-4" />}>
                Anterior
              </Button>
              <span className="text-sm text-muted">
                {page} de {items.data.totalPages}
              </span>
              <Button disabled={page >= items.data.totalPages} onClick={() => update('page', String(page + 1))}>
                Próxima
                <ChevronRight aria-hidden className="size-4" />
              </Button>
            </nav>
          )}
        </>
      )}
    </>
  );
}
