import { useEffect } from 'react';
import { useDeviceReduceMotion } from '@/features/ui/motion';
// A escolha do aparelho só vale antes de existir conta (assistente e login).
import type { SessionUser } from '@/lib/types';

/** Aplica interface, destaque e movimento reduzido ao documento. */
export function usePreferences(user: SessionUser | null | undefined): boolean {
  const accent = user?.preferences?.accentColor;
  const deviceReduceMotion = useDeviceReduceMotion();
  const reduceMotion = user ? (user.preferences?.reduceMotion ?? false) : deviceReduceMotion;

  useEffect(() => {
    const root = document.documentElement;
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.dataset.reduceMotion = String(reduceMotion);
    // Minimalista e Beta compartilham o mesmo tema; `uiVariant` continua gravado por conta.
    root.dataset.ui = 'minimal';
  }, [accent, reduceMotion]);

  return reduceMotion;
}
