import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';

/** A atualização falhou, mas o que já estava na tela continua visível. */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="mb-4 flex flex-col items-start gap-2">
      <Notice tone="warning">Não foi possível atualizar. Os dados abaixo podem estar desatualizados.</Notice>
      <Button size="sm" onClick={onRetry}>
        Atualizar
      </Button>
    </div>
  );
}
