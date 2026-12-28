import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { useSession } from '@/features/auth/session';
import type { Library } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { resolveDefaultLibrary } from './logic';
import { useDeleteLibrary } from './mutations';
import { useLibraries } from './queries';

export function DeleteLibraryDialog({ library, onClose }: { library: Library; onClose: () => void }) {
  const libraries = useLibraries();
  const defaultId = useSession().data?.preferences?.defaultLibraryId;
  const remove = useDeleteLibrary();
  const [chosen, setChosen] = useState('');

  const current = libraries.data?.find((item) => item.id === library.id) ?? library;
  const targets = (libraries.data ?? []).filter((item) => item.id !== library.id);
  const needsTarget = current.itemCount > 0;
  const target = chosen || resolveDefaultLibrary(targets, defaultId)?.id || '';

  const confirm = () =>
    remove.mutate({ id: library.id, transferTo: needsTarget ? target : undefined }, { onSuccess: onClose });

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !remove.isPending && onClose()}
      title="Excluir biblioteca?"
      description={`“${library.name}” será removida do Nexora. Os arquivos no disco não são apagados.`}
      footer={
        <>
          <Button disabled={remove.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" loading={remove.isPending} disabled={needsTarget && !target} onClick={confirm}>
            Excluir biblioteca
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {remove.isError && <Notice tone="danger">{getErrorMessage(remove.error)}</Notice>}
        {needsTarget ? (
          <Field
            label="Transferir itens para"
            hint={`${current.itemCount} ${current.itemCount === 1 ? 'item será transferido' : 'itens serão transferidos'} antes da exclusão.`}
          >
            {(control) => (
              <Select {...control} value={target} onChange={setChosen} options={targets.map((item) => ({ value: item.id, label: item.name }))} />
            )}
          </Field>
        ) : (
          <p className="text-sm text-muted">A biblioteca está vazia.</p>
        )}
      </div>
    </Dialog>
  );
}
