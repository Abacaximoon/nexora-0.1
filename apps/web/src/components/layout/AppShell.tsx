import { motion } from 'framer-motion';
import { Suspense } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router-dom';
import { SkeletonList } from '@/components/ui/display';
import { useLibraries } from '@/features/libraries/queries';
import { MediaDropDock } from '@/features/media/MediaDropDock';
import { MinimalSidebar, MinimalTopbar } from '@/features/minimal/MinimalShell';
import { MobileNav } from './MobileNav';
import { ADMIN_PAGES, adminHref } from './navigation';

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
  const { pathname } = useLocation();
  const title = useContextTitle();

  return (
    <div className="flex min-h-dvh">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-70 focus:rounded-md focus:bg-fg focus:px-4 focus:py-3 focus:text-bg"
      >
        Pular para o conteúdo
      </a>
      <MinimalSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MinimalTopbar title={title} />
        <main
          id="conteudo"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1600px] flex-1 px-4 pt-6 pb-28 outline-none sm:px-6 md:pb-10 lg:px-10"
        >
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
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
