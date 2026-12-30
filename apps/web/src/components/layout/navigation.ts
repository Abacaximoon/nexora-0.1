import { Activity, Clapperboard, Compass, Gauge, HardDrive, Heart, House, Library, MonitorSmartphone, Palette, ScrollText, Users } from 'lucide-react';

/** Atalhos da barra inferior no celular (as duas interfaces). */
export function quickLinks(can: (permission: string) => boolean) {
  const home = { to: '/', end: true, label: 'Início', icon: House };
  if (!can('library.view')) return [home];
  return [
    home,
    { to: '/explore', end: false, label: 'Explorar', icon: Compass },
    { to: '/favorites', end: false, label: 'Favoritos', icon: Heart },
  ];
}

export type AdminPageKey = 'overview' | 'libraries' | 'storage' | 'users' | 'sessions' | 'logs' | 'jobs' | 'appearance' | 'metadata';

export const ADMIN_PAGES = [
  { key: 'overview', path: '', label: 'Visão geral', icon: Gauge, permissions: ['admin.overview'] },
  { key: 'libraries', path: 'libraries', label: 'Gerenciar bibliotecas', icon: Library, permissions: ['library.manage'] },
  { key: 'storage', path: 'storage', label: 'Armazenamento', icon: HardDrive, permissions: ['storage.manage'] },
  { key: 'users', path: 'users', label: 'Usuários e papéis', icon: Users, permissions: ['user.manage', 'role.manage'] },
  { key: 'jobs', path: 'jobs', label: 'Processamento', icon: Activity, permissions: ['admin.access'] },
  { key: 'sessions', path: 'sessions', label: 'Sessões', icon: MonitorSmartphone, permissions: ['session.manage'] },
  { key: 'appearance', path: 'appearance', label: 'Aparência', icon: Palette, permissions: ['settings.manage'] },
  { key: 'metadata', path: 'metadata', label: 'Metadados e provedores', icon: Clapperboard, permissions: ['settings.manage'] },
  { key: 'logs', path: 'logs', label: 'Registros', icon: ScrollText, permissions: ['logs.view'] },
] satisfies { key: AdminPageKey; path: string; label: string; icon: unknown; permissions: string[] }[];

export function adminHref(path: string) {
  return path ? `/admin/${path}` : '/admin';
}

export function visibleAdminPages(can: (permission: string) => boolean) {
  // Cada página exige a sua permissão (como na API): ex.: Content Manager gerencia bibliotecas sem `admin.access`.
  return ADMIN_PAGES.filter((page) => page.permissions.some(can));
}

/** Quem tem alguma página administrativa pode entrar em /admin (cada página confere a sua). */
export const ADMIN_PERMISSIONS = [...new Set(ADMIN_PAGES.flatMap((page) => page.permissions))];
