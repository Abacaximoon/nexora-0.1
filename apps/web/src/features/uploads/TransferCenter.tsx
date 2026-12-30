import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, IconButton, buttonClass } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, Progress, type Tone } from '@/components/ui/display';
import { Field } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { useCan } from '@/features/auth/session';
import { formatBytes, formatDuration, formatSpeed } from '@/lib/format';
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
  duplicate: 'warning',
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
  duplicate: 7,
  ignored: 8,
  cancelled: 9,
};

interface RowProps {
  item: Transfer;
  onReselect: (key: string) => void;
  onCancel: (item: Transfer) => void;
  onNavigate: () => void;
}

/** Telas em que o teclado virtual ou o toque disputam espaço com o painel. */
const COMPACT = '(max-width: 767px), (pointer: coarse)';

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
      {item.error && phase !== 'completed' && <p className="text-xs break-words text-danger-text">{item.error}</p>}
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
        {(phase === 'completed' || phase === 'duplicate') && item.libraryId && can('library.view') && (
          <Link to={`/libraries/${item.libraryId}`} onClick={onNavigate} className={buttonClass('ghost', 'sm')}>
            Ver biblioteca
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

export type CenterState = 'open' | 'minimized' | 'closed';

const subscribeNetwork = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

/** Painel flutuante e não modal: a navegação continua disponível enquanto os envios andam. */
export function TransferCenter({
  state,
  onStateChange,
  focusRequest,
}: {
  state: Exclude<CenterState, 'closed'>;
  onStateChange: (state: CenterState) => void;
  focusRequest: number;
}) {
  const { manager, openFiles, openFolder, openManual } = useUploads();
  const toast = useToast();
  const items = useTransfers((list) => list);
  const pollFailing = useSyncExternalStore(manager.subscribe, manager.getPollFailing);
  const concurrency = useSyncExternalStore(manager.subscribe, manager.getConcurrency);
  const offline = useSyncExternalStore(subscribeNetwork, () => navigator.onLine === false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Transfer | null>(null);
  const [cancellingAll, setCancellingAll] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const open = state === 'open';

  const load = useCallback(() => {
    setLoadError(null);
    manager.refresh().catch((error: unknown) => setLoadError(getErrorMessage(error)));
  }, [manager]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!focusRequest) return;
    if (document.activeElement instanceof HTMLElement && !panel.current?.contains(document.activeElement)) {
      opener.current = document.activeElement;
    }
    panel.current?.focus();
  }, [focusRequest]);

  // O painel nunca fica por cima do que acabou de receber foco.
  useEffect(() => {
    if (!open) return;
    const onFocus = (event: FocusEvent) => {
      const node = event.target;
      const own = panel.current;
      // Listas e diálogos abertos a partir do painel vivem fora dele.
      if (!own || !(node instanceof HTMLElement) || own.contains(node)) return;
      if (node.closest('[role="dialog"], [role="alertdialog"], [role="listbox"]')) return;
      const typing = node.matches('input:not([type="checkbox"], [type="radio"]), textarea, [contenteditable="true"]');
      const a = own.getBoundingClientRect();
      const b = node.getBoundingClientRect();
      const covered = b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
      if (covered || (typing && window.matchMedia?.(COMPACT).matches)) onStateChange('minimized');
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [open, onStateChange]);

  // Informa a altura para o CSS reservar espaço de rolagem.
  useEffect(() => {
    const own = panel.current;
    if (!own || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--upload-panel-height', `${own.offsetHeight}px`));
    observer.observe(own);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--upload-panel-height');
    };
  }, []);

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
  // Em tela pequena, sai da frente da página aberta.
  const navigated = useCallback(() => {
    if (window.matchMedia?.(COMPACT).matches) onStateChange('minimized');
  }, [onStateChange]);

  const close = () => {
    const back = opener.current;
    onStateChange('closed');
    if (back?.isConnected) back.focus();
  };

  const sorted = [...items].sort((a, b) => ORDER[a.phase] - ORDER[b.phase]);
  const overall = overallProgress(items);
  const count = (phase: Phase) => items.filter((item) => item.phase === phase).length;
  const pending = items.filter((item) => !isFinished(item.phase) && item.phase !== 'failed').length;
  const speed = items.reduce((sum, item) => sum + (item.phase === 'uploading' ? item.speed : 0), 0);
  const remaining = items.reduce(
    (sum, item) => sum + (item.phase === 'uploading' || item.phase === 'queued' ? item.size - item.sent : 0),
    0,
  );
  const eta = etaSeconds(remaining, speed);
  const owned = items.filter((item) => item.owned);
  const canPause = owned.some((item) => item.phase === 'uploading' || item.phase === 'queued');
  const canResume = owned.some((item) => item.phase === 'paused' && item.hasFile);
  const cancellable = owned.filter((item) => actionsFor(item).cancel && item.phase !== 'failed').length;
  const details = (
    [
      ['uploading', 'enviando'],
      ['queued', 'na fila'],
      ['processing', 'processando'],
      ['failed', 'com falha'],
    ] as const
  )
    .filter(([phase]) => count(phase) > 0)
    .map(([phase, label]) => `${count(phase)} ${label}`)
    .join(', ');
  const summary = `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}`;

  return (
    <>
      <section
        ref={panel}
        role="dialog"
        aria-modal="false"
        aria-labelledby="upload-panel-title"
        tabIndex={-1}
        className="ui-upload-panel ui-transfer bg-bg-soft"
        data-state={state}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          if (open) onStateChange('minimized');
          else close();
        }}
      >
        <div className="flex items-center gap-1 py-1 pr-1 pl-4">
          <div className="min-w-0 flex-1">
            <h2 id="upload-panel-title" className="font-display text-base font-semibold">
              Transferências
            </h2>
            {!open && (
              <p className="truncate text-xs text-muted tabular-nums">
                {summary}
                {overall.total > 0 && ` · ${overall.percent}%`}
                {count('failed') > 0 && ` · ${count('failed')} com falha`}
              </p>
            )}
          </div>
          <IconButton
            label={open ? 'Minimizar transferências' : 'Expandir transferências'}
            tooltip={false}
            aria-expanded={open}
            onClick={() => onStateChange(open ? 'minimized' : 'open')}
          >
            {open ? <ChevronDown aria-hidden className="size-5" /> : <ChevronUp aria-hidden className="size-5" />}
          </IconButton>
          <IconButton label="Fechar transferências" tooltip={false} onClick={close}>
            <X aria-hidden className="size-5" />
          </IconButton>
        </div>
        {!open && overall.total > 0 && <Progress value={overall.percent} label="Progresso geral" />}

        <input ref={input} type="file" accept={ACCEPT} hidden onChange={picked} />

        {open && (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-4 pb-4">
            <div className="flex flex-col gap-2 border-b border-line py-3">
              {overall.total > 0 && (
                <>
                  <Progress value={overall.percent} label="Progresso geral" />
                  <p className="text-xs text-muted tabular-nums">
                    {overall.percent}% · {formatBytes(overall.sent)} de {formatBytes(overall.total)}
                    {speed > 0 && ` · ${formatSpeed(speed)}`}
                    {eta !== null && ` · faltam ${formatDuration(eta)}`}
                  </p>
                </>
              )}
              <p role="status" className="text-xs text-muted">
                {details || 'Nada em andamento'}
              </p>
              <div className="flex flex-wrap gap-2">
                {canPause && (
                  <Button size="sm" onClick={() => manager.pauseAll()}>
                    Pausar todos
                  </Button>
                )}
                {canResume && (
                  <Button size="sm" onClick={() => manager.resumeAll()}>
                    Continuar todos
                  </Button>
                )}
                {cancellable > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setCancellingAll(true)}>
                    Cancelar todos
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!items.some((item) => isFinished(item.phase))}
                  onClick={() => manager.clearFinished()}
                >
                  Limpar concluídos
                </Button>
              </div>
            </div>

            {offline && (
              <div className="mt-3">
                <Notice tone="warning">Sem conexão. Os envios continuam de onde pararam quando a rede voltar.</Notice>
              </div>
            )}
            {loadError && !offline && (
              <div className="mt-3 flex flex-col items-start gap-2">
                <Notice tone="danger">Não foi possível consultar o servidor. {loadError}</Notice>
                <Button size="sm" onClick={load}>
                  Tentar novamente
                </Button>
              </div>
            )}
            {pollFailing && !loadError && !offline && (
              <div className="mt-3">
                <Notice tone="warning">
                  Sem contato com o servidor para acompanhar o processamento. Novas tentativas continuam automaticamente.
                </Notice>
              </div>
            )}
            {sorted.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">Nenhuma transferência.</p>
            ) : (
              <ul className="divide-y divide-line">
                {sorted.map((item) => (
                  <Row key={item.key} item={item} onReselect={reselect} onCancel={askCancel} onNavigate={navigated} />
                ))}
              </ul>
            )}
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={() => openFiles()}>
                  Enviar arquivos
                </Button>
                <Button size="sm" onClick={() => openFolder()}>
                  Enviar pasta
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openManual()}>
                  Envio manual
                </Button>
              </div>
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
          </div>
        )}
      </section>

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(next) => !next && setCancelling(null)}
        title="Cancelar envio?"
        description={`Os dados já enviados de “${cancelling?.name ?? ''}” serão descartados.`}
        confirmLabel="Cancelar envio"
        onConfirm={() => {
          if (cancelling) cancel(cancelling);
          setCancelling(null);
        }}
      />
      <ConfirmDialog
        open={cancellingAll}
        onOpenChange={setCancellingAll}
        title="Cancelar todos os envios?"
        description={`${cancellable} ${cancellable === 1 ? 'envio incompleto será cancelado' : 'envios incompletos serão cancelados'} e os dados já enviados, descartados.`}
        confirmLabel="Cancelar todos"
        onConfirm={() => {
          setCancellingAll(false);
          void manager.cancelAll().then((failed) => {
            if (failed) toast.error('Alguns envios não foram cancelados', `${failed} seguem pausados.`);
          });
        }}
      />
    </>
  );
}
