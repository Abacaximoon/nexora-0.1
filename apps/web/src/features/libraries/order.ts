import { useSyncExternalStore } from 'react';
import { useToast } from '@/components/ui/toast';
import { useSession } from '@/features/auth/session';

/** A API não guarda ordem de bibliotecas: ela vale para este navegador e usuário. */
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key) ?? '[]';
  } catch {
    return '[]';
  }
};

function parse(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function useLibraryOrder() {
  const toast = useToast();
  const key = `nexora.library-order.${useSession().data?.id ?? ''}`;
  const raw = useSyncExternalStore(subscribe, () => read(key));
  const setOrder = (ids: string[]) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(ids));
    } catch {
      toast.error('Não foi possível salvar a ordem', 'O navegador bloqueou o armazenamento local.');
      return;
    }
    listeners.forEach((listener) => listener());
  };
  return [parse(raw), setOrder] as const;
}
