import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, SkeletonList } from '@/components/ui/display';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { sessionKey } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';
import type { PermissionInfo, Role } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { adminKeys, usePermissionCatalog, useRoles } from './queries';

const isAdministrator = (role: Role | null) => Boolean(role?.isSystem && role.name === 'Administrator');

function RoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const catalog = usePermissionCatalog();
  const toast = useToast();
  const queryClient = useQueryClient();
  const readOnly = isAdministrator(role);
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState(role?.permissions ?? []);
  const [submitted, setSubmitted] = useState(false);

  const groups = new Map<string, PermissionInfo[]>();
  for (const permission of catalog.data ?? []) {
    groups.set(permission.group, [...(groups.get(permission.group) ?? []), permission]);
  }

  const save = useMutation({
    mutationFn: () =>
      apiFetch<unknown>(role ? `/api/admin/roles/${role.id}` : '/api/admin/roles', {
        method: role ? 'PATCH' : 'POST',
        body: {
          // Papéis do sistema não podem ser renomeados.
          ...(role?.isSystem ? {} : { name: name.trim() }),
          description: description.trim() || (role ? '' : undefined),
          permissions: selected,
        },
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.roles }),
        queryClient.invalidateQueries({ queryKey: sessionKey }),
      ]);
      toast.success(role ? 'Papel atualizado' : 'Papel criado');
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!readOnly && name.trim()) save.mutate();
  };

  return (
    <Dialog
      open
      wide
      onOpenChange={(open) => !open && !save.isPending && onClose()}
      title={readOnly ? 'Permissões do Administrador' : role ? 'Editar papel' : 'Novo papel'}
      description={readOnly ? 'Este papel do sistema tem acesso total e não pode ser alterado.' : undefined}
      footer={
        readOnly ? (
          <Button onClick={onClose}>Fechar</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancelar</Button>
            <Button type="submit" form="role-form" variant="primary" loading={save.isPending} disabled={!catalog.data}>
              Salvar
            </Button>
          </>
        )
      }
    >
      <form id="role-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
        <Field label="Nome" error={submitted && !name.trim() ? 'Informe o nome.' : null}>
          {(control) => <Input {...control} disabled={Boolean(role?.isSystem)} value={name} onChange={(event) => setName(event.target.value)} />}
        </Field>
        <Field label="Descrição">
          {(control) => <Textarea {...control} rows={2} disabled={readOnly} value={description} onChange={(event) => setDescription(event.target.value)} />}
        </Field>
        {catalog.isPending && <SkeletonList rows={2} />}
        {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />}
        {[...groups].map(([group, permissions]) => (
          <fieldset key={group} className="rounded-md border border-line px-3 pb-1">
            <legend className="px-1 text-sm font-semibold">{group}</legend>
            <div className="grid sm:grid-cols-2 sm:gap-x-4">
              {permissions.map((permission) => (
                <Checkbox
                  key={permission.code}
                  label={permission.description}
                  description={<span className="text-xs">{permission.code}</span>}
                  disabled={readOnly}
                  checked={selected.includes(permission.code)}
                  onChange={(checked) =>
                    setSelected((current) => (checked ? [...current, permission.code] : current.filter((code) => code !== permission.code)))
                  }
                />
              ))}
            </div>
          </fieldset>
        ))}
      </form>
    </Dialog>
  );
}

export function RolesPanel() {
  const roles = useRoles();
  const [editing, setEditing] = useState<Role | 'new' | null>(null);

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus aria-hidden className="size-4" />}>
          Novo papel
        </Button>
      </div>
      {roles.isPending ? (
        <SkeletonList />
      ) : roles.isError ? (
        <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />
      ) : roles.data.length === 0 ? (
        <EmptyState title="Nenhum papel" />
      ) : (
        <ul className="ui-rows panel divide-y divide-line">
          {roles.data.map((role) => (
            <li key={role.id} className="flex flex-wrap items-center gap-3 p-3 sm:px-4">
              <div className="min-w-0 flex-1 basis-48">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  {role.name}
                  {role.isSystem && <Badge>Sistema</Badge>}
                </p>
                <p className="text-xs text-muted">{role.description}</p>
                <p className="text-xs text-muted">
                  {role.userCount} {role.userCount === 1 ? 'usuário' : 'usuários'} · {role.permissions.length} permissões
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(role)}
                aria-label={`${isAdministrator(role) ? 'Ver' : 'Editar'} papel ${role.name}`}
                icon={isAdministrator(role) ? <Eye aria-hidden className="size-4" /> : <Pencil aria-hidden className="size-4" />}
              >
                {isAdministrator(role) ? 'Ver' : 'Editar'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && <RoleDialog role={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
