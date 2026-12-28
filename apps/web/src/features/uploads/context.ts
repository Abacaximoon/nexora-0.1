import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Transfer } from './logic';
import type { UploadManager } from './manager';

export interface UploadApi {
  manager: UploadManager;
  /** Botões "Enviar": abre o seletor nativo de arquivos e envia sem confirmação. Ignora argumentos. */
  openSend: () => void;
  /** Abre (expandido) o painel de transferências. */
  openCenter: () => void;
  /** Seletor nativo de arquivos; `libraryId` é um destino explícito. */
  openFiles: (libraryId?: string) => void;
  /** Seletor nativo de pasta (arquivos, onde o navegador não escolhe pastas). */
  openFolder: (libraryId?: string) => void;
  /** Envio com revisão: diálogo que começa em "Caixa de entrada" (`mode=inbox`). */
  openManual: (libraryId?: string) => void;
}

type Essential = 'manager' | 'openSend' | 'openCenter';
/** O que um provedor substituto (testes de outras telas) precisa informar. */
type ProvidedApi = Pick<UploadApi, Essential> & Partial<Omit<UploadApi, Essential>>;

export const UploadContext = createContext<ProvidedApi | null>(null);

export function useUploads(): UploadApi {
  const context = useContext(UploadContext);
  if (!context) throw new Error('useUploads requer UploadProvider');
  // O `UploadProvider` sempre fornece tudo.
  return context as UploadApi;
}

/** O seletor deve devolver um valor estável (primitivo ou a própria lista). */
export function useTransfers<T>(selector: (items: Transfer[]) => T): T {
  const { manager } = useUploads();
  return useSyncExternalStore(manager.subscribe, () => selector(manager.getItems()));
}
