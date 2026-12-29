import { Skeleton } from '@/components/ui/display';
import { SectionTitle } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useCan, useCurrentUser } from '@/features/auth/session';
import { LibraryGrid } from '@/features/libraries/LibraryGrid';
import { homeLibraries } from '@/features/libraries/logic';
import { useLibraries } from '@/features/libraries/queries';
import { MediaRow } from '@/features/media/MediaRow';
import { useHome } from '@/features/media/queries';
import { StaleNotice } from '@/features/media/StaleNotice';
import { useDocumentTitle } from '@/lib/hooks';
import type { Library } from '@/lib/types';
import { FirstRun } from './FirstRun';
import { Hero } from './Hero';
import { pickFeatured } from './logic';

function MinimalSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-8">
      <span className="sr-only">Carregando início</span>
      <Skeleton className="h-[27rem] sm:h-[30rem] lg:h-[34rem]" />
      {[0, 1].map((row) => (
        <div key={row}>
          <Skeleton className="mb-3 h-6 w-48" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-2/3 w-36 shrink-0 sm:w-44" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function LibraryShortcuts({ libraries }: { libraries: Library[] }) {
  const hideEmpty = useCurrentUser().preferences?.hideEmptySystemLibrary ?? false;
  const visible = (library: Library) => homeLibraries([library], hideEmpty).length > 0;
  if (!libraries.some(visible)) return null;
  return (
    <section>
      <SectionTitle>Suas bibliotecas</SectionTitle>
      <LibraryGrid libraries={libraries} visible={visible} />
    </section>
  );
}

export default function MinimalHome() {
  useDocumentTitle('Início');
  const user = useCurrentUser();
  const can = useCan();
  const canView = can('library.view');
  const home = useHome(canView);
  const libraries = useLibraries();

  if (!canView) {
    return (
      <>
        <h1 className="sr-only">Início</h1>
        <EmptyState title="Sem acesso a bibliotecas" description="Seu papel não permite ver bibliotecas. Fale com o administrador." />
      </>
    );
  }

  const sections = home.data?.sections.filter((section) => section.items.length > 0) ?? [];
  const empty = Boolean(home.data) && sections.length === 0;

  let content;
  if (home.isPending || (empty && libraries.isPending)) {
    content = <MinimalSkeleton />;
  } else if (!home.data) {
    content = <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  } else {
    content = (
      <div className="flex flex-col gap-8">
        {empty ? (
          libraries.isError ? (
            <ErrorState error={libraries.error} onRetry={() => void libraries.refetch()} />
          ) : (
            <FirstRun libraries={libraries.data ?? []}>
              <LibraryShortcuts libraries={libraries.data ?? []} />
            </FirstRun>
          )
        ) : (
          <>
            <Hero items={pickFeatured(sections)} />
            {sections.map((section) => (
              <MediaRow key={section.id} section={section} />
            ))}
            <LibraryShortcuts libraries={libraries.data ?? []} />
          </>
        )}
      </div>
    );
  }

  return (
    <>
      <h1 className="mb-4 text-xl font-bold break-words sm:text-2xl">Olá, {user.name.split(' ')[0]}</h1>
      {home.isError && home.data && <StaleNotice onRetry={() => void home.refetch()} />}
      {content}
    </>
  );
}
