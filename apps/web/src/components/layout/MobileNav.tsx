import { Menu } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { Dialog } from '@/components/ui/dialog';
import { useCan } from '@/features/auth/session';
import { cn } from '@/lib/utils';
import { quickLinks } from './navigation';
import { NavigationList } from './Sidebar';

const itemClass = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium -outline-offset-2';
/** Destinos que só existem dentro de "Mais". */
const IN_MENU = /^\/(inbox|list|history|admin|settings|libraries)(\/|$)/;

const linkClass = ({ isActive }: { isActive: boolean }) => cn(itemClass, isActive ? 'text-fg' : 'text-muted');

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const can = useCan();
  const inMenu = IN_MENU.test(useLocation().pathname);

  return (
    <>
      <nav
        aria-label="Atalhos"
        className="ui-dock fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg-soft pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {quickLinks(can).map(({ to, end, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={end} className={linkClass}>
            <Icon aria-hidden className="size-5" />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-current={inMenu ? 'true' : undefined}
          className={cn(itemClass, inMenu ? 'text-fg' : 'text-muted')}
        >
          <Menu aria-hidden className="size-5" />
          Mais
        </button>
      </nav>
      <Dialog open={open} onOpenChange={setOpen} title="Menu">
        <nav aria-label="Principal">
          <NavigationList onNavigate={() => setOpen(false)} />
        </nav>
        <VersionLabel className="mt-4 px-3" />
      </Dialog>
    </>
  );
}
