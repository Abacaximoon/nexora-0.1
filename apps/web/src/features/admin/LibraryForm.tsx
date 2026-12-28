import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input, Switch, Textarea } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { COVER_OPTIONS, LAYOUT_OPTIONS, LIBRARY_ICONS, TYPE_OPTIONS, defaultIconFor } from '@/features/libraries/meta';
import { useCan } from '@/features/auth/session';
import { librariesKey } from '@/features/libraries/queries';
import { apiFetch } from '@/lib/api';
import type { Library, LibraryInput, LibraryLayout, LibraryType } from '@/lib/types';
import { cn, getErrorMessage } from '@/lib/utils';
import { useLocations, useRoles } from './queries';

interface FolderDraft {
  key: number;
  storageLocationId: string;
  path: string;
}

const FORM_ID = 'library-form';

export function LibraryFormDialog({ library, onClose }: { library: Library | null; onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const can = useCan();
  const canStorage = can('storage.manage');
  const canRoles = can('role.manage');
  const locations = useLocations(canStorage);
  const roles = useRoles(canRoles);

  const [name, setName] = useState(library?.name ?? '');
  const [description, setDescription] = useState(library?.description ?? '');
  const [type, setType] = useState<LibraryType>(library?.type ?? 'MOVIE');
  const [icon, setIcon] = useState(library?.icon ?? '');
  const [layout, setLayout] = useState<LibraryLayout>(library?.layout ?? 'POSTER');
  const [coverAspect, setCoverAspect] = useState(library?.coverAspect ?? '2:3');
  const [metadataLanguage, setMetadataLanguage] = useState(library?.metadataLanguage ?? 'pt-BR');
  const [autoOrganize, setAutoOrganize] = useState(library?.autoOrganize ?? false);
  const [watchEnabled, setWatchEnabled] = useState(library?.watchEnabled ?? true);
  const [roleIds, setRoleIds] = useState(library?.roleIds ?? []);
  const [folders, setFolders] = useState<FolderDraft[]>(
    () => library?.folders.map((folder, key) => ({ key, storageLocationId: folder.storageLocationId, path: folder.path })) ?? [{ key: 0, storageLocationId: '', path: '' }],
  );
  const [submitted, setSubmitted] = useState(false);

  const selectedIcon = icon || defaultIconFor(type);
  const nameError = submitted && !name.trim() ? 'Informe o nome.' : null;
  const foldersError =
    submitted && folders.some((folder) => !folder.storageLocationId)
      ? 'Escolha o local de cada diretório ou remova a linha.'
      : null;

  // Listar locais exige storage.manage; sem isso, restam os que a biblioteca já usa.
  const locationOptions = [
    ...new Map(
      [
        ...(library?.folders.map((folder) => [folder.storageLocationId, folder.storageLocationName] as const) ?? []),
        ...(locations.data?.map((location) => [location.id, location.name] as const) ?? []),
      ],
    ),
  ].map(([value, label]) => ({ value, label }));

  const save = useMutation({
    mutationFn: (body: Partial<LibraryInput>) =>
      apiFetch<unknown>(library ? `/api/libraries/${library.id}` : '/api/libraries', {
        method: library ? 'PATCH' : 'POST',
        body,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: librariesKey });
      toast.success(library ? 'Biblioteca atualizada' : 'Biblioteca criada');
      onClose();
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!name.trim() || folders.some((folder) => !folder.storageLocationId)) return;
    save.mutate({
      name: name.trim(),
      description: description.trim() || (library ? '' : undefined),
      type,
      icon: selectedIcon,
      layout,
      coverAspect,
      metadataLanguage,
      autoOrganize,
      watchEnabled,
      folders: folders.map((folder) => ({ storageLocationId: folder.storageLocationId, path: folder.path.trim() || undefined })),
      // Sem permissão para listar papéis, não altera o acesso existente.
      ...(roles.data ? { roleIds } : {}),
    });
  };

  const setFolder = (key: number, patch: Partial<FolderDraft>) =>
    setFolders((current) => current.map((folder) => (folder.key === key ? { ...folder, ...patch } : folder)));

  const metadataOptions = [
    { value: 'pt-BR', label: 'Português (Brasil)' },
    { value: 'en-US', label: 'Inglês (EUA)' },
  ];
  if (!metadataOptions.some((option) => option.value === metadataLanguage)) {
    metadataOptions.push({ value: metadataLanguage, label: metadataLanguage });
  }
  const coverOptions = COVER_OPTIONS.some((option) => option.value === coverAspect)
    ? COVER_OPTIONS
    : [...COVER_OPTIONS, { value: coverAspect, label: coverAspect }];

  return (
    <Dialog
      open
      wide
      onOpenChange={(open) => !open && !save.isPending && onClose()}
      title={library ? 'Editar biblioteca' : 'Nova biblioteca'}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" loading={save.isPending}>
            Salvar
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome" error={nameError}>
            {(control) => <Input {...control} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label="Tipo">
            {(control) => <Select {...control} value={type} onChange={(value) => setType(value as LibraryType)} options={TYPE_OPTIONS} />}
          </Field>
        </div>
        <Field label="Descrição (opcional)">
          {(control) => <Textarea {...control} value={description} onChange={(event) => setDescription(event.target.value)} />}
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Ícone</legend>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(LIBRARY_ICONS).map(([value, option]) => (
              <label
                key={value}
                title={option.label}
                className={cn(
                  'flex size-11 cursor-pointer items-center justify-center rounded-md border has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                  selectedIcon === value ? 'border-accent bg-surface-2' : 'border-line text-muted',
                )}
              >
                <input type="radio" name="icon" className="sr-only" aria-label={option.label} checked={selectedIcon === value} onChange={() => setIcon(value)} />
                <option.icon aria-hidden className="size-5" />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Layout">
            {(control) => <Select {...control} value={layout} onChange={(value) => setLayout(value as LibraryLayout)} options={LAYOUT_OPTIONS} />}
          </Field>
          <Field label="Capa">
            {(control) => <Select {...control} value={coverAspect} onChange={setCoverAspect} options={coverOptions} />}
          </Field>
          <Field label="Idioma dos metadados">
            {(control) => <Select {...control} value={metadataLanguage} onChange={setMetadataLanguage} options={metadataOptions} />}
          </Field>
        </div>

        <div>
          <Switch label="Organização automática" description="Permite organizar arquivos desta biblioteca." checked={autoOrganize} onChange={setAutoOrganize} />
          <Switch label="Monitorar novos arquivos" checked={watchEnabled} onChange={setWatchEnabled} />
        </div>

        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="mb-1.5 text-sm font-medium">Diretórios</legend>
          {locations.isError && <Notice tone="danger">Não foi possível listar os locais: {getErrorMessage(locations.error)}</Notice>}
          {locations.data?.length === 0 && <Notice tone="warning">Nenhum local cadastrado. Adicione um em Armazenamento.</Notice>}
          {!canStorage && (
            <Notice tone="warning">
              Seu papel não permite listar os locais de armazenamento: só aparecem os que esta biblioteca já usa. Para usar outro, peça a
              quem tem a permissão “Gerenciar armazenamento”.
            </Notice>
          )}
          {folders.map((folder, index) => (
            <div key={folder.key} className="flex flex-col gap-2 rounded-md border border-line p-3 sm:flex-row sm:items-end">
              <Field label={`Local do diretório ${index + 1}`} className="flex-1">
                {(control) => (
                  <Select
                    {...control}
                    value={folder.storageLocationId}
                    onChange={(storageLocationId) => setFolder(folder.key, { storageLocationId, path: '' })}
                    options={locationOptions}
                  />
                )}
              </Field>
              <Field label="Subpasta (opcional)" hint="Relativa ao local, ou caminho completo dentro dele." className="flex-1">
                {(control) => <Input {...control} value={folder.path} onChange={(event) => setFolder(folder.key, { path: event.target.value })} />}
              </Field>
              <IconButton label={`Remover diretório ${index + 1}`} onClick={() => setFolders((current) => current.filter((item) => item.key !== folder.key))}>
                <Trash2 aria-hidden className="size-4" />
              </IconButton>
            </div>
          ))}
          {folders.length === 0 && <p className="text-sm text-muted">Sem diretórios, a biblioteca fica sem arquivos até você adicionar um.</p>}
          {foldersError && <Notice tone="danger">{foldersError}</Notice>}
          <Button
            className="self-start"
            icon={<Plus aria-hidden className="size-4" />}
            onClick={() => setFolders((current) => [...current, { key: Math.max(-1, ...current.map((item) => item.key)) + 1, storageLocationId: '', path: '' }])}
          >
            Adicionar diretório
          </Button>
        </fieldset>

        <fieldset>
          <legend className="text-sm font-medium">Papéis com acesso</legend>
          {roles.data ? (
            <div className="grid sm:grid-cols-2">
              {roles.data.map((role) => (
                <Checkbox
                  key={role.id}
                  label={role.name}
                  checked={roleIds.includes(role.id)}
                  onChange={(checked) => setRoleIds((current) => (checked ? [...current, role.id] : current.filter((id) => id !== role.id)))}
                />
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted">
              {!canRoles
                ? 'Seu papel não permite listar papéis. O acesso atual será mantido.'
                : roles.isError
                  ? ` ${getErrorMessage(roles.error)} O acesso atual será mantido.`
                  : 'Carregando papéis…'}
            </p>
          )}
        </fieldset>
      </form>
    </Dialog>
  );
}
