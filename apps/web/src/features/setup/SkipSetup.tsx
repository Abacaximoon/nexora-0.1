import { FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';
import type { SessionUser } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

/** Resposta de POST /api/setup/skip. */
export interface SkipResult {
  user: SessionUser;
  credentials: { email: string; password: string };
}

/** Atalho das boas-vindas, exibido apenas quando o servidor está em modo de teste. */
export function SkipSetup({ pending, error, onSkip }: { pending: boolean; error: unknown; onSkip: () => void }) {
  return (
    <section aria-labelledby="modo-de-teste" className="panel flex flex-col items-start gap-3 border-dashed p-4">
      <div>
        <h2 id="modo-de-teste" className="font-sans font-semibold tracking-normal">
          Modo de teste
        </h2>
        <p className="mt-1 text-sm text-muted">
          Cria um administrador de teste com e-mail e senha gerados, aplica os padrões e já entra no Nexora. Use apenas
          para experimentar.
        </p>
      </div>
      {error ? <Notice tone="danger">{getErrorMessage(error)}</Notice> : null}
      <Button loading={pending} onClick={onSkip} icon={<FlaskConical aria-hidden className="size-4" />}>
        Pular configuração (modo de teste)
      </Button>
    </section>
  );
}
