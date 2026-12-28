import { PageHeader } from '@/components/ui/headers';
import { Tabs } from '@/components/ui/tabs';
import { RolesPanel } from '@/features/admin/RolesPanel';
import { UsersPanel } from '@/features/admin/UsersPanel';
import { useCan } from '@/features/auth/session';
import { useDocumentTitle } from '@/lib/hooks';

export default function UsersPage() {
  useDocumentTitle('Usuários e papéis');
  const can = useCan();
  const items = [
    ...(can('user.manage') ? [{ value: 'users', label: 'Usuários', content: <UsersPanel /> }] : []),
    ...(can('role.manage') ? [{ value: 'roles', label: 'Papéis', content: <RolesPanel /> }] : []),
  ];
  return (
    <>
      <PageHeader title="Usuários e papéis" />
      <Tabs label="Usuários e papéis" items={items} />
    </>
  );
}
