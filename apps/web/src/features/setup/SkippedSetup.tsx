import { CircleCheck, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import type { SkipResult } from './SkipSetup';

/** Valor somente leitura com cópia; sem a área de transferência, deixa o texto selecionado. */
function Credential({ label, copyLabel, value, onCopied }: { label: string; copyLabel: string; value: string; onCopied: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);

  const copy = async () => {
    try {
      // Só existe em HTTPS ou localhost: pela rede local, em HTTP, cai no `catch`.
      await navigator.clipboard.writeText(value);
      onCopied(`Copiado: ${label.toLowerCase()}.`);
    } catch {
      input.current?.focus();
      input.current?.select();
      onCopied('Não foi possível copiar sozinho. O texto está selecionado: copie com Ctrl+C ou pelo menu.');
    }
  };

  return (
    <Field label={label}>
      {(control) => (
        <div className="flex gap-2">
          <Input
            {...control}
            ref={input}
            readOnly
            value={value}
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 font-mono"
            onFocus={(event) => event.target.select()}
          />
          <Button aria-label={copyLabel} onClick={() => void copy()} icon={<Copy aria-hidden className="size-4" />}>
            Copiar
          </Button>
        </div>
      )}
    </Field>
  );
}

export function SkippedSetup({ credentials, onEnter }: { credentials: SkipResult['credentials']; onEnter: () => void }) {
  const [feedback, setFeedback] = useState('');
  const title = useRef<HTMLHeadingElement>(null);
  // Uma vez só: focar a cada renderização tiraria o foco do campo selecionado para cópia.
  useEffect(() => title.current?.focus(), []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 p-4 text-center">
      <CircleCheck aria-hidden className="size-16 text-success" />
      <h1 tabIndex={-1} ref={title} className="text-3xl font-extrabold outline-none">
        Conta de teste criada
      </h1>
      <p className="text-muted">
        O servidor foi configurado com os padrões, a biblioteca “Não classificados” foi criada e o administrador de teste
        já está conectado.
      </p>
      <div className="panel flex w-full flex-col gap-4 p-4 text-left">
        <Credential label="E-mail de teste" copyLabel="Copiar e-mail" value={credentials.email} onCopied={setFeedback} />
        <Credential label="Senha de teste" copyLabel="Copiar senha" value={credentials.password} onCopied={setFeedback} />
        <p role="status" className="text-sm text-muted empty:hidden">
          {feedback}
        </p>
      </div>
      <Notice tone="warning">Guarde estes dados: a senha não será mostrada novamente.</Notice>
      <Button variant="primary" size="lg" onClick={onEnter}>
        Entrar no Nexora
      </Button>
      <VersionLabel className="justify-center" />
    </main>
  );
}
