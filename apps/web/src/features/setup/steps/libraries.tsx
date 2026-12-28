import { Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, Switch } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { COVER_OPTIONS, LAYOUT_OPTIONS, TYPE_OPTIONS, libraryTypeLabel } from '@/features/libraries/meta';
import type { LibraryLayout, LibraryType } from '@/lib/types';
import { slugify } from '@/lib/utils';
import type { DraftLibrary } from '../model';
import type { StepProps } from './types';

const TRI_OPTIONS = [
  { value: 'default', label: 'Seguir o padrão' },
  { value: 'on', label: 'Ligado' },
  { value: 'off', label: 'Desligado' },
];
const toTri = (value: boolean | null) => (value === null ? 'default' : value ? 'on' : 'off');
const fromTri = (value: string) => (value === 'default' ? null : value === 'on');

export function LibrariesStep({ data, update, errors, touch }: StepProps) {
  const set = (key: string, patch: Partial<DraftLibrary>) =>
    update({ libraries: data.libraries.map((item) => (item.key === key ? { ...item, ...patch } : item)) });

  const add = () =>
    update({
      libraries: [
        ...data.libraries,
        {
          // crypto.randomUUID não existe em HTTP fora de localhost.
          key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: '',
          type: 'MOVIE',
          storagePath: data.storage[0]?.path ?? '',
          folderPath: '',
          layout: 'POSTER',
          coverAspect: '2:3',
          autoOrganize: null,
          watchEnabled: null,
        },
      ],
    });

  return (
    <>
      <p className="text-sm text-muted">Nenhuma biblioteca é obrigatória. Você pode criar quantas quiser depois.</p>
      {data.storage.length === 0 && (
        <Notice tone="warning">Para criar bibliotecas, volte à etapa Diretórios e armazenamento e selecione ao menos um local.</Notice>
      )}
      {data.libraries.map((library, index) => (
        <fieldset key={library.key} className="min-w-0 rounded-md border border-line p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold">
            {library.name.trim() || `Biblioteca ${index + 1}`} · {libraryTypeLabel(library.type)}
          </legend>
          <div className="mb-2 flex justify-end">
            <IconButton
              label={`Remover biblioteca ${library.name.trim() || index + 1}`}
              onClick={() => update({ libraries: data.libraries.filter((item) => item.key !== library.key) })}
            >
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" error={errors[`name:${library.key}`]}>
              {(control) => <Input {...control} maxLength={80} value={library.name} onBlur={() => touch(`name:${library.key}`)} onChange={(event) => set(library.key, { name: event.target.value })} />}
            </Field>
            <Field label="Tipo">
              {(control) => (
                <Select {...control} value={library.type} onChange={(type) => set(library.key, { type: type as LibraryType })} options={TYPE_OPTIONS} />
              )}
            </Field>
            <Field label="Local de armazenamento" error={errors[`storagePath:${library.key}`]}>
              {(control) => (
                <Select
                  {...control}
                  value={data.storage.some((location) => location.path === library.storagePath) ? library.storagePath : ''}
                  onChange={(storagePath) => set(library.key, { storagePath })}
                  options={data.storage.map((location) => ({ value: location.path, label: location.name || location.path }))}
                />
              )}
            </Field>
            <Field label="Subpasta (opcional)" hint="Em branco, usa o nome da biblioteca." error={errors[`folderPath:${library.key}`]}>
              {(control) => (
                <Input {...control} value={library.folderPath} placeholder={slugify(library.name)} onBlur={() => touch(`folderPath:${library.key}`)} onChange={(event) => set(library.key, { folderPath: event.target.value })} />
              )}
            </Field>
            <Field label="Layout" hint="Como os itens aparecem: capas em pé, imagens largas ou automático.">
              {(control) => (
                <Select {...control} value={library.layout} onChange={(layout) => set(library.key, { layout: layout as LibraryLayout })} options={LAYOUT_OPTIONS} />
              )}
            </Field>
            <Field label="Formato da capa">
              {(control) => <Select {...control} value={library.coverAspect} onChange={(coverAspect) => set(library.key, { coverAspect })} options={COVER_OPTIONS} />}
            </Field>
            <Field label="Organização automática" hint="Permite renomear e mover arquivos nesta biblioteca.">
              {(control) => (
                <Select {...control} value={toTri(library.autoOrganize)} onChange={(value) => set(library.key, { autoOrganize: fromTri(value) })} options={TRI_OPTIONS} />
              )}
            </Field>
            <Field label="Monitorar novos arquivos" hint="Indexa sozinho o que for copiado para a pasta.">
              {(control) => (
                <Select {...control} value={toTri(library.watchEnabled)} onChange={(value) => set(library.key, { watchEnabled: fromTri(value) })} options={TRI_OPTIONS} />
              )}
            </Field>
          </div>
        </fieldset>
      ))}
      <Button onClick={add} disabled={data.storage.length === 0} icon={<Plus aria-hidden className="size-4" />}>
        Adicionar biblioteca
      </Button>
    </>
  );
}

export function OrganizationStep({ data, update }: StepProps) {
  return (
    <>
      <p className="text-sm text-muted">
        Padrões para as bibliotecas desta configuração que estejam em “Seguir o padrão”. Nada é movido ou renomeado
        sem configuração explícita.
      </p>
      <Switch
        label="Organização automática"
        description="Permite que o Nexora organize arquivos nas bibliotecas."
        checked={data.defaults.autoOrganize}
        onChange={(autoOrganize) => update({ defaults: { ...data.defaults, autoOrganize } })}
      />
      <Switch
        label="Monitorar novos arquivos"
        description="Observa as pastas em busca de alterações."
        checked={data.defaults.watchEnabled}
        onChange={(watchEnabled) => update({ defaults: { ...data.defaults, watchEnabled } })}
      />
    </>
  );
}
