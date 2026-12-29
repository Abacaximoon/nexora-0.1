import type { HomeSection, MediaCardData } from '@/lib/types';

export { isSearchShortcut } from '@/features/search/useSearch';

export const FEATURED_LIMIT = 5;

/** Ordem de preferência das seções reais que alimentam o destaque. */
const FEATURED_SOURCES = ['continueWatching', 'recentlyAdded', 'localRecommendations'];

const workId = (item: MediaCardData) => item.mediaItemId ?? item.id;

/** Destaques: obras disponíveis, sem repetir, com quem tem imagem de fundo na frente. */
export function pickFeatured(sections: HomeSection[], limit = FEATURED_LIMIT): MediaCardData[] {
  const rank = (id: string) => {
    const index = FEATURED_SOURCES.indexOf(id);
    return index < 0 ? FEATURED_SOURCES.length : index;
  };
  const seen = new Set<string>();
  const unique = [...sections]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .flatMap((section) => section.items)
    .filter((item) => {
      if (item.availability !== 'AVAILABLE' || seen.has(workId(item))) return false;
      seen.add(workId(item));
      return true;
    });
  return [...unique.filter((item) => item.backdropUrl), ...unique.filter((item) => !item.backdropUrl)].slice(0, limit);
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
