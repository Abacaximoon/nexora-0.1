import { useState, type FormEvent } from 'react';

import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { deviceName } from '@/features/auth/deviceName';
import { useLogin, useSetupStatus } from '@/features/auth/session';
import { ApiError } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import { getErrorMessage } from '@/lib/utils';

export function LoginPage() {
  useDocumentTitle('Entrar');
  const serverName = useSetupStatus().data?.serverName;
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!login.isPending) login.mutate({ email: email.trim(), password, deviceName: deviceName() });
  };

  // Digitar de novo descarta o erro da tentativa anterior.
  const clearError = () => {
    if (login.isError) login.reset();
  };

  // Credenciais recusadas recebem texto genérico, sem revelar se o e-mail existe.
  const error = login.error
    ? login.error instanceof ApiError && (login.error.status === 401 || login.error.status === 400)
      ? 'E-mail ou senha incorretos.'
      : getErrorMessage(login.error)
    : null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <NexoraLogo />
      <h1 className="mt-10 text-4xl font-bold break-words">{!serverName || serverName === 'Nexora' ? 'Entrar no Nexora' : `Entrar em ${serverName}`}</h1>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="E-mail">
          {(control) => (
            <Input {...control} type="email" name="email" autoComplete="username" required value={email} onChange={(event) => { setEmail(event.target.value); clearError(); }} />
          )}
        </Field>
        <Field label="Senha">
          {(control) => (
            <PasswordInput {...control} name="password" autoComplete="current-password" required value={password} onChange={(event) => { setPassword(event.target.value); clearError(); }} />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={login.isPending}>
          Entrar
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted">Esqueceu a senha? Quem administra este servidor pode criar outra para você.</p>
    </main>
  );
}
