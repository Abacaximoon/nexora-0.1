import { HardDrive } from 'lucide-react';
import { Badge } from '@/components/ui/display';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { EmptyState, Notice } from '@/components/ui/states';
import { formatBytes } from '@/lib/format';
import type { DirectoryEntry, MediaRoot } from '@/lib/types';
import type { StepProps } from './types';

function DirectoryOption({ data, update, errors, touch, entry }: StepProps & { entry: DirectoryEntry }) {
  const selected = data.storage.find((location) => location.path === entry.path);
  return (
    <li>
      <Checkbox
        checked={Boolean(selected)}
        disabled={!entry.readable}
        label={<span className="break-all">{entry.name}</span>}
        description={
          <span className="break-all">
            {entry.path}
            {!entry.readable ? ' · sem permissão de leitura' : !entry.writable ? ' · somente leitura' : ''}
          </span>
        }
        onChange={(checked) =>
          update({
            storage: checked
              ? [...data.storage, { name: entry.name, path: entry.path }]
              : data.storage.filter((location) => location.path !== entry.path),
          })
        }
      />
      {selected && (
        <Field label={`Nome do local (${entry.path})`} error={errors[`storage:${entry.path}`]} className="mb-2 ml-8">
          {(control) => (
            <Input
              {...control}
              value={selected.name}
              maxLength={80}
              onBlur={() => touch(`storage:${entry.path}`)}
              onChange={(event) =>
                update({
                  storage: data.storage.map((location) =>
                    location.path === entry.path ? { ...location, name: event.target.value } : location,
                  ),
                })
              }
            />
          )}
        </Field>
      )}
    </li>
  );
}

/** Resumo dos locais escolhidos, com o nível de acesso detectado. */
function StorageSummary({ data, status }: StepProps) {
  const entries = (status.availableRoots ?? []).flatMap((root) => [root, ...root.subdirectories]);
  return (
    <>
      {data.storage.length === 0 ? (
        <Notice>Nenhum local selecionado. Você pode adicionar depois em Administração → Armazenamento.</Notice>
      ) : (
        <ul aria-label="Locais selecionados" className="divide-y divide-line rounded-md border border-line">
          {data.storage.map((location) => {
            const writable = entries.find((entry) => entry.path === location.path)?.writable;
            return (
              <li key={location.path} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="font-medium break-words">{location.name}</p>
                  <p className="text-xs break-all text-muted">{location.path}</p>
                </div>
                <Badge tone={writable ? 'success' : 'warning'}>{writable ? 'Leitura e escrita' : 'Somente leitura'}</Badge>
              </li>
            );
          })}
        </ul>
      )}
      <Notice tone="warning">
        Locais somente leitura servem para assistir e indexar, mas não permitem organizar arquivos. Uploads e
        transcodificação usam os volumes próprios configurados no Docker Compose, não estas pastas.
      </Notice>
    </>
  );
}

export function DirectoriesStep(props: StepProps) {
  const roots: MediaRoot[] = props.status.availableRoots ?? [];
  if (roots.length === 0) {
    return (
      <EmptyState
        icon={<HardDrive className="size-8" />}
        title="Nenhuma raiz de mídia disponível"
        description="O servidor não enxerga nenhuma pasta de mídia. Monte um volume (por exemplo em /media) no Docker Compose e reinicie. Você pode continuar e adicionar locais depois em Administração."
      />
    );
  }
  return (
    <>
      <p className="text-sm text-muted">
        Selecione as pastas que o Nexora poderá usar. Só aparecem as raízes liberadas no servidor; as raízes legíveis já vêm marcadas. Esta etapa é opcional.
      </p>
      {roots.map((root) => (
        <fieldset key={root.path} className="min-w-0 rounded-md border border-line p-3">
          <legend className="px-1 text-sm font-semibold">{root.name}</legend>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{formatBytes(root.freeBytes)} livres de {formatBytes(root.totalBytes)}</span>
            {root.readOnly && <Badge tone="warning">Somente leitura</Badge>}
          </div>
          <ul>
            <DirectoryOption {...props} entry={root} />
          </ul>
          {root.subdirectories.length > 0 && (
            <ul className="max-h-72 overflow-y-auto border-l border-line pl-4">
              {root.subdirectories.map((entry) => (
                <DirectoryOption key={entry.path} {...props} entry={entry} />
              ))}
            </ul>
          )}
        </fieldset>
      ))}
      <StorageSummary {...props} />
    </>
  );
}
