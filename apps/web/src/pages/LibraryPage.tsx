import { FolderUp, Search, Upload } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { ScanButton } from '@/features/admin/ScanButton';
import { useCan } from '@/features/auth/session';
import { useUploads } from '@/features/uploads/context';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { MediaGrid, MediaGridSkeleton } from '@/features/media/MediaGrid';
import { aspectRatio, libraryIcon, libraryTypeLabel } from '@/features/libraries/meta';
import { useLibrary, useLibraryItems, type ItemSort } from '@/features/libraries/queries';
import { useDocumentTitle } from '@/lib/hooks';
import { SEARCH_MAX_LENGTH, useUrlInput } from '@/lib/useUrlInput';
import { getErrorMessage } from '@/lib/utils';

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
  const q = (params.get('q') ?? '').slice(0, SEARCH_MAX_LENGTH);
  const sort = (SORTS.some((option) => option.value === params.get('sort')) ? params.get('sort') : 'recent') as ItemSort;
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);

  const [search, setSearch] = useUrlInput(q, (value) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('q', value);
        else next.delete('q');
        next.delete('page');
        return next;
      },
      { replace: true },
    ),
  );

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
  const uploads = useUploads();
  const library = useLibrary(id);
  const items = useLibraryItems(id, { page, q, sort });
  useDocumentTitle(library.data?.name ?? 'Biblioteca');

  if (!library.data && library.isError) {
    return <ErrorState title="Não foi possível abrir a biblioteca" error={library.error} onRetry={() => void library.refetch()} />;
  }
  if (!library.data) return <Skeleton className="h-40" />;

  const data = library.data;
  const Icon = libraryIcon(data);
  const wide = data.layout === 'BACKDROP';
  const aspect = aspectRatio(data.coverAspect, data.layout);


  const canUpload = can('media.upload');
  const canScan = can('library.manage') && data.folders.length > 0;

  return (
    <div data-upload-library-id={data.id}>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <Icon aria-hidden className="size-4" />
            {libraryTypeLabel(data.type)}
          </span>
        }
        title={data.name}
        description={data.description}
        actions={
          canUpload || canScan ? (
            <>
              {canUpload && (
                <>
                  <Button variant="primary" onClick={() => uploads.openFiles(data.id)} icon={<Upload aria-hidden className="size-4" />}>
                    Enviar arquivos
                  </Button>
                  <Button onClick={() => uploads.openFolder(data.id)} icon={<FolderUp aria-hidden className="size-4" />}>
                    Enviar pasta
                  </Button>
                </>
              )}
              {canScan && <ScanButton library={data} />}
            </>
          ) : undefined
        }
      />

      <div role="search" className="ui-filters mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1 sm:max-w-md">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            className="field pl-9!"
            value={search}
            maxLength={SEARCH_MAX_LENGTH}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar nesta biblioteca"
            aria-label="Buscar nesta biblioteca"
          />
        </div>
        <Select aria-label="Ordenar por" className="sm:w-64" value={sort} onChange={(value) => update('sort', value)} options={SORTS} />
      </div>

      {items.isError && items.data && (
        <Notice tone="warning">Exibindo os últimos dados recebidos. {getErrorMessage(items.error)}</Notice>
      )}
      {items.isPending ? (
        <MediaGridSkeleton wide={wide} aspect={aspect} />
      ) : !items.data ? (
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
          <MediaGrid items={items.data.items} stale={items.isPlaceholderData} wide={wide} aspect={aspect} />
          <Pagination page={page} totalPages={items.data.totalPages} onChange={(next) => update('page', String(next))} />
        </>
      )}
    </div>
  );
}
