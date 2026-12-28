import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ScanSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';
import { apiFetch } from '@/lib/api';
import type { Library } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { adminKeys } from './queries';

export function ScanButton({ library }: { library: Library }) {
  const client = useQueryClient();
  const toast = useToast();
  const scan = useMutation({
    mutationFn: async () => {
      let status = 0;
      await apiFetch(`/api/libraries/${library.id}/scan`, { method: 'POST', onStatus: (value) => (status = value) });
      // 202: enfileirado agora; 200: já havia uma tarefa ativa.
      return status === 202;
    },
    onSuccess: (created) =>
      toast.success(created ? 'Escaneamento enfileirado' : 'Já existe um escaneamento em andamento', library.name),
    onError: (error) => toast.error('Não foi possível escanear', getErrorMessage(error)),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'jobs'] }),
        client.invalidateQueries({ queryKey: adminKeys.overview }),
      ]),
  });
  const empty = library.folderCount === 0;

  const button = (
    <Button size="sm" loading={scan.isPending} disabled={empty} onClick={() => scan.mutate()} icon={<ScanSearch aria-hidden className="size-4" />}>
      Escanear<span className="sr-only"> {library.name}</span>
    </Button>
  );
  if (!empty) return button;
  return (
    <Tooltip content="Adicione um diretório primeiro">
      {/* Botão desativado não recebe foco nem hover: o invólucro leva a explicação. */}
      <span tabIndex={0} className="inline-flex rounded-md" aria-label={`Escanear ${library.name}: adicione um diretório primeiro`} role="group">
        {button}
      </span>
    </Tooltip>
  );
}
