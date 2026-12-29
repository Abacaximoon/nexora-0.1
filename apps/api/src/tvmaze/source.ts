import { TVMAZE_IMAGES } from '@nexora/catalog';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { storeImage } from '../tmdb/images';
import { pickMatch } from '../tmdb/match';
import { keepOnFailure, type MetadataSource } from '../tmdb/source';
import type { TvmazeClient } from './client';
import { candidate, toWork } from './details';

/** A busca do TVmaze não é paginada e devolve no máximo esta quantidade. */
const SEARCH_LIMIT = 10;
export const PREVIEWS = 'tvmaze-preview';

/** Nome do arquivo no cache: hash da origem, com a extensão dela. */
export const imageName = (source: string) => {
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 32);
  return `${hash}.${source.endsWith('.png') ? 'png' : 'jpg'}`;
};

export function tvmazeSource(client: TvmazeClient, cacheDir: string): MetadataSource {
  return {
    provider: 'tvmaze',
    fillOnly: true,
    async findMatch(_kind, title, year) {
      const found = (await client.search(title)).flatMap((entry) => (entry.show ? [candidate(entry.show)] : []));
      // Sem ano, uma lista cheia pode esconder outra série de mesmo nome: não decide sozinho.
      return pickMatch(found, { title, year }, found.length < SEARCH_LIMIT || year !== null);
    },
    async fetch(_kind, id, _seasons, requested) {
      return toWork(await client.show(id, { fresh: requested }));
    },
    image(_role, source) {
      const localPath = `${TVMAZE_IMAGES}/${imageName(source)}`;
      return keepOnFailure(storeImage(path.join(cacheDir, localPath), () => client.image(source)).then(() => localPath));
    },
  };
}
