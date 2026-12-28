import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, Progress, type Tone } from '@/components/ui/display';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useCan } from '@/features/auth/session';
import { formatBytes, formatDuration, formatSpeed } from '@/lib/format';
import { useReturnFocus } from '@/lib/hooks';
import { getErrorMessage } from '@/lib/utils';
import { useTransfers, useUploads } from './context';
import { ACCEPT } from './files';
import { actionsFor, etaSeconds, isFinished, overallProgress, percentOf, statusLabel, type Phase, type Transfer } from './logic';

const TONES: Record<Phase, Tone> = {
  queued: 'neutral',
  uploading: 'info',
  paused: 'warning',
  processing: 'info',
  completed: 'success',
  awaiting: 'warning',
  ignored: 'neutral',
  failed: 'danger',
  cancelled: 'neutral',
};

const ORDER: Record<Phase, number> = {
  uploading: 0,
  processing: 1,
  queued: 2,
  paused: 3,
  failed: 4,
  awaiting: 5,
  completed: 6,
  ignored: 7,
  cancelled: 8,
};

interface RowProps {
  item: Transfer;
  onReselect: (key: string) => void;
  onCancel: (item: Transfer) => void;
  onNavigate: () => void;
}

const Row = memo(function Row({ item, onReselect, onCancel, onNavigate }: RowProps) {
  const { manager } = useUploads();
  const toast = useToast();
  const can = useCan();
  const [retrying, setRetrying] = useState(false);
  const { key, phase } = item;
  const percent = percentOf(item);
  const eta = etaSeconds(item.size - item.sent, item.speed);
  const actions = actionsFor(item);
  const destination = `${item.libraryName ?? (item.libraryId ? 'Biblioteca' : 'Sem biblioteca')} · ${
    item.mode === 'auto' ? 'organizar automaticamente' : 'Caixa de entrada'
  }`;

  const retry = () => {
    setRetrying(true);
    manager
      .retry(key)
      .catch((error: unknown) => toast.error('Não foi possível tentar novamente', getErrorMessage(error)))
      .finally(() => setRetrying(false));
  };

  return (
    <li className="ui-transfer-row flex flex-col gap-2 py-3" data-phase={phase}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-medium break-all">{item.name}</p>
        <Badge tone={TONES[phase]}>{statusLabel(item)}</Badge>
      </div>
      <p className="text-xs break-words text-muted">
        {formatBytes(item.size)} · {destination}
        {!item.owned && ' · Enviado por outro usuário'}
        {item.relativePath && <span className="block break-all">{item.relativePath}</span>}
      </p>
      {!isFinished(phase) && phase !== 'processing' && (
        <Progress value={percent} label={`Envio de ${item.name}`} tone={phase === 'failed' ? 'danger' : phase === 'paused' ? 'warning' : 'info'} />
      )}
      {(phase === 'uploading' || phase === 'paused') && (
        <p className="text-xs text-muted tabular-nums">
          {percent}% · {formatBytes(item.sent)} de {formatBytes(item.size)}
          {phase === 'uploading' && item.speed > 0 && ` · ${formatSpeed(item.speed)}`}
          {phase === 'uploading' && eta !== null && ` · faltam ${formatDuration(eta)}`}
        </p>
      )}
      {item.error && phase !== 'completed' && <p className="text-xs break-words text-[#ff8a98]">{item.error}</p>}
      {actions.reselect && (
        <p className="text-xs text-muted">
          O navegador não guarda arquivos entre recarregamentos: selecione o mesmo arquivo para retomar.
          {!item.local && ' Este envio foi iniciado em outro navegador.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {actions.media && can('library.view') && (
          <Link to={`/media/${actions.media}`} onClick={onNavigate} className={buttonClass('secondary', 'sm')}>
            Abrir
          </Link>
        )}
        {actions.inbox && can('library.view') && (
          <Link to={actions.inbox} onClick={onNavigate} className={buttonClass('secondary', 'sm')}>
            {phase === 'ignored' ? 'Ver item ignorado' : 'Abrir na Caixa de entrada'}
          </Link>
        )}
        {actions.pause && (
          <Button size="sm" onClick={() => manager.pause(key)}>
            Pausar
          </Button>
        )}
        {actions.reselect && (
          <Button size="sm" variant="primary" onClick={() => onReselect(key)}>
            Retomar (escolher arquivo)
          </Button>
        )}
        {actions.resume && (
          <Button size="sm" variant="primary" onClick={() => manager.resume(key)}>
            Continuar
          </Button>
        )}
        {actions.retry && (
          <Button size="sm" loading={retrying} onClick={retry}>
            Tentar novamente
          </Button>
        )}
        {actions.cancel && (
          <Button size="sm" variant="ghost" onClick={() => onCancel(item)}>
            Cancelar
          </Button>
        )}
        {actions.remove && (
          <Button size="sm" variant="ghost" onClick={() => manager.remove([key])}>
            Remover da lista
          </Button>
        )}
      </div>
    </li>
  );
});

export function TransferCenter({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const returnFocus = useReturnFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <RadixDialog.Content
          {...returnFocus}
          aria-describedby={undefined}
          className="ui-transfer fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-xl border border-line-strong bg-bg-soft shadow-overlay sm:inset-y-0 sm:left-auto sm:max-h-none sm:w-[26rem] sm:rounded-none sm:border-y-0 sm:border-r-0"
        >
          <CenterBody onClose={() => onOpenChange(false)} />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function CenterBody({ onClose }: { onClose: () => void }) {
  const { manager, openSend } = useUploads();
  const toast = useToast();
  const items = useTransfers((list) => list);
  const pollFailing = useSyncExternalStore(manager.subscribe, manager.getPollFailing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Transfer | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    manager.refresh().catch((error: unknown) => setLoadError(getErrorMessage(error)));
  }, [manager]);
  useEffect(load, [load]);

  const reselect = useCallback((key: string) => {
    target.current = key;
    input.current?.click();
  }, []);

  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !target.current) return;
    const refusal = manager.attach(target.current, file);
    if (refusal) toast.error('Arquivo diferente', refusal);
  };

  const cancel = useCallback(
    (item: Transfer) => {
      manager.cancel(item.key).catch((error: unknown) => toast.error('Não foi possível cancelar', getErrorMessage(error)));
    },
    [manager, toast],
  );
  // Só pede confirmação quando há bytes enviados a descartar.
  const askCancel = useCallback((item: Transfer) => (item.sent > 0 ? setCancelling(item) : cancel(item)), [cancel]);

  const sorted = [...items].sort((a, b) => ORDER[a.phase] - ORDER[b.phase]);
  const overall = overallProgress(items);
  const count = (phase: Phase) => items.filter((item) => item.phase === phase).length;

  return (
    <>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
        <RadixDialog.Title className="font-display text-lg font-semibold">Transferências</RadixDialog.Title>
        <RadixDialog.Close asChild>
          <IconButton label="Fechar" tooltip={false}>
            <X aria-hidden className="size-5" />
          </IconButton>
        </RadixDialog.Close>
      </div>

      <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
        {overall.total > 0 && (
          <>
            <Progress value={overall.percent} label="Progresso geral" />
            <p className="text-xs text-muted tabular-nums">
              {overall.percent}% · {formatBytes(overall.sent)} de {formatBytes(overall.total)}
            </p>
          </>
        )}
        <p role="status" className="text-xs text-muted">
          {count('uploading')} enviando · {count('queued')} na fila · {count('processing')} processando · {count('failed')} com falha
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onClose();
              openSend();
            }}
          >
            Enviar vídeos
          </Button>
          <Button size="sm" disabled={!items.some((item) => isFinished(item.phase))} onClick={() => manager.clearFinished()}>
            Limpar concluídos
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <input ref={input} type="file" accept={ACCEPT} hidden onChange={picked} />
        {loadError && (
          <div className="mt-3 flex flex-col items-start gap-2">
            <Notice tone="danger">Não foi possível consultar o servidor. {loadError}</Notice>
            <Button size="sm" onClick={load}>
              Tentar novamente
            </Button>
          </div>
        )}
        {pollFailing && !loadError && (
          <div className="mt-3">
            <Notice tone="warning">Sem contato com o servidor para acompanhar o processamento. Novas tentativas continuam automaticamente.</Notice>
          </div>
        )}
        {sorted.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">Nenhuma transferência.</p>
        ) : (
          <ul className="divide-y divide-line">
            {sorted.map((item) => (
              <Row key={item.key} item={item} onReselect={reselect} onCancel={askCancel} onNavigate={onClose} />
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title="Cancelar envio?"
        description={`Os dados já enviados de “${cancelling?.name ?? ''}” serão descartados.`}
        confirmLabel="Cancelar envio"
        onConfirm={() => {
          if (cancelling) cancel(cancelling);
          setCancelling(null);
        }}
      />
    </>
  );
}
