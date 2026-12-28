import { ArrowUpDown, Upload } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { useCan } from '@/features/auth/session';
import { useTransfers, useUploads } from './context';
import { isActivity } from './logic';

export function HeaderButtons() {
  return useCan()('media.upload') ? <Buttons /> : null;
}

function Buttons() {
  const { openSend, openCenter } = useUploads();
  // Só o número muda o cabeçalho; o progresso de cada bloco não o re-renderiza.
  const active = useTransfers((items) => items.filter((item) => isActivity(item.phase)).length);
  return (
    <>
      <Button size="sm" onClick={openSend} aria-label="Enviar vídeos" aria-haspopup="dialog" icon={<Upload aria-hidden className="size-4" />}>
        <span className="hidden sm:inline">Enviar</span>
      </Button>
      <span className="relative flex">
        <IconButton
          label={active ? `Transferências (${active} em andamento)` : 'Transferências'}
          aria-haspopup="dialog"
          onClick={openCenter}
        >
          <ArrowUpDown aria-hidden className="size-5" />
        </IconButton>
        {active > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute -top-0.5 -right-0.5 flex min-w-5 items-center justify-center rounded-full bg-[#2560d8] px-1 text-xs font-bold text-white tabular-nums"
          >
            {active}
          </span>
        )}
      </span>
    </>
  );
}
