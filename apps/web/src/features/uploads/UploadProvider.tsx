import { useQueryClient } from '@tanstack/react-query';
import { UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useToast } from '@/components/ui/toast';
import { adminKeys } from '@/features/admin/queries';
import { sessionKey, useCan, useCurrentUser } from '@/features/auth/session';
import { invalidateCatalog } from '@/features/media/queries';
import { UploadContext, type UploadApi } from './context';
import { addToSelection, collectDrop, FORMAT_NAMES, type Candidate, type Selection } from './files';
import { isActivity } from './logic';
import { UploadManager } from './manager';
import { SendDialog } from './SendDialog';
import { TransferCenter } from './TransferCenter';

const EMPTY: Selection = { files: [], unsupported: 0 };

/** Montado acima do AppShell e do player: os envios sobrevivem à navegação e param no logout. */
export function UploadProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  // A key garante que um usuário nunca herde a fila de outro.
  return <Session key={user.id} userId={user.id}>{children}</Session>;
}

function Session({ userId, children }: { userId: string; children: ReactNode }) {
  const [manager] = useState(() => new UploadManager(userId));
  const client = useQueryClient();
  const toast = useToast();
  const can = useCan();
  const canUpload = can('media.upload');
  const immersive = useLocation().pathname.startsWith('/watch/');

  const [selection, setSelection] = useState<Selection | null>(null);
  const [centerOpen, setCenterOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const add = useCallback(
    (files: Candidate[], unreadable = 0) => {
      setSelection((current) => addToSelection(current ?? EMPTY, files));
      if (unreadable) toast.error('Alguns itens não puderam ser lidos', `${unreadable} ignorado(s).`);
    },
    [toast],
  );

  useEffect(() => {
    let invalidation: number | undefined;
    // Vários envios podem terminar juntos: uma única rodada de atualização.
    const refreshViews = () => {
      invalidation ??= window.setTimeout(() => {
        invalidation = undefined;
        void invalidateCatalog(client);
        for (const queryKey of [['inbox'], adminKeys.overview, ['admin', 'jobs']]) {
          void client.invalidateQueries({ queryKey });
        }
      }, 300);
    };
    manager.setEvents({
      onOutcome: (item) => {
        // Envios alheios (visíveis ao Administrator) atualizam as listas sem notificar.
        if (item.owned) {
          if (item.phase === 'completed') toast.success('Mídia disponível na biblioteca', item.name);
          else if (item.phase === 'awaiting') toast.success('Enviado para a Caixa de entrada', item.name);
          else if (item.phase === 'failed') toast.error(`Falha em ${item.name}`, item.error);
        }
        refreshViews();
      },
      onUnauthorized: () => client.setQueryData(sessionKey, null),
    });
    return () => window.clearTimeout(invalidation);
  }, [manager, client, toast]);

  useEffect(() => {
    // Falha aqui não incomoda: a central mostra o erro e permite tentar de novo.
    if (canUpload) void manager.refresh().catch(() => undefined);
    return () => manager.dispose();
  }, [manager, canUpload]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (manager.hasPendingBytes()) event.preventDefault();
    };
    const online = () => {
      // A conexão voltou: consulta já o que ficou em processamento.
      if (canUpload) void manager.refresh().catch(() => undefined);
      for (const item of manager.getItems()) {
        if (item.phase === 'failed' && item.failure === 'network' && item.hasFile) void manager.retry(item.key);
      }
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', online);
    };
  }, [manager, canUpload]);

  const acceptDrop = canUpload && !immersive;
  const depth = useRef(0);
  useEffect(() => {
    let internal = false;
    let cancelled = false;
    let watchdog: number | undefined;
    const isFileDrag = (event: DragEvent) =>
      !internal && Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const reset = () => {
      depth.current = 0;
      window.clearTimeout(watchdog);
      setDragging(false);
    };
    // Caso o navegador não entregue o último `dragleave`.
    const arm = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(reset, 1500);
    };

    const dragStart = () => (internal = true);
    const dragEnd = () => (internal = false);
    const dragEnter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (depth.current === 0) cancelled = false;
      depth.current += 1;
      if (acceptDrop && !cancelled) setDragging(true);
      arm();
    };
    const dragOver = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      // Sem isto o navegador abriria o arquivo e derrubaria os envios.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = acceptDrop && !cancelled ? 'copy' : 'none';
      arm();
    };
    const dragLeave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) reset();
    };
    const drop = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      const ignore = cancelled || !acceptDrop;
      reset();
      if (ignore || !event.dataTransfer) return;
      void collectDrop(event.dataTransfer).then(({ files, unreadable }) => add(files, unreadable));
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || depth.current === 0) return;
      cancelled = true;
      setDragging(false);
    };

    const listeners = {
      dragstart: dragStart,
      dragend: dragEnd,
      dragenter: dragEnter,
      dragover: dragOver,
      dragleave: dragLeave,
      drop,
      keydown: keyDown,
    } as unknown as Record<string, EventListener>;
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener);
      reset();
    };
  }, [acceptDrop, add]);

  const api = useMemo<UploadApi>(
    () => ({
      manager,
      openSend: () => setSelection((current) => current ?? EMPTY),
      openCenter: () => setCenterOpen(true),
    }),
    [manager],
  );

  return (
    <UploadContext.Provider value={api}>
      {children}
      {canUpload && !immersive && (
        <>
          {selection && (
            <SendDialog
              selection={selection}
              onAdd={add}
              onRemove={(index) =>
                setSelection((current) => current && { ...current, files: current.files.filter((_, i) => i !== index) })
              }
              onClose={() => setSelection(null)}
              onStarted={() => {
                setSelection(null);
                // Só abre a central quando há algo para acompanhar.
                if (manager.getItems().some((item) => isActivity(item.phase))) setCenterOpen(true);
              }}
            />
          )}
          <TransferCenter open={centerOpen} onOpenChange={setCenterOpen} />
        </>
      )}
      {dragging && (
        <div role="status" className="pointer-events-none fixed inset-0 z-80 flex items-center justify-center bg-black/80 p-4">
          <div className="flex w-full max-w-lg flex-col items-center gap-3 rounded-xl border-2 border-dashed border-brand bg-bg-soft px-6 py-12 text-center">
            <UploadCloud aria-hidden className="size-12 text-brand" />
            <p className="font-display text-2xl font-bold">Solte para enviar</p>
            <p className="text-sm text-muted">
              Apenas vídeos suportados serão aceitos ({FORMAT_NAMES}). Esc cancela.
            </p>
          </div>
        </div>
      )}
    </UploadContext.Provider>
  );
}
