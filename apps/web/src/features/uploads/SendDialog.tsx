import { FilePlus2, FolderPlus, Trash2, UploadCloud } from 'lucide-react';
import { useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useLibraries } from '@/features/libraries/queries';
import { formatBytes } from '@/lib/format';
import { useUploads } from './context';
import { ACCEPT, candidateKey, fromFileList, listNames, type Candidate, type Selection } from './files';
import type { UploadMode } from './logic';

const NO_LIBRARY = 'none';
const PAGE = 100;
const supportsFolders = typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype;

export function SendDialog({
  selection,
  initialLibraryId,
  onAdd,
  onRemove,
  onClose,
  onStarted,
}: {
  selection: Selection;
  /** Destino sugerido por quem abriu (cartão ou rota), capturado na abertura. */
  initialLibraryId: string | null;
  onAdd: (files: Candidate[]) => void;
  onRemove: (index: number) => void;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { manager } = useUploads();
  const toast = useToast();
  const libraries = useLibraries();
  const [libraryId, setLibraryId] = useState(initialLibraryId ?? NO_LIBRARY);
  // Este é o caminho de quem quer revisar: organizar automaticamente é uma escolha explícita.
  const [wantAuto, setWantAuto] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const concurrency = useSyncExternalStore(manager.subscribe, manager.getConcurrency);

  const library = libraries.data?.find((item) => item.id === libraryId);
  // `autoOrganize` s? muda a nomea??o dos arquivos; qualquer biblioteca aceita `mode=auto`.
  const canAuto = library !== undefined;
  const mode: UploadMode = wantAuto && canAuto ? 'auto' : 'inbox';
  const total = selection.files.reduce((sum, { file }) => sum + file.size, 0);
  const count = selection.files.length;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) onAdd(fromFileList(event.target.files));
    // Permite escolher de novo o mesmo arquivo depois de removê-lo.
    event.target.value = '';
  };

  const start = () => {
    const duplicates = manager.enqueue(selection.files, {
      libraryId: library?.id ?? null,
      libraryName: library?.name ?? null,
      mode,
    });
    if (duplicates) toast.success('Arquivos já na fila', `${duplicates} não foram adicionados de novo.`);
    onStarted();
  };

  const pickers = (
    <div className="flex flex-wrap justify-center gap-2">
      <Button onClick={() => fileInput.current?.click()} icon={<FilePlus2 aria-hidden className="size-4" />}>
        Escolher arquivos
      </Button>
      {supportsFolders && (
        <Button onClick={() => folderInput.current?.click()} icon={<FolderPlus aria-hidden className="size-4" />}>
          Escolher pasta
        </Button>
      )}
    </div>
  );

  return (
    <Dialog
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title="Envio manual"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={count === 0 || (libraryId !== NO_LIBRARY && !library)}
            onClick={start}
            icon={<UploadCloud aria-hidden className="size-4" />}
          >
            Iniciar envio
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden onChange={pick} />
        <input ref={folderInput} type="file" multiple hidden onChange={pick} {...{ webkitdirectory: '' }} />

        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-4 py-5 text-center">
          {count === 0 && <p className="text-sm text-muted">Arraste vídeos ou pastas para a janela, ou escolha abaixo.</p>}
          {pickers}
        </div>

        <p role="status" className="text-sm text-muted">
          {count === 0
            ? 'Nenhum arquivo selecionado.'
            : `${count} ${count === 1 ? 'arquivo' : 'arquivos'} · ${formatBytes(total)}`}
          {selection.unsupported > 0 &&
            ` · ${selection.unsupported} ${selection.unsupported === 1 ? 'ignorado' : 'ignorados'} por formato não suportado`}
        </p>

        {!!selection.rejected?.length && (
          <Notice tone="warning">Não serão enviados: {listNames(selection.rejected)}.</Notice>
        )}

        {count > 0 && (
          <ul aria-label="Arquivos selecionados" className="max-h-56 shrink-0 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {selection.files.slice(0, shown).map((candidate, index) => (
              <li key={candidateKey(candidate)} className="flex items-center gap-2 py-1 pr-1 pl-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-all">{candidate.file.name}</p>
                  <p className="text-xs break-all text-muted">
                    {candidate.relativePath ? `${candidate.relativePath} · ` : ''}
                    {formatBytes(candidate.file.size)}
                  </p>
                </div>
                <IconButton label={`Remover ${candidate.file.name}`} tooltip={false} onClick={() => onRemove(index)}>
                  <Trash2 aria-hidden className="size-4" />
                </IconButton>
              </li>
            ))}
            {count > shown && (
              <li className="p-2 text-center">
                <Button size="sm" onClick={() => setShown((value) => value + PAGE)}>
                  Mostrar mais ({count - shown})
                </Button>
              </li>
            )}
          </ul>
        )}

        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <Field label="Biblioteca de destino">
            {(control) => (
              <Select
                {...control}
                value={libraryId}
                onChange={setLibraryId}
                options={[
                  { value: NO_LIBRARY, label: 'Caixa de entrada (sem biblioteca)' },
                  ...(libraries.data ?? []).map((item) => ({ value: item.id, label: item.name })),
                ]}
              />
            )}
          </Field>
          <Field label="Envios simultâneos">
            {(control) => (
              <Select
                {...control}
                value={String(concurrency)}
                onChange={(value) => manager.setConcurrency(Number(value))}
                options={[1, 2, 3, 4].map((value) => ({ value: String(value), label: String(value) }))}
              />
            )}
          </Field>
        </div>
        {libraries.isError && (
          <Notice tone="warning">Não foi possível listar as bibliotecas. Ainda é possível enviar para a Caixa de entrada.</Notice>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Depois do envio</legend>
          {(
            [
              ['auto', 'Organizar automaticamente', 'Identifica e adiciona à biblioteca; dúvidas vão para a Caixa de entrada.'],
              ['inbox', 'Enviar para a Caixa de entrada', 'Você revisa os dados antes de adicionar à biblioteca.'],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex min-h-11 items-start gap-3 py-1.5 text-sm has-disabled:opacity-60">
              <input
                type="radio"
                name="upload-mode"
                className="mt-0.5 size-4 shrink-0 accent-accent"
                checked={mode === value}
                disabled={value === 'auto' && !canAuto}
                onChange={() => setWantAuto(value === 'auto')}
              />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-muted">{hint}</span>
              </span>
            </label>
          ))}
          {!canAuto && (
            <p className="text-xs text-muted">Para organizar automaticamente, escolha uma biblioteca.</p>
          )}
        </fieldset>
      </div>
    </Dialog>
  );
}
