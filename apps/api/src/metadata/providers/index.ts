/** Registro dos provedores do motor. */
import type { EngineProviderId, ProviderAdapter } from '../types';
import { anilistAdapter } from './anilist';
import { jikanAdapter } from './jikan';
import { kitsuAdapter } from './kitsu';
import { wikidataAdapter } from './wikidata';

export const ENGINE_ADAPTERS: Record<EngineProviderId, ProviderAdapter> = {
  anilist: anilistAdapter,
  jikan: jikanAdapter,
  kitsu: kitsuAdapter,
  wikidata: wikidataAdapter,
};
