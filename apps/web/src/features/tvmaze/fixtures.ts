// Dados sintéticos para os testes; nada aqui vem do TVmaze.
import type { MetadataAttribution, TvmazeItemState, TvmazeSettings } from '@/lib/types';

export const attribution: MetadataAttribution = {
  provider: 'tvmaze',
  name: 'TVmaze',
  url: 'https://www.tvmaze.com/shows/5/obra-sintetica',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
};

export const tvmazeSettings = (extra: Partial<TvmazeSettings> = {}): TvmazeSettings => ({
  consent: false,
  consentedAt: null,
  autoEnrich: false,
  ready: false,
  lastError: null,
  counts: { total: 0, matched: 0, ambiguous: 0, notFound: 0, unlinked: 0, pending: 0 },
  activeJob: null,
  attribution,
  ...extra,
});

export const tvmazeState = (extra: Partial<TvmazeItemState> = {}): TvmazeItemState => ({
  status: 'NONE',
  tvmazeId: null,
  manual: false,
  fetchedAt: null,
  error: null,
  ...extra,
});
