import { NexoraMark } from '@/components/brand/NexoraLogo';
import { Spinner } from '@/components/ui/spinner';

export function Splash() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5">
      <NexoraMark className="size-14" />
      <Spinner className="text-muted" label="Carregando o Nexora" />
    </div>
  );
}
