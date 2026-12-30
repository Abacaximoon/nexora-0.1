import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { Button } from '@/components/ui/button';
import type { SetupMode } from './model';

const MODES: { mode: SetupMode; title: string; description: string }[] = [
  {
    mode: 'quick',
    title: 'Configuração rápida',
    description: 'Sua conta e as pastas de vídeo. O resto usa valores recomendados, que você pode mudar depois.',
  },
  {
    mode: 'advanced',
    title: 'Configuração avançada',
    description: 'Também define idioma, bibliotecas, organização dos arquivos e uso do hardware.',
  },
];

export function Welcome({
  onStart,
  onResume,
  onDiscard,
  busy = false,
  testMode,
}: {
  onStart: (mode: SetupMode) => void;
  /** Presente quando há um rascunho salvo neste navegador. */
  onResume?: () => void;
  onDiscard: () => void;
  /** Impede começar o assistente enquanto outra configuração é enviada. */
  busy?: boolean;
  /** Bloco exibido só quando o servidor está em modo de teste. */
  testMode?: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center gap-8 px-5 py-10">
      <header>
        <NexoraLogo />
        <h1 className="mt-10 text-4xl font-bold sm:text-5xl">Boas-vindas ao Nexora</h1>
        <p className="mt-3 text-muted">Reúna seus vídeos em bibliotecas e assista pelo navegador, direto do seu equipamento.</p>
      </header>

      {onResume && (
        <div className="panel flex flex-col gap-3 p-4">
          <p className="font-semibold">Há uma configuração interrompida neste navegador.</p>
          <p className="text-sm text-muted">Os dados preenchidos foram guardados, exceto a senha.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} onClick={onResume}>
              Continuar de onde parei
            </Button>
            <Button disabled={busy} onClick={onDiscard}>
              Começar de novo
            </Button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-line border-y border-line">
        {MODES.map(({ mode, title, description }) => (
          <li key={mode}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStart(mode)}
              className="group flex w-full items-center gap-4 py-5 text-left disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-lg font-semibold group-hover:underline">{title}</span>
                <span className="mt-1 block text-sm text-muted">{description}</span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
      {testMode}
      <VersionLabel />
    </main>
  );
}
