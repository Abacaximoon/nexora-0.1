import { useSyncExternalStore } from 'react';

/** Escolha feita no assistente, antes de existir conta; depois vale a do perfil. */
const KEY = 'nexora.reduceMotion';
const listeners = new Set<() => void>();
let memory = false;

function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'true';
  } catch {
    return memory;
  }
}

export function setDeviceReduceMotion(value: boolean) {
  memory = value;
  try {
    window.localStorage.setItem(KEY, String(value));
  } catch {
    // armazenamento bloqueado: vale só nesta sessão
  }
  listeners.forEach((listener) => listener());
}

/** Lê e limpa a escolha do assistente. */
export function takeDeviceReduceMotion(): boolean {
  const value = read();
  if (value) setDeviceReduceMotion(false);
  return value;
}

export function useDeviceReduceMotion(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, read);
}
