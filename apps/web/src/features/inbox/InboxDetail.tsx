import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/display';
import { Checkbox, Field, Input, Textarea } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useLibraries } from '@/features/libraries/queries';
import { apiFetch } from '@/lib/api';
import { formatBytes, formatDate, formatDuration } from '@/lib/format';
import { getErrorMessage } from '@/lib/utils';
import {
  STATUS_META,
  commitPayload,
  formFrom,
  isOpen,
  patchPayload,
  technicalRows,
  validate,
  type FormErrors,
  type InboxForm,
  type InboxItem,
} from './logic';
import { invalidateInbox } from './queries';

function Preview({ item }: { item: InboxItem }) {
  const [failed, setFailed] = useState(false);
  if (!item.previewAvailable) {
    return <p className="text-sm text-muted">Pré-visualização indisponível para este item.</p>;
  }
  if (failed) {
    return (
      <Notice tone="warning">
        Este navegador não conseguiu reproduzir o arquivo (formato ou codec sem suporte, ou arquivo inacessível). Os dados
        ainda podem ser revisados e importados.
      </Notice>
    );
  }
  return (
    <video
      controls
      preload="metadata"
      src={`/api/inbox/${item.id}/stream`}
      aria-label={`Pré-visualização de ${item.fileName}`}
      className="aspect-video w-full rounded-lg bg-black"
      onError={() => setFailed(true)}
    />
  );
}

export function InboxDetail({ item, onIgnored }: { item: InboxItem; onIgnored: () => void }) {
  const status = STATUS_META[item.status];
  const rows: [string, string][] = [
    ['Tamanho', formatBytes(item.bytes)],
    ['Origem', item.source === 'UPLOAD' ? 'Upload' : 'Disco'],
    ['Adicionado em', formatDate(item.createdAt)],
    ...(item.suggestion?.probe?.durationSeconds
      ? ([['Duração', formatDuration(item.suggestion.probe.durationSeconds)]] as [string, string][])
      : []),
    ...technicalRows(item),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold break-all">{item.fileName}</h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {item.suggestion?.conflict === 'DUPLICATE' && <Badge tone="warning">Possível duplicata</Badge>}
        </div>
        {item.relativePath !== item.fileName && <p className="mt-1 text-xs break-all text-muted">{item.relativePath}</p>}
      </div>
      {item.error && <Notice tone="warning">{item.error}</Notice>}
      {isOpen(item.status) && <Preview key={item.id} item={item} />}
      <dl className="divide-y divide-line text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="flex flex-wrap justify-between gap-2 py-1.5">
            <dt className="text-muted">{term}</dt>
            <dd className="min-w-0 text-right break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {!isOpen(item.status) ? (
        <Notice>
          {item.status === 'IMPORTED'
            ? 'Este item já foi importado. Ele é somente leitura.'
            : 'Este item foi ignorado. Nada foi excluído definitivamente.'}
          {item.status === 'IMPORTED' && item.mediaItemId && (
            <span className="mt-2 block">
              <Link to={`/media/${item.mediaItemId}`} className={buttonClass('primary', 'sm')}>
                Abrir mídia
              </Link>
            </span>
          )}
          {item.canRestore && <RestoreButton item={item} />}
        </Notice>
      ) : item.canEdit || item.canDecide ? (
        <EditForm key={`${item.id}:${item.updatedAt}`} item={item} onIgnored={onIgnored} />
      ) : (
        <Notice>Você pode consultar este item, mas não tem permissão para alterá-lo.</Notice>
      )}
    </div>
  );
}

function RestoreButton({ item }: { item: InboxItem }) {
  const client = useQueryClient();
  const toast = useToast();
  const restore = useMutation({
    mutationFn: () => apiFetch<InboxItem>(`/api/inbox/${item.id}/restore`, { method: 'POST' }),
    onSuccess: async (restored) => {
      client.setQueryData(['inbox', 'item', item.id], restored);
      toast.success('Item restaurado', item.fileName);
      await invalidateInbox(client);
    },
    onError: (error) => {
      toast.error('Não foi possível restaurar', getErrorMessage(error));
      void client.invalidateQueries({ queryKey: ['inbox'] });
    },
  });
  return (
    <span className="mt-2 block">
      <Button variant="primary" size="sm" loading={restore.isPending} onClick={() => restore.mutate()}>
        Restaurar item
      </Button>
    </span>
  );
}

function EditForm({ item, onIgnored }: { item: InboxItem; onIgnored: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const libraries = useLibraries();
  const [form, setForm] = useState(() => formFrom(item));
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirming, setConfirming] = useState(false);
  const refetchTimers = useRef<number[]>([]);
  useEffect(() => () => refetchTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

  const libraryId = form.libraryId || libraries.data?.[0]?.id || '';
  const values = { ...form, libraryId };
  const series = form.type === 'SERIES';
  const path = `/api/inbox/${item.id}`;

  const set = <K extends keyof InboxForm>(key: K, value: InboxForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const save = useMutation({
    mutationFn: () => apiFetch<InboxItem>(path, { method: 'PATCH', body: patchPayload(values) }),
    onSuccess: async () => {
      toast.success('Alterações salvas');
      await client.invalidateQueries({ queryKey: ['inbox'] });
    },
  });
  const reprocess = useMutation({
    mutationFn: () => apiFetch<{ jobId: string; status: string }>(`${path}/reprocess`, { method: 'POST' }),
    onSuccess: ({ jobId }) => {
      toast.success('Reprocessamento solicitado', `Tarefa ${jobId}`);
      void client.invalidateQueries({ queryKey: ['admin', 'jobs'] });
      // O worker leva alguns instantes para atualizar a sugestão.
      refetchTimers.current = [2000, 6000].map((delay) =>
        window.setTimeout(() => void client.invalidateQueries({ queryKey: ['inbox'] }), delay),
      );
    },
  });
  const commit = useMutation({
    mutationFn: () =>
      apiFetch<{ mediaItemId: string }>(`${path}/commit`, { method: 'POST', body: commitPayload(values) }),
    onSuccess: async () => {
      toast.success('Salvo na biblioteca', item.fileName);
      await invalidateInbox(client);
    },
    // Um 409 pode significar que o item mudou no servidor.
    onError: () => void client.invalidateQueries({ queryKey: ['inbox'] }),
  });
  const ignore = useMutation({
    mutationFn: () => apiFetch<void>(`${path}/ignore`, { method: 'POST' }),
    onSuccess: async () => {
      setConfirming(false);
      toast.success('Item ignorado', 'O arquivo não foi excluído definitivamente.');
      onIgnored();
      await invalidateInbox(client);
    },
    onError: (error) => {
      setConfirming(false);
      toast.error('Não foi possível ignorar', getErrorMessage(error));
    },
  });

  const busy = save.isPending || commit.isPending || ignore.isPending || reprocess.isPending;
  const failure = commit.error ?? save.error ?? reprocess.error;

  const run = (action: 'save' | 'commit') => {
    const found = validate(values, action);
    setErrors(found);
    save.reset();
    commit.reset();
    reprocess.reset();
    if (Object.values(found).some(Boolean)) return;
    (action === 'save' ? save : commit).mutate();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) run(item.canDecide ? 'commit' : 'save');
  };

  const numeric = (name: 'year' | 'season' | 'episode' | 'absolute', label: string) => (
    <Field label={label} error={errors[name]}>
      {(control) => (
        <Input {...control} inputMode="numeric" value={form[name]} onChange={(event) => set(name, event.target.value)} />
      )}
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 border-t border-line pt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo">
          {(control) => (
            <Select
              {...control}
              value={form.type}
              onChange={(value) => set('type', value === 'SERIES' ? 'SERIES' : 'MOVIE')}
              options={[
                { value: 'MOVIE', label: 'Filme' },
                { value: 'SERIES', label: 'Série' },
              ]}
            />
          )}
        </Field>
        <Field label="Biblioteca de destino" error={errors.libraryId}>
          {(control) => (
            <Select
              {...control}
              value={libraryId}
              onChange={(value) => set('libraryId', value)}
              placeholder={libraries.data?.length === 0 ? 'Nenhuma biblioteca disponível' : 'Selecione'}
              options={(libraries.data ?? []).map((library) => ({ value: library.id, label: library.name }))}
            />
          )}
        </Field>
      </div>
      <Field label="Título" error={errors.title}>
        {(control) => <Input {...control} maxLength={200} value={form.title} onChange={(event) => set('title', event.target.value)} />}
      </Field>
      <Field label="Título original">
        {(control) => (
          <Input {...control} maxLength={200} value={form.originalTitle} onChange={(event) => set('originalTitle', event.target.value)} />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-4">
        {numeric('year', 'Ano')}
        {series && numeric('season', 'Temporada')}
        {series && numeric('episode', 'Episódio')}
        {series && numeric('absolute', 'Número absoluto')}
      </div>
      <Field label="Sinopse">
        {(control) => (
          <Textarea {...control} maxLength={5000} value={form.overview} onChange={(event) => set('overview', event.target.value)} />
        )}
      </Field>

      {item.canDecide && (
        <>
          <div>
            <Checkbox
              checked={form.organize}
              onChange={(value) => set('organize', value)}
              label="Organizar em pasta e nome padrão"
              description={
                item.source === 'STORAGE'
                  ? 'Este arquivo já está no disco e, por padrão, é preservado onde está.'
                  : 'Arquivos enviados vão para a pasta da biblioteca com nome padronizado.'
              }
            />
            {form.organize && (
              <Checkbox
                checked={form.keepOriginalName}
                onChange={(value) => set('keepOriginalName', value)}
                label="Manter nome original do arquivo"
              />
            )}
          </div>
          <Field label="Rótulo da versão" hint="Opcional. Ex.: 1080p">
            {(control) => (
              <Input {...control} maxLength={60} value={form.versionLabel} onChange={(event) => set('versionLabel', event.target.value)} />
            )}
          </Field>
        </>
      )}

      {!item.canDecide && (
        <Notice>
          Você pode corrigir os dados e reprocessar. Salvar na biblioteca ou ignorar depende de um revisor com permissão
          de edição de metadados e acesso à biblioteca do item.
        </Notice>
      )}

      {failure && <Notice tone="danger">{getErrorMessage(failure)}</Notice>}
      {Object.values(errors).some(Boolean) && <Notice tone="danger">Revise os campos destacados.</Notice>}

      <div className="flex flex-wrap gap-2">
        {item.canDecide && (
          <Button type="submit" variant="primary" loading={commit.isPending} disabled={busy}>
            Salvar na biblioteca
          </Button>
        )}
        {item.canEdit && (
          <>
            <Button loading={save.isPending} disabled={busy} onClick={() => run('save')}>
              Salvar alterações
            </Button>
            <Button loading={reprocess.isPending} disabled={busy} onClick={() => reprocess.mutate()}>
              Reprocessar
            </Button>
          </>
        )}
        {item.canDecide && (
          <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>
            Ignorar / mover para lixeira
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Ignorar este item?"
        description="Ele sai da fila de pendências. Nada é excluído definitivamente: arquivos enviados vão para a lixeira do servidor e arquivos de disco permanecem onde estão."
        confirmLabel="Ignorar item"
        loading={ignore.isPending}
        onConfirm={() => ignore.mutate()}
      />
    </form>
  );
}
