/** O que o motor de gravação precisa de um fornecedor de informações (TMDB ou TVmaze). */
import type { MetadataProvider, TmdbMediaKind } from '@nexora/shared';
import { TvmazeError } from '../tvmaze/client';
import { TmdbError, type ImageSize, type TmdbClient } from './client';
import { fetchSeason, fetchWork, findMatch, type RemoteSeason, type RemoteWork } from './details';
import { cacheImage } from './images';
import type { Match } from './match';

export type ImageRole = 'poster' | 'backdrop' | 'season' | 'still' | 'profile';

export interface MetadataSource {
  provider: MetadataProvider;
  /**
   * Só preenche o que está vazio. Vale para o TVmaze (em inglês): título e textos em português
   * continuam como estão.
   */
  fillOnly: boolean;
  findMatch(kind: TmdbMediaKind, title: string, year: number | null): Promise<Match>;
  /** `requested`: o usuário pediu, então nada de resposta guardada. */
  fetch(
    kind: TmdbMediaKind,
    id: number,
    seasons: number[],
    requested: boolean,
  ): Promise<{ work: RemoteWork; seasons: Map<number, RemoteSeason> }>;
  /** undefined: não baixou (mantém a imagem anterior). */
  image(role: ImageRole, source: string): Promise<string | undefined>;
}

export const isSourceError = (error: unknown): error is TmdbError | TvmazeError =>
  error instanceof TmdbError || error instanceof TvmazeError;

/** Falha ao baixar uma imagem não perde o resto; credencial recusada interrompe. */
export async function keepOnFailure(download: Promise<string>): Promise<string | undefined> {
  try {
    return await download;
  } catch (error) {
    if (isSourceError(error) && error.kind !== 'auth') return undefined;
    throw error;
  }
}

const SIZES: Record<ImageRole, ImageSize> = {
  poster: 'w500',
  backdrop: 'w1280',
  season: 'w342',
  still: 'w300',
  profile: 'w185',
};

export function tmdbSource(client: TmdbClient, cacheDir: string): MetadataSource {
  return {
    provider: 'tmdb',
    fillOnly: false,
    findMatch: (kind, title, year) => findMatch(client, kind, title, year),
    async fetch(kind, id, numbers) {
      const work = await fetchWork(client, kind, id);
      const seasons = new Map<number, RemoteSeason>();
      for (const number of numbers) {
        const remote = await fetchSeason(client, id, number);
        if (remote) seasons.set(number, remote);
      }
      return { work, seasons };
    },
    image: (role, source) => keepOnFailure(cacheImage(cacheDir, client, SIZES[role], source)),
  };
}
