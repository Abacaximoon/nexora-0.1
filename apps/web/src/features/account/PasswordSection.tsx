import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/form';
import { SectionTitle } from '@/components/ui/headers';
import { Notice } from '@/components/ui/states';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { apiFetch } from '@/lib/api';
import { isPasswordValid, PASSWORD_MIN_LENGTH } from '@/lib/password';
import { getErrorMessage } from '@/lib/utils';
import { ownSessionsKey } from './SessionsSection';

const EMPTY = { current: '', next: '', confirm: '' };

export function PasswordSection() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [attempted, setAttempted] = useState(false);
  const change = useMutation({
    mutationFn: () =>
      apiFetch<void>('/api/auth/password', {
        method: 'POST',
        body: { currentPassword: form.current, newPassword: form.next },
      }),
    onSuccess: () => {
      setForm(EMPTY);
      setAttempted(false);
      void queryClient.invalidateQueries({ queryKey: ownSessionsKey });
    },
  });

  const errors = {
    current: form.current ? undefined : 'Digite a senha que você usa hoje.',
    next: isPasswordValid(form.next)
      ? undefined
      : `Use pelo menos ${PASSWORD_MIN_LENGTH} caracteres, com letras e números ou símbolos.`,
    confirm: form.confirm === form.next ? undefined : 'As senhas não são iguais.',
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (!Object.values(errors).some(Boolean) && !change.isPending) change.mutate();
  };

  const field = (key: keyof typeof EMPTY, label: string, autoComplete: string) => (
    <Field label={label} error={attempted ? errors[key] : undefined}>
      {(control) => (
        <PasswordInput
          {...control}
          name={key}
          autoComplete={autoComplete}
          maxLength={128}
          value={form[key]}
          onChange={(event) => {
            setForm((current) => ({ ...current, [key]: event.target.value }));
            if (!change.isIdle) change.reset();
          }}
        />
      )}
    </Field>
  );

  return (
    <section>
      <SectionTitle>Senha</SectionTitle>
      <form onSubmit={submit} noValidate className="flex max-w-sm flex-col gap-4">
        {field('current', 'Senha atual', 'current-password')}
        {field('next', 'Nova senha', 'new-password')}
        {field('confirm', 'Repita a nova senha', 'new-password')}
        {change.isError && <Notice tone="danger">{getErrorMessage(change.error)}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={change.isPending}>
            Trocar senha
          </Button>
          <p role="status" className="text-sm text-muted">
            {change.isSuccess ? 'Senha trocada. Os outros aparelhos foram desconectados.' : ''}
          </p>
        </div>
      </form>
    </section>
  );
}
