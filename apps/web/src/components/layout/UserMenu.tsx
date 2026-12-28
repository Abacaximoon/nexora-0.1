import { LogOut } from 'lucide-react';
import { DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator } from '@/components/ui/dropdown';
import { Avatar } from '@/components/ui/display';
import { useToast } from '@/components/ui/toast';
import { useCurrentUser, useLogout } from '@/features/auth/session';
import { cn, getErrorMessage } from '@/lib/utils';

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const user = useCurrentUser();
  const logout = useLogout();
  const toast = useToast();

  return (
    <DropdownMenu
      side={compact ? 'bottom' : 'top'}
      align={compact ? 'end' : 'start'}
      trigger={
        <button
          type="button"
          aria-label={`Menu da conta de ${user.name}`}
          className={cn('flex min-h-11 items-center gap-3 rounded-md hover:bg-surface-2', compact ? 'justify-center px-1' : 'w-full px-1.5 py-1.5 text-left')}
        >
          <Avatar name={user.name} src={user.avatarUrl} />
          {!compact && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block truncate text-xs text-muted">{user.role.name}</span>
            </span>
          )}
        </button>
      }
    >
      <DropdownLabel>
        <span className="block font-medium break-words">{user.name}</span>
        <span className="block text-xs break-all text-muted">{user.email}</span>
      </DropdownLabel>
      <DropdownSeparator />
      <DropdownItem
        disabled={logout.isPending}
        onSelect={() =>
          logout.mutate(undefined, {
            onError: (error) => toast.error('Não foi possível sair', getErrorMessage(error)),
          })
        }
      >
        <LogOut aria-hidden className="size-4" />
        Sair
      </DropdownItem>
    </DropdownMenu>
  );
}
