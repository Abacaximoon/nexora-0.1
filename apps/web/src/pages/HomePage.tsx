import { LibraryBig, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/display';
import { PageHeader, SectionTitle } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useCan, useCurrentUser } from '@/features/auth/session';
import { LibraryGrid } from '@/features/libraries/LibraryGrid';
import { homeLibraries } from '@/features/libraries/logic';
import { useLibraries } from '@/features/libraries/queries';
import { MediaRow } from '@/features/media/MediaRow';
import { useHome } from '@/features/media/queries';
import { useDocumentTitle } from '@/lib/hooks';
import type { Library } from '@/lib/types';
import { StaleNotice } from '@/features/media/StaleNotice';

function greeting(hour: number) {
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function RowsSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-8">
      <span className="sr-only">Carregando início</span>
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

/** Cartões das bibliotecas (sempre no início) ou orientação para criá-las. */
function Libraries() {
  const can = useCan();
  const libraries = useLibraries();
  const hideEmpty = useCurrentUser().preferences?.hideEmptySystemLibrary ?? false;
  const canManage = can('library.manage');

  if (libraries.isPending) return <Skeleton className="h-44" />;
  if (libraries.isError) return <ErrorState error={libraries.error} onRetry={() => void libraries.refetch()} />;
  if (libraries.data.length === 0) {
    return (
      <EmptyState
        icon={<LibraryBig className="size-10" />}
        title={canManage ? 'Crie sua primeira biblioteca' : 'Aguardando bibliotecas'}
        description={
          canManage
            ? 'Uma biblioteca aponta para pastas do servidor. Nada é movido ou alterado sem você configurar.'
            : 'Nenhuma biblioteca foi compartilhada com você ainda. O administrador pode liberar o acesso.'
        }
        action={
          canManage && (
            <Link to="/admin/libraries" className={buttonClass('primary')}>
              <Plus aria-hidden className="size-4" />
              Criar biblioteca
            </Link>
          )
        }
      />
    );
  }
  const visible = (library: Library) => homeLibraries([library], hideEmpty).length > 0;
  if (!libraries.data.some(visible)) return null;
  return (
    <section>
      <SectionTitle
        actions={
          canManage && (
            <Link to="/admin/libraries" className={buttonClass('ghost', 'sm')}>
              <Plus aria-hidden className="size-4" />
              Nova biblioteca
            </Link>
          )
        }
      >
        Suas bibliotecas
      </SectionTitle>
      <LibraryGrid libraries={libraries.data} visible={visible} />
    </section>
  );
}

export function HomePage() {
  useDocumentTitle('Início');
  const user = useCurrentUser();
  const can = useCan();
  const home = useHome(can('library.view'));

  let content;
  if (!can('library.view')) {
    content = <EmptyState title="Sem acesso a bibliotecas" description="Seu papel não permite ver bibliotecas. Fale com o administrador." />;
  } else if (home.isPending) {
    content = <RowsSkeleton />;
  } else if (!home.data) {
    content = <ErrorState error={home.error} onRetry={() => void home.refetch()} />;
  } else {
    const sections = home.data.sections.filter((section) => section.items.length > 0);
    content = (
      <div className="flex flex-col gap-8">
        {sections.map((section) => (
          <MediaRow key={section.id} section={section} />
        ))}
        <Libraries />
      </div>
    );
  }

  return (
    <>
      <PageHeader title={`${greeting(new Date().getHours())}, ${user.name.split(' ')[0]}`} description="Seu acervo, no seu servidor." />
      {home.isError && home.data && <StaleNotice onRetry={() => void home.refetch()} />}
      {content}
    </>
  );
}
