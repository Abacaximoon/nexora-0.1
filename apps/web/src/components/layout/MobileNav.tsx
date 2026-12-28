import { Compass, Heart, House, Menu } from 'lucide-react';
import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Dialog } from '@/components/ui/dialog';
import { useCan } from '@/features/auth/session';
import { cn } from '@/lib/utils';
import { NavigationList } from './Sidebar';

const itemClass = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium -outline-offset-2';
const linkClass = ({ isActive }: { isActive: boolean }) => cn(itemClass, isActive ? 'text-fg' : 'text-muted');

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const can = useCan();


  return (
    <>
      <nav
        aria-label="Atalhos"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg-soft pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <NavLink to="/" end className={linkClass}>
          <House aria-hidden className="size-5" />
          Início
        </NavLink>
        {can('library.view') && (
          <>
            <NavLink to="/explore" className={linkClass}>
              <Compass aria-hidden className="size-5" />
              Explorar
            </NavLink>
            <NavLink to="/favorites" className={linkClass}>
              <Heart aria-hidden className="size-5" />
              Favoritos
            </NavLink>
          </>
        )}
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={cn(itemClass, 'text-muted')}>
          <Menu aria-hidden className="size-5" />
          Mais
        </button>
      </nav>
      <Dialog open={open} onOpenChange={setOpen} title="Menu">
        <nav aria-label="Principal">
          <NavigationList onNavigate={() => setOpen(false)} />
        </nav>
      </Dialog>
    </>
  );
}
