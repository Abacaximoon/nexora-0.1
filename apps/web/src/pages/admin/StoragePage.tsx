import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HardDrive, Plus, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, Card, SkeletonList } from '@/components/ui/display';
import { Field, Input } from '@/components/ui/form';
import { PageHeader, SectionTitle } from '@/components/ui/headers';
import { EmptyState, ErrorState, Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { adminKeys, useAvailableRoots, useLocations } from '@/features/admin/queries';
import { StorageUsage } from '@/features/admin/StorageUsage';
import { STORAGE_STATUS } from '@/features/libraries/meta';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { DirectoryEntry, StorageLocation } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

function AddLocationDialog({ entry, onClose }: { entry: DirectoryEntry; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(entry.name);
  const add = useMutation({
    mutationFn: () => apiFetch<unknown>('/api/storage/locations', { method: 'POST', body: { name: name.trim(), path: entry.path } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.locations });
      toast.success('Local adicionado');
      onClose();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) add.mutate();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Adicionar local"
      description={<span className="break-all">{entry.path}</span>}
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="location-form" variant="primary" loading={add.isPending} disabled={!name.trim()}>
            Adicionar
          </Button>
        </>
      }
    >
      <form id="location-form" onSubmit={submit} className="flex flex-col gap-3">
        {add.isError && <Notice tone="danger">{getErrorMessage(add.error)}</Notice>}
        <Field label="Nome do local">
          {(control) => <Input {...control} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}

function LocationCard({ location }: { location: StorageLocation }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const check = useMutation({
    mutationFn: () => apiFetch<unknown>(`/api/storage/locations/${location.id}/check`, { method: 'POST' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.locations });
      toast.success('Verificação concluída', location.name);
    },
    onError: (error) => toast.error('Falha na verificação', getErrorMessage(error)),
  });
  const status = STORAGE_STATUS[location.status];
  const offline = location.status === 'MISSING' || location.status === 'UNAVAILABLE';
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{location.name}</h3>
          <p className="text-xs break-all text-muted">{location.path}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {offline && <Notice tone="danger">O servidor não consegue acessar este local. Confira o volume ou disco montado.</Notice>}
      {!offline && (location.isReadOnlyDetected || !location.writable) && (
        <Notice tone="warning">Somente leitura: é possível indexar, mas não gravar nem organizar arquivos.</Notice>
      )}
      <StorageUsage {...location} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">Verificado em {formatDate(location.lastCheckedAt)}</span>
        <Button size="sm" loading={check.isPending} onClick={() => check.mutate()} icon={<RefreshCw aria-hidden className="size-4" />}>
          Verificar novamente
        </Button>
      </div>
    </Card>
  );
}

export default function StoragePage() {
  useDocumentTitle('Armazenamento');
  const locations = useLocations();
  const roots = useAvailableRoots();
  const [adding, setAdding] = useState<DirectoryEntry | null>(null);
  const used = new Set(locations.data?.map((location) => location.path));

  const row = (entry: DirectoryEntry) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium break-all">{entry.name}</p>
        <p className="text-xs break-all text-muted">
          {entry.path}
          {!entry.readable ? ' · sem permissão de leitura' : !entry.writable ? ' · somente leitura' : ''}
        </p>
      </div>
      {used.has(entry.path) ? (
        <Badge tone="success">Adicionado</Badge>
      ) : (
        <Button size="sm" disabled={!entry.readable || !locations.data} onClick={() => setAdding(entry)} aria-label={`Adicionar ${entry.path}`} icon={<Plus aria-hidden className="size-4" />}>
          Adicionar
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Armazenamento" description="Locais que o Nexora pode usar para bibliotecas." />

      <section>
        <SectionTitle>Locais cadastrados</SectionTitle>
        {locations.isPending ? (
          <SkeletonList rows={2} />
        ) : locations.isError ? (
          <ErrorState error={locations.error} onRetry={() => void locations.refetch()} />
        ) : locations.data.length === 0 ? (
          <EmptyState icon={<HardDrive className="size-8" />} title="Nenhum local cadastrado" description="Adicione uma pasta disponível abaixo." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {locations.data.map((location) => (
              <LocationCard key={location.id} location={location} />
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>Pastas disponíveis no servidor</SectionTitle>
        {roots.isPending ? (
          <SkeletonList rows={2} />
        ) : roots.isError ? (
          <ErrorState error={roots.error} onRetry={() => void roots.refetch()} />
        ) : roots.data.length === 0 ? (
          <EmptyState title="Nenhuma raiz disponível" description="Monte um volume de mídia no Docker Compose e reinicie o servidor." />
        ) : (
          <div className="flex flex-col gap-4">
            {roots.data.map((root) => (
              <Card key={root.path}>
                {row(root)}
                {root.subdirectories.length > 0 && (
                  <ul className="max-h-80 divide-y divide-line overflow-y-auto border-t border-line pl-4">
                    {root.subdirectories.map((entry) => (
                      <li key={entry.path}>{row(entry)}</li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      {adding && <AddLocationDialog entry={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}
