import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { ArrowRight, SlidersHorizontal, Sparkles, Zap, type LucideIcon } from 'lucide-react';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { NexoraMark } from '@/components/brand/NexoraLogo';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';
import { DEV_NOTICE } from '@/lib/version';
import type { SetupMode } from './model';

const MODES: { mode: SetupMode; icon: LucideIcon; title: string; description: string }[] = [
  {
    mode: 'quick',
    icon: Zap,
    title: 'Configuração rápida (Recomendada)',
    description: 'Conta, pastas e interface. O restante usa os valores recomendados para este servidor.',
  },
  {
    mode: 'advanced',
    icon: SlidersHorizontal,
    title: 'Configuração avançada',
    description: 'Onze etapas: idioma, bibliotecas, organização, hardware, transcodificação e mais.',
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
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-8"
    >
      <header className="flex flex-col items-center gap-3 text-center">
        <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}>
          <NexoraMark className="size-16" />
        </motion.div>
        <h1 className="flex items-center gap-2 text-3xl font-extrabold">
          Boas-vindas ao Nexora
          <Sparkles aria-hidden className="size-6 text-accent" />
        </h1>
        <p className="max-w-md text-muted">
          Seu servidor de mídia pessoal: reúna seus vídeos em bibliotecas e assista pelo navegador, no seu próprio
          equipamento. Vamos preparar tudo em poucos passos.
        </p>
        <VersionLabel className="justify-center" />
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

      <ul className="grid gap-3 sm:grid-cols-2">
        {MODES.map(({ mode, icon: Icon, title, description }) => (
          <li key={mode} className="flex">
            <button
              type="button"
              disabled={busy}
              onClick={() => onStart(mode)}
              className="panel group flex w-full flex-col items-start gap-2 p-5 text-left transition-colors hover:border-accent"
            >
              <motion.span whileHover={{ scale: 1.1 }} className="brand-gradient flex size-10 items-center justify-center rounded-md text-white">
                <Icon aria-hidden className="size-5" />
              </motion.span>
              <span className="font-display font-bold">{title}</span>
              <span className="text-sm text-muted">{description}</span>
              <ArrowRight aria-hidden className="mt-auto size-5 self-end text-muted transition-transform group-hover:translate-x-1" />
            </button>
          </li>
        ))}
      </ul>
      {testMode}
      <Notice tone="warning">{DEV_NOTICE}</Notice>
    </motion.main>
  );
}
