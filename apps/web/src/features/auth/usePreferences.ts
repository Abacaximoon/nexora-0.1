import { useEffect } from 'react';
import type { SessionUser } from '@/lib/types';

/** Aplica destaque e movimento reduzido do perfil ao documento. */
export function usePreferences(user: SessionUser | null | undefined): boolean {
  const accent = user?.preferences?.accentColor;
  const reduceMotion = user?.preferences?.reduceMotion ?? false;

  useEffect(() => {
    const root = document.documentElement;
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.dataset.reduceMotion = String(reduceMotion);
  }, [accent, reduceMotion]);

  return reduceMotion;
}
