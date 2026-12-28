import { useEffect, useState } from 'react';

export interface PlayerPrefs {
  volume: number;
  muted: boolean;
  autoplayNext: boolean;
  cueSize: 'sm' | 'md' | 'lg';
  cueColor: 'white' | 'yellow';
  cueBackground: 'dark' | 'none';
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function oneOf<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function load(): PlayerPrefs {
  const volume = Number(read('nexora.player.volume') ?? 1);
  return {
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1,
    muted: read('nexora.player.muted') === 'true',
    autoplayNext: read('nexora.autoplayNext') !== 'desativado',
    cueSize: oneOf(read('nexora.player.cueSize'), ['sm', 'md', 'lg'], 'md'),
    cueColor: oneOf(read('nexora.player.cueColor'), ['white', 'yellow'], 'white'),
    cueBackground: oneOf(read('nexora.player.cueBackground'), ['dark', 'none'], 'dark'),
  };
}

export function usePlayerPrefs() {
  const [prefs, setPrefs] = useState(load);
  useEffect(() => {
    const entries: [string, string][] = [
      ['nexora.player.volume', String(prefs.volume)],
      ['nexora.player.muted', String(prefs.muted)],
      ['nexora.autoplayNext', prefs.autoplayNext ? 'ativado' : 'desativado'],
      ['nexora.player.cueSize', prefs.cueSize],
      ['nexora.player.cueColor', prefs.cueColor],
      ['nexora.player.cueBackground', prefs.cueBackground],
    ];
    try {
      for (const [key, value] of entries) window.localStorage.setItem(key, value);
    } catch {
      // armazenamento bloqueado: vale só nesta sessão
    }
  }, [prefs]);
  const update = (patch: Partial<PlayerPrefs>) => setPrefs((current) => ({ ...current, ...patch }));
  return [prefs, update] as const;
}
