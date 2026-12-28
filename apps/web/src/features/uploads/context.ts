import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Transfer } from './logic';
import type { UploadManager } from './manager';

export interface UploadApi {
  manager: UploadManager;
  openSend: () => void;
  openCenter: () => void;
}

export const UploadContext = createContext<UploadApi | null>(null);

export function useUploads(): UploadApi {
  const context = useContext(UploadContext);
  if (!context) throw new Error('useUploads requer UploadProvider');
  return context;
}

/** O seletor deve devolver um valor estável (primitivo ou a própria lista). */
export function useTransfers<T>(selector: (items: Transfer[]) => T): T {
  const { manager } = useUploads();
  return useSyncExternalStore(manager.subscribe, () => selector(manager.getItems()));
}
