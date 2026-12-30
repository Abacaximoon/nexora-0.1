import type { HomeSection, MediaCardData } from '@/lib/types';

export { isSearchShortcut } from '@/features/search/useSearch';

/** Ordem de preferência das seções reais que alimentam o destaque. */
const FEATURED_SOURCES = ['continueWatching', 'recentlyAdded'];

export const isResuming = (item: MediaCardData) => (item.progressPercent ?? 0) > 0 && (item.progressPercent ?? 0) < 95;

/** Minutos que faltam; null quando a duração não é conhecida. */
export function minutesLeft(item: MediaCardData): number | null {
  if (!item.runtimeMinutes) return null;
  return Math.max(1, Math.round(item.runtimeMinutes * (1 - (item.progressPercent ?? 0) / 100)));
}

/** A obra do topo do início e as seções sem ela, para não aparecer duas vezes seguidas. */
export function splitFeatured(sections: HomeSection[]): { featured: MediaCardData | null; rest: HomeSection[] } {
  for (const id of FEATURED_SOURCES) {
    const source = sections.find((section) => section.id === id);
    const featured = source?.items.find((item) => item.availability === 'AVAILABLE');
    if (!source || !featured) continue;
    const rest = sections
      .map((section) =>
        section === source ? { ...section, items: section.items.filter((item) => item !== featured) } : section,
      )
      .filter((section) => section.items.length > 0);
    return { featured, rest };
  }
  return { featured: null, rest: sections };
}

export interface PendingItem {
  id: 'storage' | 'inbox';
  label: string;
  to: string;
}

/**
 * Só o que pede uma ação, confirmado por respostas reais (`undefined` = não consultado).
 * Acervo vazio e falta de bibliotecas não são pendências: a biblioteca do sistema já recebe envios.
 */
export function pendingSetup(state: { locations?: number; inbox?: number }): PendingItem[] {
  const pending: PendingItem[] = [];
  if (state.locations === 0) pending.push({ id: 'storage', label: 'Nenhum diretório de armazenamento cadastrado', to: '/admin/storage' });
  if (state.inbox) {
    pending.push({ id: 'inbox', label: `Caixa de entrada: ${state.inbox} ${state.inbox === 1 ? 'arquivo' : 'arquivos'}`, to: '/inbox' });
  }
  return pending;
}
