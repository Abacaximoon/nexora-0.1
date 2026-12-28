import { NavLink, Outlet } from 'react-router-dom';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { useCan } from '@/features/auth/session';
import { cn } from '@/lib/utils';
import { adminHref, visibleAdminPages } from './navigation';

export function AdminLayout() {
  const can = useCan();
  return (
    <div className="ui-admin max-w-6xl">
      <nav aria-label="Administração" className="ui-admin-nav mb-6 flex gap-1 overflow-x-auto border-b border-line">
        {visibleAdminPages(can).map((page) => (
          <NavLink
            key={page.key}
            to={adminHref(page.path)}
            end={page.path === ''}
            className={({ isActive }) =>
              cn(
                '-mb-px flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm font-medium -outline-offset-2',
                isActive ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg',
              )
            }
          >
            {page.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
      <VersionLabel className="mt-8 border-t border-line pt-4" />
    </div>
  );
}
