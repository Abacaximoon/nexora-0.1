import { useQueryClient } from '@tanstack/react-query';
import { UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useLocation, useMatch } from 'react-router-dom';
import { useToast } from '@/components/ui/toast';
import { adminKeys } from '@/features/admin/queries';
import { sessionKey, useCan, useCurrentUser } from '@/features/auth/session';
import { librariesKey, useLibraries } from '@/features/libraries/queries';
import { invalidateCatalog } from '@/features/media/queries';
import { UploadContext, type UploadApi } from './context';
import { fetchLibraries, preferredLibraryOf, resolveDestination, type LibraryLike } from './destinations';
import { ACCEPT, addToSelection, collectDrop, fromFileList, listNames, type Candidate, type Selection } from './files';
import { isActivity } from './logic';
import { UploadManager } from './manager';
import { SendDialog } from './SendDialog';
import { TransferCenter, type CenterState } from './TransferCenter';
import { useFileDrop, type DropTarget } from './useFileDrop';
import './uploads.css';

const EMPTY: Selection = { files: [], unsupported: 0 };
const supportsFolders = () => 'webkitdirectory' in HTMLInputElement.prototype;

/** Destino capturado no gesto: navegar depois não muda para onde os arquivos vão. */
type Captured = DropTarget & { routeId: string | null };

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
  const user = useCurrentUser();
  const can = useCan();
  const canUpload = can('media.upload');
  const { pathname } = useLocation();
  const immersive = pathname.startsWith('/watch/');
  const routeId = useMatch('/libraries/:id')?.params.id ?? null;
  const libraries = useLibraries().data as LibraryLike[] | undefined;
  const preferredId = preferredLibraryOf(user);

  const [manual, setManual] = useState<{ selection: Selection; libraryId: string | null } | null>(null);
  const [center, setCenter] = useState<CenterState>('closed');
  /** Muda só quando o usuário pede o painel: aí o foco vai para ele. */
  const [focusRequest, setFocusRequest] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const picking = useRef<Captured>({ explicitId: null, explicitName: null, routeId: null });

  const resolve = useCallback(
    (target: Captured, list: LibraryLike[] | null) => resolveDestination({ ...target, preferredId, libraries: list }),
    [preferredId],
  );

  const denied = useCallback((reason: string) => toast.error('Sem acesso à biblioteca de destino', reason), [toast]);

  const send = useCallback(
    async (candidates: Candidate[], target: Captured, unreadable: string[] = []) => {
      const { files, rejected = [] } = addToSelection(EMPTY, candidates);
      if (unreadable.length) toast.error('Não foi possível ler', listNames(unreadable));
      if (rejected.length) toast.error('Arquivos não enviados', listNames(rejected));
      if (!files.length) {
        if (!rejected.length && !unreadable.length) toast.error('Nenhum vídeo encontrado', 'Nada foi enviado.');
        return;
      }
      const list = await client.ensureQueryData({ queryKey: librariesKey, queryFn: fetchLibraries }).catch(() => null);
      const resolution = resolve(target, list);
      if (!resolution.ok) return denied(resolution.reason);
      if (resolution.notice) toast.error('Destino alterado', resolution.notice);
      const duplicates = manager.enqueue(files, resolution.destination);
      if (duplicates) toast.success('Arquivos já na fila', `${duplicates} não foram adicionados de novo.`);
      setCenter('open');
    },
    [client, denied, manager, resolve, toast],
  );

  const addToManual = useCallback(
    (files: Candidate[], unreadable: string[] = []) => {
      setManual((current) => current && { ...current, selection: addToSelection(current.selection, files) });
      if (unreadable.length) toast.error('Não foi possível ler', listNames(unreadable));
    },
    [toast],
  );

  const hint = useFileDrop({
    enabled: canUpload && !immersive,
    describe: (target) => {
      if (manual) return { libraryName: null, inbox: false, denied: false };
      const resolution = resolve({ ...target, routeId }, libraries ?? null);
      if (!resolution.ok) return { libraryName: null, inbox: false, denied: true };
      const { libraryId, libraryName } = resolution.destination;
      return { libraryName, inbox: !libraryId, denied: false };
    },
    onDrop: (data, target) => {
      const captured = { ...target, routeId };
      const inDialog = manual !== null;
      // `collectDrop` precisa ser chamado ainda dentro do evento.
      void collectDrop(data).then(({ files, unreadableNames }) =>
        inDialog ? addToManual(files, unreadableNames) : send(files, captured, unreadableNames),
      );
    },
  });

  const openPicker = useCallback(
    (kind: 'files' | 'folder', libraryId?: string) => {
      if (!canUpload) return;
      // Usado como `onClick` em alguns lugares: o evento não é um destino.
      const explicitId = typeof libraryId === 'string' && libraryId ? libraryId : null;
      const captured: Captured = { explicitId, explicitName: null, routeId };
      const cached = client.getQueryData<LibraryLike[]>(librariesKey);
      const early = cached && resolve(captured, cached);
      if (early && !early.ok) return denied(early.reason);
      picking.current = captured;
      // Síncrono: o seletor exige o gesto do usuário.
      (kind === 'folder' && supportsFolders() ? folderInput : fileInput).current?.click();
    },
    [canUpload, client, denied, resolve, routeId],
  );

  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files ? fromFileList(event.target.files) : [];
    // Permite escolher o mesmo arquivo outra vez.
    event.target.value = '';
    if (list.length) void send(list, picking.current);
  };

  const openCenter = useCallback(() => {
    setCenter('open');
    setFocusRequest((value) => value + 1);
  }, []);

  // O diálogo manual não acompanha a navegação: o destino sugerido era o da tela anterior.
  useEffect(() => setManual(null), [pathname]);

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
          else if (item.phase === 'duplicate') toast.error('Arquivo duplicado: nada foi adicionado', item.name);
          else if (item.phase === 'failed') toast.error(`Falha em ${item.name}`, item.error);
        }
        refreshViews();
      },
      onUnauthorized: () => client.setQueryData(sessionKey, null),
    });
    return () => window.clearTimeout(invalidation);
  }, [manager, client, toast]);

  useEffect(() => {
    // Falha aqui não incomoda: o painel mostra o erro e permite tentar de novo.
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
      manager.reconnect();
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', online);
    };
  }, [manager, canUpload]);

  const api = useMemo<UploadApi>(
    () => ({
      manager,
      openSend: () => openPicker('files'),
      openCenter,
      openFiles: (libraryId) => openPicker('files', libraryId),
      openFolder: (libraryId) => openPicker('folder', libraryId),
      openManual: (libraryId) => {
        if (!canUpload) return;
        setManual({ selection: EMPTY, libraryId: typeof libraryId === 'string' ? libraryId : routeId });
      },
    }),
    [manager, openCenter, openPicker, canUpload, routeId],
  );

  return (
    <UploadContext.Provider value={api}>
      {children}
      {canUpload && (
        <>
          <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden data-upload-picker="files" onChange={picked} />
          <input
            ref={folderInput}
            type="file"
            multiple
            hidden
            data-upload-picker="folder"
            onChange={picked}
            {...{ webkitdirectory: '' }}
          />
        </>
      )}
      {canUpload && !immersive && (
        <>
          {manual && (
            <SendDialog
              selection={manual.selection}
              initialLibraryId={manual.libraryId}
              onAdd={addToManual}
              onRemove={(index) =>
                setManual(
                  (current) =>
                    current && {
                      ...current,
                      selection: { ...current.selection, files: current.selection.files.filter((_, i) => i !== index) },
                    },
                )
              }
              onClose={() => setManual(null)}
              onStarted={() => {
                setManual(null);
                if (manager.getItems().some((item) => isActivity(item.phase))) setCenter('open');
              }}
            />
          )}
          {center !== 'closed' && <TransferCenter state={center} onStateChange={setCenter} focusRequest={focusRequest} />}
        </>
      )}
      {hint && (
        <div role="status" className="upload-drop-hint" data-denied={hint.denied || undefined}>
          <UploadCloud aria-hidden className="size-6 shrink-0" />
          <span className="min-w-0">
            <span className="block font-semibold break-words">
              {manual
                ? 'Solte para adicionar à seleção'
                : hint.denied
                  ? 'Você não tem acesso a esta biblioteca'
                  : hint.inbox
                    ? 'Solte para enviar à Caixa de entrada'
                    : `Solte para adicionar à biblioteca${hint.libraryName ? ` ${hint.libraryName}` : ''}`}
            </span>
            {hint.count > 0 && (
              <span className="block text-xs text-muted">
                {hint.count} {hint.count === 1 ? 'item' : 'itens'}
              </span>
            )}
          </span>
        </div>
      )}
    </UploadContext.Provider>
  );
}
