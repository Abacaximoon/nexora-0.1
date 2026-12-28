import { parseMediaName, type LibraryType, type MediaType, type ParsedMediaName } from '@nexora/shared';
import { extractEpisodeTitle } from './naming';

export interface MovieIdentity {
  kind: 'movie';
  mediaType: MediaType;
  title: string;
  year: number | null;
  /**
   * Quando um envio se junta a uma obra de mesmo título como nova versão. Ausente: sempre;
   * 'duration': só com duração equivalente; 'never': sempre cria uma obra própria.
   */
  merge?: 'duration' | 'never';
}

export interface EpisodeIdentity {
  kind: 'episode';
  title: string;
  year: number | null;
  season: number;
  episode: number;
  absoluteNumber: number | null;
  episodeTitle: string | null;
}

export type Identity = MovieIdentity | EpisodeIdentity;

export interface Identification {
  parsed: ParsedMediaName;
  /** null quando a identificação não é segura para importar sozinha. */
  identity: Identity | null;
  confidence: number;
}

const SINGLE_TYPES: Partial<Record<LibraryType, MediaType>> = {
  DOCUMENTARY: 'DOCUMENTARY',
  SHOW: 'SHOW',
  COURSE: 'COURSE',
  PERSONAL: 'PERSONAL',
  CUSTOM: 'OTHER',
};

export const movieTypeFor = (libraryType: LibraryType): MediaType => SINGLE_TYPES[libraryType] ?? 'MOVIE';

/**
 * Numeração absoluta ("Anime - 125") vira temporada 1 / episódio 125, guardando absoluteNumber.
 * Em bibliotecas de filmes nada é tratado como episódio.
 */
export function identify(relativePath: string, libraryType: LibraryType): Identification {
  let parsed = parseMediaName(relativePath);
  const parts = relativePath.split(/[\\/]/);
  const fileName = parts.pop() ?? relativePath;
  // Pasta "Título (Ano)" completa arquivos sem ano, como "movie.mkv".
  const folder = parts.pop();
  if (parsed.kind !== 'episode' && !parsed.year && folder && /\((19|20)\d{2}\)\s*$/.test(folder)) {
    parsed = parseMediaName(folder);
  }
  const unsure = (confidence: number): Identification => ({ parsed, identity: null, confidence });
  const episodic = libraryType === 'SERIES' || libraryType === 'ANIME';

  if (parsed.kind === 'episode') {
    const absolute = parsed.absoluteEpisode;
    const season = parsed.season ?? (absolute !== null ? 1 : null);
    const episode = parsed.episode ?? absolute;
    if (libraryType === 'MOVIE') return unsure(0.3);
    // "Parte - 2" fora de séries é ambíguo demais.
    if (absolute !== null && !episodic) return unsure(0.3);
    if (!parsed.title || season === null || episode === null || episode < 1) return unsure(0.4);
    return {
      parsed,
      confidence: absolute === null ? 0.95 : 0.8,
      identity: {
        kind: 'episode',
        title: parsed.title,
        year: parsed.year,
        season,
        episode,
        absoluteNumber: absolute,
        episodeTitle: extractEpisodeTitle(fileName),
      },
    };
  }

  if (episodic || !parsed.title) return unsure(0.2);
  return {
    parsed,
    confidence: parsed.year ? 0.9 : 0.6,
    identity: { kind: 'movie', mediaType: movieTypeFor(libraryType), title: parsed.title, year: parsed.year },
  };
}

function cleanName(value: string): string {
  const cleaned = value
    .normalize('NFC')
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : '';
}

/**
 * Identidade para a importação automática: nunca devolve null. Sem padrão confiável, o nome limpo
 * do arquivo vira o título de uma obra própria (nunca agrupada com outra por acaso).
 */
export function identifyForImport(relativePath: string, libraryType: LibraryType): Identity {
  const { parsed, identity } = identify(relativePath, libraryType);
  if (identity?.kind === 'episode') return identity;

  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  const stem = cleanName((parts.pop() ?? '').replace(/\.[a-z0-9]{1,8}$/i, ''));
  const mediaType = movieTypeFor(libraryType);
  const personal = libraryType === 'PERSONAL';

  if (identity && !personal) return identity.year === null ? { ...identity, merge: 'duration' } : identity;
  if (!personal && parsed.kind === 'movie' && parsed.title) {
    return { kind: 'movie', mediaType, title: parsed.title, year: parsed.year, merge: 'duration' };
  }
  // "Temporada 01/Episodio 03" sem nome de série: a pasta evita títulos repetidos sem contexto.
  const folder = parsed.kind === 'episode' && !parsed.title ? cleanName(parts.pop() ?? '') : '';
  const title = [folder, stem].filter(Boolean).join(' - ') || 'Vídeo sem título';
  return { kind: 'movie', mediaType, title, year: null, merge: 'never' };
}
