import { Bookmark, Heart, X } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/headers';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tooltip } from '@/components/ui/tooltip';
import { MediaGrid, MediaGridSkeleton } from '@/features/media/MediaGrid';
import { useFlagged, useSetFlag, type Flag, type FlaggedList } from '@/features/media/queries';
import { useDocumentTitle } from '@/lib/hooks';

const CONFIG = {
  favorites: {
    title: 'Favoritos',
    flag: 'favorite' as Flag,
    remove: 'Remover dos favoritos',
    icon: <Heart className="size-9" />,
    empty: 'Marque o coração na página de um filme ou série para encontrá-lo aqui.',
  },
  watchlist: {
    title: 'Minha lista',
    flag: 'watchlist' as Flag,
    remove: 'Remover da lista',
    icon: <Bookmark className="size-9" />,
    empty: 'Adicione o que pretende assistir a partir da página de um filme ou série.',
  },
};

function FlaggedPage({ list }: { list: FlaggedList }) {
  const config = CONFIG[list];
  useDocumentTitle(config.title);
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const query = useFlagged(list, page);
  const setFlag = useSetFlag();
  const goTo = (value: number) => setParams(value > 1 ? { page: String(value) } : {});

  // Remover o último item de uma página volta para a anterior.
  const overflow = query.data && query.data.items.length === 0 && page > 1;
  useEffect(() => {
    if (overflow) setParams(query.data!.totalPages > 1 ? { page: String(query.data!.totalPages) } : {}, { replace: true });
  }, [overflow, query.data, setParams]);

  return (
    <>
      <PageHeader title={config.title} description={query.data ? `${query.data.total} ${query.data.total === 1 ? 'item' : 'itens'}` : undefined} />
      {query.isPending ? (
        <MediaGridSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          icon={config.icon}
          title="Nada por aqui ainda"
          description={config.empty}
          action={
            <Link to="/explore" className={buttonClass('primary')}>
              Explorar o acervo
            </Link>
          }
        />
      ) : (
        <>
          <MediaGrid
            items={query.data.items}
            footer={(item) => (
              <Tooltip content={config.remove}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 w-full"
                  disabled={setFlag.isPending && setFlag.variables?.id === item.id}
                  aria-label={`${config.remove}: ${item.title}`}
                  onClick={() => setFlag.mutate({ id: item.id, flag: config.flag, on: false })}
                  icon={<X aria-hidden className="size-4" />}
                >
                  Remover
                </Button>
              </Tooltip>
            )}
          />
          <Pagination page={page} totalPages={query.data.totalPages} onChange={goTo} />
        </>
      )}
    </>
  );
}

export const FavoritesPage = () => <FlaggedPage key="favorites" list="favorites" />;
export const WatchlistPage = () => <FlaggedPage key="watchlist" list="watchlist" />;
