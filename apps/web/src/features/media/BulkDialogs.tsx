import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { Notice } from '@/components/ui/states';
import { batchBody, sortLibraries, type BatchField } from '@/features/libraries/logic';
import { useBatchEdit, useMoveMedia } from '@/features/libraries/mutations';
import { useLibraryOrder } from '@/features/libraries/order';
import { useLibraries } from '@/features/libraries/queries';
import type { MediaCardData } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';
import { mediaItemIdOf } from './DraggableMedia';

const what = (items: MediaCardData[]) => (items.length === 1 ? `“${items[0]!.title}”` : `${items.length} itens`);

export function MoveDialog({ items, onClose, onDone }: { items: MediaCardData[]; onClose: () => void; onDone: () => void }) {
  const libraries = useLibraries();
  const move = useMoveMedia();
  const [order] = useLibraryOrder();
  const [chosen, setChosen] = useState('');
  const options = sortLibraries(libraries.data ?? [], order);
  const target = options.find((library) => library.id === chosen);

  const confirm = () => {
    if (target) move.mutate({ ids: items.map(mediaItemIdOf), library: target }, { onSuccess: onDone });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !move.isPending && onClose()}
      title={`Mover ${what(items)}`}
      description="Muda a biblioteca no Nexora; os arquivos no disco ficam onde estão."
      footer={
        <>
          <Button disabled={move.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" loading={move.isPending} disabled={!target} onClick={confirm}>
            Mover
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {move.isError && <Notice tone="danger">{getErrorMessage(move.error)}</Notice>}
        {libraries.isError && <Notice tone="danger">{getErrorMessage(libraries.error)}</Notice>}
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">Biblioteca de destino</legend>
          {options.map((library) => (
            <label key={library.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-line px-3 text-sm">
              <input
                type="radio"
                name="move-target"
                checked={chosen === library.id}
                disabled={items.every((item) => item.libraryId === library.id)}
                onChange={() => setChosen(library.id)}
              />
              <span className="min-w-0 break-words">{library.name}</span>
            </label>
          ))}
        </fieldset>
      </div>
    </Dialog>
  );
}

const EMPTY: BatchField = { enabled: false, value: '' };

export function BatchEditDialog({ items, onClose, onDone }: { items: MediaCardData[]; onClose: () => void; onDone: () => void }) {
  const save = useBatchEdit();
  const [form, setForm] = useState({ year: EMPTY, contentRating: EMPTY, overview: EMPTY });
  const { body, yearError } = batchBody(form);
  const set = (key: keyof typeof form, patch: Partial<BatchField>) =>
    setForm((current) => ({ ...current, [key]: { ...current[key], ...patch } }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (body) save.mutate({ mediaItemIds: items.map(mediaItemIdOf), ...body }, { onSuccess: onDone });
  };

  return (
    <Dialog
      open
      wide
      onOpenChange={(open) => !open && !save.isPending && onClose()}
      title={`Editar ${what(items)}`}
      description="Somente os campos marcados mudam. Campo marcado e vazio apaga o valor atual."
      footer={
        <>
          <Button disabled={save.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="batch-form" variant="primary" loading={save.isPending} disabled={!body}>
            Aplicar
          </Button>
        </>
      }
    >
      <form id="batch-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
        {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
        <Checkbox label="Alterar ano" checked={form.year.enabled} onChange={(enabled) => set('year', { enabled })} />
        <Field label="Ano" error={yearError}>
          {(control) => (
            <Input {...control} inputMode="numeric" disabled={!form.year.enabled} value={form.year.value} onChange={(event) => set('year', { value: event.target.value })} />
          )}
        </Field>
        <Checkbox label="Alterar classificação" checked={form.contentRating.enabled} onChange={(enabled) => set('contentRating', { enabled })} />
        <Field label="Classificação">
          {(control) => (
            <Input {...control} maxLength={20} disabled={!form.contentRating.enabled} value={form.contentRating.value} onChange={(event) => set('contentRating', { value: event.target.value })} />
          )}
        </Field>
        <Checkbox label="Alterar sinopse" checked={form.overview.enabled} onChange={(enabled) => set('overview', { enabled })} />
        <Field label="Sinopse">
          {(control) => (
            <Textarea {...control} rows={4} maxLength={10_000} disabled={!form.overview.enabled} value={form.overview.value} onChange={(event) => set('overview', { value: event.target.value })} />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
