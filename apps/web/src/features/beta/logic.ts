import type { HomeSection, MediaCardData } from '@/lib/types';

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

/** Matiz estável para obras sem arte, entre azul e roxo. */
export function hueFrom(text: string): number {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)!) % 9973;
  return 205 + (hash % 90);
}

/** "/" ou Ctrl/⌘+K, fora de campos de texto e diálogos. */
export function isSearchShortcut(event: KeyboardEvent): boolean {
  const command = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k';
  const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.defaultPrevented || (!command && !slash)) return false;
  const target = event.target instanceof HTMLElement ? event.target : null;
  return !target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]');
}

export interface PendingItem {
  id: 'storage' | 'library' | 'media' | 'inbox';
  label: string;
  to?: string;
}

/** Só pendências verificadas em respostas reais; `undefined` = não consultado ou ainda carregando. */
export function pendingSetup(state: {
  locations?: number;
  libraries?: number;
  media: number;
  inbox?: number;
}): PendingItem[] {
  const pending: PendingItem[] = [];
  if (state.locations === 0) pending.push({ id: 'storage', label: 'Nenhum diretório de armazenamento cadastrado', to: '/admin/storage' });
  if (state.libraries === 0) pending.push({ id: 'library', label: 'Nenhuma biblioteca criada', to: '/admin/libraries' });
  if (state.media === 0) pending.push({ id: 'media', label: 'Nenhuma mídia no acervo' });
  if (state.inbox) {
    pending.push({
      id: 'inbox',
      label: `${state.inbox} ${state.inbox === 1 ? 'arquivo aguarda' : 'arquivos aguardam'} revisão na Caixa de entrada`,
      to: '/inbox',
    });
  }
  return pending;
}
