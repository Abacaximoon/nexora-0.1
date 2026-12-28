import { motion } from 'framer-motion';
import { lazy, Suspense } from 'react';
import { Link, Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { SkeletonList } from '@/components/ui/display';
import { useSetupStatus } from '@/features/auth/session';
import { useLibraries } from '@/features/libraries/queries';
import { MediaDropDock } from '@/features/media/MediaDropDock';
import { useIsBeta } from '@/features/ui/variant';
import { HeaderButtons } from '@/features/uploads/HeaderButtons';
import { useStoredBoolean } from '@/lib/hooks';
import { MobileNav } from './MobileNav';
import { ADMIN_PAGES, adminHref } from './navigation';
import { Sidebar } from './Sidebar';
import { UserMenu } from './UserMenu';

// Só a Beta baixa este código (e seu CSS de navegação).
const BetaSidebar = lazy(() => import('@/features/beta/BetaShell').then((module) => ({ default: module.BetaSidebar })));
const BetaTopbar = lazy(() => import('@/features/beta/BetaShell').then((module) => ({ default: module.BetaTopbar })));

const TITLES: Record<string, string> = {
  '/': 'Início',
  '/explore': 'Explorar',
  '/favorites': 'Favoritos',
  '/list': 'Minha lista',
  '/inbox': 'Caixa de entrada',
  '/history': 'Histórico',
  '/settings': 'Configurações',
};

function useContextTitle(): string {
  const { pathname } = useLocation();
  const libraries = useLibraries();
  const fixed = TITLES[pathname];
  if (fixed) return fixed;
  if (pathname.startsWith('/media/')) return 'Detalhes';
  if (pathname.startsWith('/libraries/')) {
    const id = pathname.split('/')[2];
    return libraries.data?.find((library) => library.id === id)?.name ?? 'Biblioteca';
  }
  const admin = ADMIN_PAGES.find((page) => adminHref(page.path) === pathname);
  return admin ? `Administração · ${admin.label}` : 'Nexora';
}

export function AppShell() {
  const [collapsed, setCollapsed] = useStoredBoolean('nexora.sidebar.collapsed');
  const { pathname } = useLocation();
  const serverName = useSetupStatus().data?.serverName;
  const title = useContextTitle();
  // Só o entorno troca; a página continua montada ao mudar de interface.
  const beta = useIsBeta();

  return (
    <div className="flex min-h-dvh">
      <a
        href="#conteudo"
        className="sr-only z-80 rounded-md bg-fg px-4 py-2 font-medium text-bg focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Pular para o conteúdo
      </a>
      {beta ? (
        <Suspense fallback={<div className="hidden w-19 shrink-0 md:block" />}>
          <BetaSidebar />
        </Suspense>
      ) : (
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {beta ? (
          <Suspense fallback={<div className="min-h-14" />}>
            <BetaTopbar title={title} />
          </Suspense>
        ) : (
            <header className="ui-header sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-bg px-4 sm:px-6 lg:px-10">
              <Link to="/" aria-label="Nexora, ir para o início" className="flex min-h-11 items-center md:hidden">
                <NexoraLogo />
              </Link>
              <span className="hidden truncate text-sm font-medium md:block">{title}</span>
              <div className="flex items-center gap-2 sm:gap-3">
                {serverName && <span className="hidden truncate text-sm text-muted sm:block">{serverName}</span>}
                <HeaderButtons />
                <div className="md:hidden">
                  <UserMenu compact />
                </div>
              </div>
            </header>
        )}
        <main id="conteudo" tabIndex={-1} className="w-full max-w-[1600px] flex-1 px-4 pt-6 pb-24 outline-none beta:mx-auto beta:pb-28 sm:px-6 md:pb-10 md:beta:pb-10 lg:px-10">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: beta ? 16 : 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: beta ? 0.35 : 0.2, ease: 'easeOut' }}
          >
            <Suspense fallback={<SkeletonList />}>
              <Outlet />
            </Suspense>
          </motion.div>
        </main>
      </div>
      <MobileNav />
      <MediaDropDock />
      <ScrollRestoration />
    </div>
  );
}
