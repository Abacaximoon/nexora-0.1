import { Check, Circle } from 'lucide-react';
import { Field, Input } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { PasswordInput } from '@/features/auth/PasswordInput';
import { passwordRequirements, passwordStrength } from '@/lib/password';
import { cn } from '@/lib/utils';
import type { Language } from '../model';
import type { StepProps } from './types';

export function LanguageStep({ data, update }: StepProps) {
  return (
    <Field
      label="Idioma preferido"
      hint="Define idioma e região do servidor. Nesta versão, a interface está disponível apenas em português (Brasil)."
    >
      {(control) => (
        <Select
          {...control}
          value={data.language}
          onChange={(language) => update({ language: language as Language })}
          options={[
            { value: 'pt-BR', label: 'Português (Brasil)' },
            { value: 'en-US', label: 'English (United States)' },
          ]}
        />
      )}
    </Field>
  );
}

export function ServerStep({ data, update, errors, touch }: StepProps) {
  return (
    <>
      <Field label="Nome do servidor" hint="Aparece na tela de entrada e no topo do app." error={errors.serverName}>
        {(control) => (
          <Input {...control} value={data.serverName} maxLength={60} onBlur={() => touch('serverName')} onChange={(event) => update({ serverName: event.target.value })} />
        )}
      </Field>
    </>
  );
}

const STRENGTH = ['', 'Insuficiente', 'Boa', 'Forte'];

export function AdminStep({ data, update, errors, touch }: StepProps) {
  const set = (patch: Partial<typeof data.admin>) => update({ admin: { ...data.admin, ...patch } });
  const strength = passwordStrength(data.admin.password);
  return (
    <>
      <Field label="Nome" error={errors.name}>
        {(control) => <Input {...control} autoComplete="name" maxLength={80} onBlur={() => touch('name')} value={data.admin.name} onChange={(event) => set({ name: event.target.value })} />}
      </Field>
      <Field label="E-mail" error={errors.email}>
        {(control) => <Input {...control} type="email" autoComplete="username" onBlur={() => touch('email')} value={data.admin.email} onChange={(event) => set({ email: event.target.value })} />}
      </Field>
      <Field label="Senha" error={errors.password}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" value={data.admin.password} maxLength={128} onBlur={() => touch('password')} onChange={(event) => set({ password: event.target.value })} />}
      </Field>
      <div>
        <div aria-hidden className="flex gap-1">
          {[1, 2, 3].map((level) => (
            <span
              key={level}
              className={cn(
                'h-1 flex-1 rounded-full',
                strength >= level ? (strength === 1 ? 'bg-danger' : strength === 2 ? 'bg-warning' : 'bg-success') : 'bg-surface-2',
              )}
            />
          ))}
        </div>
        <p aria-live="polite" className="mt-1.5 text-xs text-muted">
          {strength ? `Força da senha: ${STRENGTH[strength]}` : 'Requisitos da senha:'}
        </p>
        <ul className="mt-1.5 grid gap-1 text-sm sm:grid-cols-2">
          {passwordRequirements(data.admin.password).map(({ label, met }) => {
            const done = met && data.admin.password.length > 0;
            return (
              <li key={label} className={cn('flex items-center gap-2', done ? 'text-success' : 'text-muted')}>
                {done ? <Check aria-hidden className="size-4" /> : <Circle aria-hidden className="size-3" />}
                {label}
                <span className="sr-only">{done ? '(atendido)' : '(pendente)'}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <Field label="Confirmar senha" error={errors.confirm}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" value={data.admin.confirm} maxLength={128} onBlur={() => touch('confirm')} onChange={(event) => set({ confirm: event.target.value })} />}
      </Field>
    </>
  );
}
