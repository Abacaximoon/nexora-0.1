import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { apiFetch } from '@/lib/api';
import { getErrorMessage } from '@/lib/utils';

/** Primeira tela em servidores abertos à rede: só quem lê o log do servidor pode configurá-lo. */
export function SetupCodeGate({ onAccepted }: { onAccepted: (code: string) => void }) {
  const [code, setCode] = useState('');
  const check = useMutation({
    mutationFn: (value: string) =>
      apiFetch<void>('/api/setup/code', { method: 'POST', headers: { 'X-Setup-Code': value } }),
    onSuccess: (_result, value) => onAccepted(value),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = code.trim();
    if (value && !check.isPending) check.mutate(value);
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-5 py-10">
      <NexoraLogo />
      <h1 className="mt-10 text-4xl font-bold">Este servidor é seu?</h1>
      <p className="mt-3 text-muted">
        Para que mais ninguém da rede crie a conta de administrador, digite o código que o Nexora escreveu no log. Na
        pasta da instalação, rode:
      </p>
      <pre className="mt-3 overflow-x-auto rounded-md bg-surface px-4 py-3 text-sm">docker compose logs nexora</pre>
      <form onSubmit={submit} className="mt-6 flex max-w-sm flex-col gap-4">
        {check.isError && <Notice tone="danger">{getErrorMessage(check.error)}</Notice>}
        <Field label="Código de configuração">
          {(control) => (
            <Input
              {...control}
              name="setup-code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              value={code}
              onChange={(event) => {
                // O código é ASCII e vai em um cabeçalho HTTP.
                setCode(event.target.value.replace(/[^\x20-\x7e]/g, ''));
                if (check.isError) check.reset();
              }}
              placeholder="ABCD-EFGH-JKMN"
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={check.isPending}>
          Continuar
        </Button>
      </form>
    </main>
  );
}
