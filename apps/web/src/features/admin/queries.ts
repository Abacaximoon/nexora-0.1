import { useQuery } from '@tanstack/react-query';
import { apiFetch, unwrapList } from '@/lib/api';
import type { AdminUser, MediaRoot, PermissionInfo, Role, StorageLocation } from '@/lib/types';

export const adminKeys = {
  overview: ['admin', 'overview'] as const,
  users: ['admin', 'users'] as const,
  roles: ['admin', 'roles'] as const,
  permissions: ['admin', 'permissions'] as const,
  sessions: ['admin', 'sessions'] as const,
  logs: ['admin', 'logs'] as const,
  locations: ['storage', 'locations'] as const,
  available: ['storage', 'available'] as const,
};

function useList<T>(queryKey: readonly string[], path: string, property: string, enabled = true) {
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => unwrapList<T>(await apiFetch<unknown>(path, { signal }), property),
    enabled,
  });
}

export const useLocations = (enabled = true) =>
  useList<StorageLocation>(adminKeys.locations, '/api/storage/locations', 'locations', enabled);
export const useAvailableRoots = () => useList<MediaRoot>(adminKeys.available, '/api/storage/available', 'roots');
export const useRoles = (enabled = true) => useList<Role>(adminKeys.roles, '/api/admin/roles', 'roles', enabled);
export const usePermissionCatalog = (enabled = true) =>
  useList<PermissionInfo>(adminKeys.permissions, '/api/admin/permissions', 'permissions', enabled);
export const useUsers = (enabled = true) => useList<AdminUser>(adminKeys.users, '/api/admin/users', 'users', enabled);
