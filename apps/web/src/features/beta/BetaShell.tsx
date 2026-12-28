import { Pin, PinOff, Search } from 'lucide-react';
import { useEffect, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { NexoraLogo, NexoraMark } from '@/components/brand/NexoraLogo';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { IconButton } from '@/components/ui/button';
import { NavigationList } from '@/components/layout/Sidebar';
import { UserMenu } from '@/components/layout/UserMenu';
import { useCan, useSetupStatus } from '@/features/auth/session';
import { HeaderButtons } from '@/features/uploads/HeaderButtons';
import { useStoredBoolean } from '@/lib/hooks';
import { isSearchShortcut } from './logic';

const SEARCH_INPUT = '#conteudo input[type="search"]';

/**
 * Menu da Beta. Fixado, ocupa a coluna; solto, vira um trilho de ícones que se
 * abre por cima do conteúdo ao passar o mouse ou focar pelo teclado.
 */
export function BetaSidebar() {
  const [pinned, setPinned] = useStoredBoolean(
    'nexora.beta.sidebar.pinned',
    window.matchMedia?.('(min-width: 1024px)').matches ?? true,
  );
  const [peek, setPeek] = useState(false);
  const expanded = pinned || peek;

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    // Só o foco de teclado abre o trilho; um clique não o mantém aberto.
    if (event.target.matches(':focus-visible')) setPeek(true);
  };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPeek(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setPeek(false);
  };

  return (
    <div data-pinned={pinned} className="ui-rail-slot sticky top-0 z-40 hidden h-dvh shrink-0 md:block">
      <aside
        data-rail={!expanded}
        data-floating={!pinned && expanded}
        onPointerEnter={(event) => event.pointerType === 'mouse' && setPeek(true)}
        onPointerLeave={() => setPeek(false)}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        className="ui-sidebar ui-beta-sidebar absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-line bg-bg-soft"
      >
        <Link to="/" aria-label="Nexora, ir para o início" className="mx-3 mt-3 mb-2 flex min-h-12 shrink-0 items-center rounded-md px-2.5">
          {expanded ? <NexoraLogo /> : <NexoraMark />}
        </Link>
        <nav aria-label="Principal" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pt-1 pb-3">
          <NavigationList />
        </nav>
        <div className="flex items-center gap-2 border-t border-line p-3">
          <IconButton
            label={pinned ? 'Desafixar menu' : 'Fixar menu aberto'}
            aria-pressed={pinned}
            tooltip={false}
            onClick={() => {
              setPinned(!pinned);
              setPeek(false);
            }}
            className="ml-0.5"
          >
            {pinned ? <PinOff aria-hidden className="size-5" /> : <Pin aria-hidden className="size-5" />}
          </IconButton>
          {expanded && <VersionLabel className="min-w-0 flex-nowrap whitespace-nowrap" />}
        </div>
      </aside>
    </div>
  );
}

export function BetaTopbar({ title }: { title: string }) {
  const can = useCan();
  const navigate = useNavigate();
  const location = useLocation();
  const serverName = useSetupStatus().data?.serverName;
  const canSearch = can('library.view');

  const openSearch = () => {
    if (location.pathname === '/explore') document.querySelector<HTMLInputElement>(SEARCH_INPUT)?.focus();
    else navigate('/explore', { state: { focusSearch: true } });
  };

  useEffect(() => {
    if ((location.state as { focusSearch?: boolean } | null)?.focusSearch) {
      document.querySelector<HTMLInputElement>(SEARCH_INPUT)?.focus();
    }
  }, [location.key, location.state]);

  useEffect(() => {
    if (!canSearch) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!isSearchShortcut(event)) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <header className="ui-header sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-line px-4 sm:gap-3 sm:px-6 lg:px-10">
      <Link to="/" aria-label="Nexora, ir para o início" className="flex min-h-11 shrink-0 items-center md:hidden">
        <NexoraMark />
      </Link>
      <span className="min-w-0 flex-1 truncate font-display text-sm font-semibold sm:flex-none sm:basis-40">{title}</span>
      <div className="flex justify-end sm:flex-1 sm:justify-center">
        {canSearch && (
          <button
            type="button"
            onClick={openSearch}
            aria-label="Buscar no acervo"
            aria-keyshortcuts="/ Control+K Meta+K"
            className="ui-search flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-line text-sm text-muted hover:text-fg sm:w-full sm:max-w-md sm:justify-start sm:border-line-strong sm:px-4 md:min-h-10"
          >
            <Search aria-hidden className="size-4 shrink-0" />
            <span aria-hidden className="hidden truncate sm:block">
              Buscar no acervo
            </span>
            <kbd aria-hidden className="ml-auto hidden rounded-sm border border-line px-1.5 text-xs lg:block">
              /
            </kbd>
          </button>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {serverName && <span className="hidden max-w-40 truncate text-sm text-muted xl:block">{serverName}</span>}
        <HeaderButtons />
        <UserMenu compact />
      </div>
    </header>
  );
}
