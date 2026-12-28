import type { QueryClient } from '@tanstack/react-query';
import type { HistoryItem, HomeResponse, MediaCardData, Paged } from '@/lib/types';

/** Grades e carrosséis que podem mostrar o mesmo card. */
const CARD_QUERIES = [['home'], ['search'], ['libraries'], ['me']] as const;

type CardsCache = HomeResponse | Paged<MediaCardData> | Paged<HistoryItem> | unknown;

export function patchCards(data: CardsCache, id: string, changes: Partial<MediaCardData>): CardsCache {
  const patch = <T extends MediaCardData>(card: T): T => ((card.mediaItemId ?? card.id) === id ? { ...card, ...changes } : card);
  const record = data as { sections?: unknown; items?: unknown } | undefined;
  if (Array.isArray(record?.sections)) {
    const home = data as HomeResponse;
    return { ...home, sections: home.sections.map((section) => ({ ...section, items: section.items.map(patch) })) };
  }
  if (Array.isArray(record?.items)) {
    const page = data as Paged<MediaCardData | HistoryItem>;
    return {
      ...page,
      items: page.items.map((item) => ('media' in item ? { ...item, media: patch(item.media) } : patch(item))),
    };
  }
  return data;
}

/** Atualiza os cards já carregados e devolve como desfazer. */
export async function updateCardsOptimistically(client: QueryClient, id: string, changes: Partial<MediaCardData>) {
  await Promise.all(CARD_QUERIES.map((queryKey) => client.cancelQueries({ queryKey })));
  const previous = CARD_QUERIES.flatMap((queryKey) => client.getQueriesData({ queryKey }));
  for (const queryKey of CARD_QUERIES) client.setQueriesData({ queryKey }, (data: unknown) => patchCards(data, id, changes));
  return () => {
    for (const [queryKey, data] of previous) client.setQueryData(queryKey, data);
  };
}
