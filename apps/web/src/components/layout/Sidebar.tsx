import { Bookmark, Compass, Heart, History, House, Inbox, PanelLeftClose, PanelLeftOpen, Settings, type LucideIcon } from 'lucide-react';
import { useId, type LiHTMLAttributes } from 'react';
import { Link, NavLink, useMatch } from 'react-router-dom';
import { NexoraLogo, NexoraMark } from '@/components/brand/NexoraLogo';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { IconButton } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/display';
import { Tooltip } from '@/components/ui/tooltip';
import { useCan } from '@/features/auth/session';
import { useLibraryDrop } from '@/features/libraries/dnd';
import { sortLibraries } from '@/features/libraries/logic';
import { libraryIcon } from '@/features/libraries/meta';
import { useLibraryOrder } from '@/features/libraries/order';
import { useLibraries } from '@/features/libraries/queries';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { adminHref, visibleAdminPages } from './navigation';
import { UserMenu } from './UserMenu';

function NavItem({
  to,
  label,
  icon: Icon,
  collapsed,
  end,
  onNavigate,
  itemProps,
}: {
  itemProps?: LiHTMLAttributes<HTMLLIElement> & { 'data-upload-library-id'?: string };
  to: string;
  label: string;
  icon: LucideIcon;
  collapsed: boolean;
  end?: boolean;
  onNavigate?: () => void;
}) {
  // className precisa ser string: o Slot do Tooltip não preserva a forma em função do NavLink.
  const isActive = useMatch({ path: to, end: end ?? false }) !== null;
  const link = (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      aria-label={collapsed ? label : undefined}
      className={cn(
        'ui-nav-item relative flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors md:min-h-10',
        collapsed && 'justify-center px-0',
        isActive
          ? 'ui-nav-active bg-surface text-fg before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-accent'
          : 'text-muted hover:bg-surface hover:text-fg',
      )}
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      {!collapsed && <span className="ui-nav-label truncate">{label}</span>}
    </NavLink>
  );
  return (
    <li {...itemProps}>
      {collapsed ? (
        <Tooltip content={label} side="right">
          {link}
        </Tooltip>
      ) : (
        link
      )}
    </li>
  );
}

/** Rótulo de grupo (não é título: o menu vem antes do h1 da página). */
function SectionLabel({ id, children, collapsed }: { id: string; children: string; collapsed: boolean }) {
  return collapsed ? (
    <>
      <div aria-hidden className="mx-3 my-3 h-px bg-line" />
      <p id={id} className="sr-only">
        {children}
      </p>
    </>
  ) : (
    <p id={id} className="ui-nav-section px-3 pt-5 pb-1.5 text-xs font-medium text-muted">
      {children}
    </p>
  );
}

function LibraryNavItem({ library, collapsed, onNavigate }: { library: Library; collapsed: boolean; onNavigate?: () => void }) {
  const drop = useLibraryDrop(library);
  return (
    <NavItem
      to={`/libraries/${library.id}`}
      label={library.name}
      icon={libraryIcon(library)}
      collapsed={collapsed}
      onNavigate={onNavigate}
      itemProps={{
        'data-upload-library-id': library.id,
        className: cn('rounded-md', drop.over && 'ring-2 ring-accent'),
        ...drop.handlers,
      }}
    />
  );
}

export function NavigationList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const can = useCan();
  const libraries = useLibraries();
  const [order] = useLibraryOrder();
  const adminPages = visibleAdminPages(can);
  const id = useId();

  return (
    <>
      <ul className="flex flex-col gap-0.5">
        <NavItem to="/" end label="Início" icon={House} collapsed={collapsed} onNavigate={onNavigate} />
        {can('library.view') && (
          <NavItem to="/explore" label="Explorar" icon={Compass} collapsed={collapsed} onNavigate={onNavigate} />
        )}
        {can('library.view') && (
          <NavItem to="/inbox" label="Caixa de entrada" icon={Inbox} collapsed={collapsed} onNavigate={onNavigate} />
        )}
      </ul>

      {can('library.view') && (
        <>
          <SectionLabel id={`${id}-libraries`} collapsed={collapsed}>Bibliotecas</SectionLabel>
          {libraries.isPending && <Skeleton className="mx-2 h-9" />}
          {libraries.isError && (
            <button type="button" onClick={() => void libraries.refetch()} className="min-h-10 w-full rounded-md px-3 text-left text-xs text-[#ff8a98] hover:bg-surface">
              {collapsed ? '↻' : 'Falha ao listar. Tentar de novo'}
              {collapsed && <span className="sr-only">Recarregar bibliotecas</span>}
            </button>
          )}
          {libraries.data?.length === 0 && !collapsed && (
            <p className="px-3 py-1 text-xs text-muted">Nenhuma biblioteca ainda.</p>
          )}
          <ul aria-labelledby={`${id}-libraries`} className="flex flex-col gap-0.5">
            {sortLibraries(libraries.data ?? [], order).map((library) => (
              <LibraryNavItem key={library.id} library={library} collapsed={collapsed} onNavigate={onNavigate} />
            ))}
          </ul>
        </>
      )}

      {can('library.view') && (
        <>
          <SectionLabel id={`${id}-collection`} collapsed={collapsed}>Sua coleção</SectionLabel>
          <ul aria-labelledby={`${id}-collection`} className="flex flex-col gap-0.5">
            <NavItem to="/favorites" label="Favoritos" icon={Heart} collapsed={collapsed} onNavigate={onNavigate} />
            <NavItem to="/list" label="Minha lista" icon={Bookmark} collapsed={collapsed} onNavigate={onNavigate} />
            <NavItem to="/history" label="Histórico" icon={History} collapsed={collapsed} onNavigate={onNavigate} />
          </ul>
        </>
      )}

      <ul className="mt-4 flex flex-col gap-0.5">
        <NavItem to="/settings" label="Configurações" icon={Settings} collapsed={collapsed} onNavigate={onNavigate} />
      </ul>

      {adminPages.length > 0 && (
        <>
          <SectionLabel id={`${id}-admin`} collapsed={collapsed}>Administração</SectionLabel>
          <ul aria-labelledby={`${id}-admin`} className="flex flex-col gap-0.5">
            {adminPages.map((page) => (
              <NavItem
                key={page.key}
                to={adminHref(page.path)}
                end={page.path === ''}
                label={page.label}
                icon={page.icon}
                collapsed={collapsed}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      className={cn(
        'ui-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-bg-soft transition-[width] duration-200 md:flex',
        collapsed ? 'w-18' : 'w-64',
      )}
    >
      <div className={cn('flex shrink-0 items-center gap-2 px-3 py-3', collapsed ? 'flex-col' : 'justify-between')}>
        <Link to="/" aria-label="Nexora, ir para o início" className="flex min-h-10 items-center rounded-md px-1.5">
          {collapsed ? <NexoraMark /> : <NexoraLogo />}
        </Link>
        <IconButton label={collapsed ? 'Expandir menu' : 'Recolher menu'} aria-expanded={!collapsed} onClick={onToggle}>
          {collapsed ? <PanelLeftOpen aria-hidden className="size-5" /> : <PanelLeftClose aria-hidden className="size-5" />}
        </IconButton>
      </div>
      <nav aria-label="Principal" className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <NavigationList collapsed={collapsed} />
      </nav>
      <div className={cn('border-t border-line p-2', collapsed && 'flex justify-center')}>
        <UserMenu compact={collapsed} />
      </div>
      {!collapsed && <VersionLabel className="px-4 pb-3" />}
    </aside>
  );
}
