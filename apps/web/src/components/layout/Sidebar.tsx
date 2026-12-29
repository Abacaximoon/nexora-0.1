import { Bookmark, Compass, Heart, History, House, Inbox, Settings, type LucideIcon } from 'lucide-react';
import { useId, type LiHTMLAttributes } from 'react';
import { NavLink, useMatch } from 'react-router-dom';
import { Skeleton } from '@/components/ui/display';
import { useCan } from '@/features/auth/session';
import { useLibraryDrop } from '@/features/libraries/dnd';
import { sortLibraries } from '@/features/libraries/logic';
import { libraryIcon } from '@/features/libraries/meta';
import { useLibraryOrder } from '@/features/libraries/order';
import { useLibraries } from '@/features/libraries/queries';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { adminHref, visibleAdminPages } from './navigation';

function NavItem({
  to,
  label,
  icon: Icon,
  end,
  onNavigate,
  itemProps,
}: {
  itemProps?: LiHTMLAttributes<HTMLLIElement> & { 'data-upload-library-id'?: string };
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  onNavigate?: () => void;
}) {
  const isActive = useMatch({ path: to, end: end ?? false }) !== null;
  const link = (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={cn(
        'ui-nav-item relative flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors md:min-h-10',
        isActive
          ? 'ui-nav-active bg-surface text-fg before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent'
          : 'text-muted hover:bg-surface hover:text-fg',
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      <span className="ui-nav-label truncate">{label}</span>
    </NavLink>
  );
  return <li {...itemProps}>{link}</li>;
}

/** Rótulo de grupo (não é título: o menu vem antes do h1 da página). */
function SectionLabel({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="ui-nav-section px-3 pt-5 pb-1.5 text-xs font-medium text-muted">
      {children}
    </p>
  );
}

function LibraryNavItem({ library, onNavigate }: { library: Library; onNavigate?: () => void }) {
  const drop = useLibraryDrop(library);
  return (
    <NavItem
      to={`/libraries/${library.id}`}
      label={library.name}
      icon={libraryIcon(library)}

      onNavigate={onNavigate}
      itemProps={{
        'data-upload-library-id': library.id,
        className: cn('rounded-md', drop.over && 'ring-2 ring-accent'),
        ...drop.handlers,
      }}
    />
  );
}

export function NavigationList({ onNavigate }: { onNavigate?: () => void }) {
  const can = useCan();
  const libraries = useLibraries();
  const [order] = useLibraryOrder();
  const adminPages = visibleAdminPages(can);
  const id = useId();

  return (
    <>
      <ul className="flex flex-col gap-0.5">
        <NavItem to="/" end label="Início" icon={House} onNavigate={onNavigate} />
        {can('library.view') && (
          <NavItem to="/explore" label="Explorar" icon={Compass} onNavigate={onNavigate} />
        )}
        {can('library.view') && (
          <NavItem to="/inbox" label="Caixa de entrada" icon={Inbox} onNavigate={onNavigate} />
        )}
      </ul>

      {can('library.view') && (
        <>
          <SectionLabel id={`${id}-libraries`}>Bibliotecas</SectionLabel>
          {libraries.isPending && <Skeleton className="mx-2 h-9" />}
          {libraries.isError && (
            <button type="button" onClick={() => void libraries.refetch()} className="min-h-10 w-full rounded-md px-3 text-left text-xs text-[#ff8a98] hover:bg-surface">
              Falha ao listar. Tentar de novo
            </button>
          )}
          {libraries.data?.length === 0 && (
            <p className="px-3 py-1 text-xs text-muted">Nenhuma biblioteca ainda.</p>
          )}
          <ul aria-labelledby={`${id}-libraries`} className="flex flex-col gap-0.5">
            {sortLibraries(libraries.data ?? [], order).map((library) => (
              <LibraryNavItem key={library.id} library={library} onNavigate={onNavigate} />
            ))}
          </ul>
        </>
      )}

      {can('library.view') && (
        <>
          <SectionLabel id={`${id}-collection`}>Sua coleção</SectionLabel>
          <ul aria-labelledby={`${id}-collection`} className="flex flex-col gap-0.5">
            <NavItem to="/favorites" label="Favoritos" icon={Heart} onNavigate={onNavigate} />
            <NavItem to="/list" label="Minha lista" icon={Bookmark} onNavigate={onNavigate} />
            <NavItem to="/history" label="Histórico" icon={History} onNavigate={onNavigate} />
          </ul>
        </>
      )}

      <ul className="mt-4 flex flex-col gap-0.5">
        <NavItem to="/settings" label="Configurações" icon={Settings} onNavigate={onNavigate} />
      </ul>

      {adminPages.length > 0 && (
        <>
          <SectionLabel id={`${id}-admin`}>Administração</SectionLabel>
          <ul aria-labelledby={`${id}-admin`} className="flex flex-col gap-0.5">
            {adminPages.map((page) => (
              <NavItem
                key={page.key}
                to={adminHref(page.path)}
                end={page.path === ''}
                label={page.label}
                icon={page.icon}

                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
