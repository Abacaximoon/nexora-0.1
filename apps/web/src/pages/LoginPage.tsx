import { motion } from 'framer-motion';
import { useState, type FormEvent } from 'react';

import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { deviceName } from '@/features/auth/deviceName';
import { useLogin, useSetupStatus } from '@/features/auth/session';
import { ApiError } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import { getErrorMessage } from '@/lib/utils';
import { DEV_NOTICE } from '@/lib/version';

export function LoginPage() {
  useDocumentTitle('Entrar');
  const setup = useSetupStatus();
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
    <main className="ui-login flex min-h-dvh items-center justify-center p-4">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-2 text-center">
          <NexoraLogo />
          {setup.data?.serverName && <p className="text-sm text-muted">{setup.data.serverName}</p>}
        </div>
        <form onSubmit={submit} className="panel flex flex-col gap-4 p-5 sm:p-6">
          <h1 className="text-2xl font-bold">Entrar</h1>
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
        <footer className="mt-5 flex flex-col items-center gap-2 text-center">
          <VersionLabel className="justify-center" />
          <p className="text-xs text-muted">{DEV_NOTICE}</p>
        </footer>
      </motion.div>
    </main>
  );
}
