import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Avatar, Badge, SkeletonList } from '@/components/ui/display';
import { Field, Input, Switch } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { sessionKey, useCurrentUser } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { EMAIL_PATTERN, PASSWORD_MIN_LENGTH, isPasswordValid } from '@/lib/password';
import type { AdminUser } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { adminKeys, useRoles, useUsers } from './queries';

const PASSWORD_HINT = `Mínimo de ${PASSWORD_MIN_LENGTH} caracteres, com letras e números ou símbolos.`;

function UserDialog({ user, onClose }: { user: AdminUser | null; onClose: () => void }) {
  const me = useCurrentUser();
  const roles = useRoles();
  const toast = useToast();
  const queryClient = useQueryClient();
  const initialRole = user?.roleId ?? user?.role?.id ?? '';
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(initialRole);
  const [isActive, setIsActive] = useState(user?.isActive ?? true);
  const [submitted, setSubmitted] = useState(false);

  const errors = {
    name: !name.trim() ? 'Informe o nome.' : null,
    email: !EMAIL_PATTERN.test(email.trim()) ? 'Informe um e-mail válido.' : null,
    password: (!user || password) && !isPasswordValid(password) ? 'A senha não atende aos requisitos.' : null,
    role: !user && !roleId ? 'Escolha um papel.' : null,
  };

  const save = useMutation({
    mutationFn: () => {
      const base = { name: name.trim(), email: email.trim() };
      const body = user
        ? {
            ...base,
            ...(password ? { password } : {}),
            ...(roleId && roleId !== initialRole ? { roleId } : {}),
            ...(isActive !== user.isActive ? { isActive } : {}),
          }
        : { ...base, password, roleId };
      return apiFetch<unknown>(user ? `/api/admin/users/${user.id}` : '/api/admin/users', { method: user ? 'PATCH' : 'POST', body });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.users }),
        queryClient.invalidateQueries({ queryKey: adminKeys.roles }),
        user?.id === me.id ? queryClient.invalidateQueries({ queryKey: sessionKey }) : null,
      ]);
      toast.success(user ? 'Usuário atualizado' : 'Usuário criado');
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!Object.values(errors).some(Boolean)) save.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !save.isPending && onClose()}
      title={user ? 'Editar usuário' : 'Novo usuário'}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="user-form" variant="primary" loading={save.isPending}>
            Salvar
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
        <Field label="Nome" error={submitted ? errors.name : null}>
          {(control) => <Input {...control} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />}
        </Field>
        <Field label="E-mail" error={submitted ? errors.email : null}>
          {(control) => <Input {...control} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />}
        </Field>
        <Field label={user ? 'Nova senha (opcional)' : 'Senha'} hint={PASSWORD_HINT} error={submitted ? errors.password : null}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />}
        </Field>
        <Field label="Papel" error={submitted ? errors.role : roles.isError ? getErrorMessage(roles.error) : null}>
          {(control) => (
            <Select {...control} value={roleId} onChange={setRoleId} options={(roles.data ?? []).map((role) => ({ value: role.id, label: role.name }))} />
          )}
        </Field>
        {user && (
          <Switch
            label="Conta ativa"
            description={user.id === me.id ? 'Você não pode desativar a própria conta.' : 'Contas inativas não podem entrar.'}
            checked={isActive}
            disabled={user.id === me.id}
            onChange={setIsActive}
          />
        )}
      </form>
    </Dialog>
  );
}

export function UsersPanel() {
  const users = useUsers();
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button variant="primary" onClick={() => setEditing('new')} icon={<Plus aria-hidden className="size-4" />}>
          Novo usuário
        </Button>
      </div>
      {users.isPending ? (
        <SkeletonList />
      ) : users.isError ? (
        <ErrorState error={users.error} onRetry={() => void users.refetch()} />
      ) : users.data.length === 0 ? (
        <EmptyState title="Nenhum usuário" />
      ) : (
        <ul className="ui-rows panel divide-y divide-line">
          {users.data.map((user) => (
            <li key={user.id} className="flex items-center gap-3 p-3 sm:px-4">
              <Avatar name={user.name} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold break-words">{user.name}</p>
                <p className="text-xs break-all text-muted">{user.email}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {user.role && <Badge tone="info">{user.role.name}</Badge>}
                  <Badge tone={user.isActive ? 'success' : 'neutral'}>{user.isActive ? 'Ativo' : 'Inativo'}</Badge>
                  {user.lastLoginAt && <span className="text-xs text-muted">Último acesso: {formatDate(user.lastLoginAt)}</span>}
                </div>
              </div>
              <IconButton label={`Editar ${user.name}`} onClick={() => setEditing(user)}>
                <Pencil aria-hidden className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {editing && <UserDialog user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
