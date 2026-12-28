import { useEffect } from 'react';
import { useDeviceReduceMotion } from '@/features/ui/motion';
// A escolha do aparelho só vale antes de existir conta (assistente e login).
import type { SessionUser, UiVariant } from '@/lib/types';

export function effectiveVariant(user: SessionUser | null | undefined, serverDefault?: UiVariant): UiVariant {
  return user?.preferences?.uiVariant ?? serverDefault ?? 'MINIMAL';
}

/** Aplica interface, destaque e movimento reduzido ao documento. */
export function usePreferences(user: SessionUser | null | undefined, serverDefault?: UiVariant): boolean {
  const accent = user?.preferences?.accentColor;
  const deviceReduceMotion = useDeviceReduceMotion();
  const reduceMotion = user ? (user.preferences?.reduceMotion ?? false) : deviceReduceMotion;
  const variant = effectiveVariant(user, serverDefault);

  useEffect(() => {
    const root = document.documentElement;
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.dataset.reduceMotion = String(reduceMotion);
    root.dataset.ui = variant.toLowerCase();
  }, [accent, reduceMotion, variant]);

  return reduceMotion;
}
