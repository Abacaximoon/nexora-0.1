// Dados sintéticos para os testes; nada aqui vem de um provedor real.
import type { EngineDashboard, EngineItemState, EngineSettings } from '@/lib/types';
import { emptyState } from './itemShared';

export const engineSettings = (extra: Partial<EngineSettings> = {}): EngineSettings => ({
  consent: false,
  consentedAt: null,
  autoIdentify: false,
  language: 'pt-BR',
  fallbackLanguage: 'en',
  fetchEpisodeImages: true,
  generateLocalThumbnails: true,
  fetchPosters: true,
  fetchBanners: true,
  autoUpdate: true,
  preserveManual: true,
  persistentCache: true,
  concurrency: 'auto',
  animeGrouping: 'group',
  priority: { anime: ['anilist', 'jikan', 'kitsu'], series: ['wikidata'], movie: ['wikidata'] },
  providers: { anilist: { enabled: true }, jikan: { enabled: true }, kitsu: { enabled: true }, wikidata: { enabled: true } },
  ready: false,
  updatedAt: null,
  ...extra,
});

export const dashboard = (extra: Partial<EngineDashboard> = {}, settings: Partial<EngineSettings> = {}): EngineDashboard => ({
  settings: engineSettings(settings),
  providers: [],
  stats: { total: 10, identified: 4, pending: 0, unmatched: 2, missingImages: 3 },
  legacy: { tvmaze: { consent: false, autoEnrich: false }, tmdb: { configured: false, consent: false, autoEnrich: false } },
  activeJob: null,
  cache: { entries: 0, bytes: 0, imagesBytes: 0 },
  lastSyncAt: null,
  errors: [],
  ...extra,
});

export const engineState = (extra: Partial<EngineItemState> = {}): EngineItemState => ({ ...emptyState(), ...extra });
