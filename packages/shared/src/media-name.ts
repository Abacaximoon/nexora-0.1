export interface ParsedMediaName {
  kind: 'movie' | 'episode' | 'unknown';
  title: string;
  year: number | null;
  season: number | null;
  episode: number | null;
  /** Numeração absoluta (comum em anime), quando não há temporada. */
  absoluteEpisode: number | null;
}

const EXTENSION = /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mpg|mpeg|srt|ass|vtt)$/i;
const RELEASE_TAG =
  /\b(480p|720p|1080p|2160p|4k|bluray|blu ray|brrip|bdrip|web ?dl|webrip|hdtv|dvdrip|remux|x264|x265|h ?264|h ?265|hevc|hdr|aac|dts|dual audio|dublado|legendado)\b.*$/i;
/** "Temporada 1", "1ª Temporada", "S1" ou "Série (2005) - 1ª Temporada". */
const SEASON_FOLDER =
  /^(?:s\s*(\d{1,2})|(?:(.*?)[\s\-–:]+)??(?:(?:season|temporada)\s*(\d{1,2})|(\d{1,2})\s*[ªa°º]?\s*temporada))$/i;
/** S01E02, T01E02, "S01 - E02", "S1 Ep2". */
const SEASON_EPISODE = /\b[ST](\d{1,2})\s*[-–]?\s*E(?:p\s*)?(\d{1,4})\b/i;
/** "1ª Temporada Episódio 2", "Temporada 1 Ep 2". */
const SEASON_WORDS =
  /(?:\b(?:season|temporada)\s*(\d{1,2})|\b(\d{1,2})\s*[ªa°º]?\s*temporada)[\s\-–]*(?:epis[oó]dio|episode|ep|e)\s*(\d{1,4})\b/iu;

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function clean(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimTitle(value: string): string {
  return value.replace(/^[\s\-–:]+|[\s\-–:(]+$/g, '').trim();
}

function extractYear(value: string): { title: string; year: number | null } {
  const matches = [...value.matchAll(/\((19\d{2}|20\d{2})\)|\b(19\d{2}|20\d{2})\b/g)];
  const match = matches.filter((m) => m[1]).at(-1) ?? matches.filter((m) => m.index > 0).at(-1);
  if (!match) return { title: trimTitle(value), year: null };
  return { title: trimTitle(value.slice(0, match.index)), year: Number(match[1] ?? match[2]) };
}

function result(partial: Partial<ParsedMediaName> & Pick<ParsedMediaName, 'kind' | 'title'>): ParsedMediaName {
  return { year: null, season: null, episode: null, absoluteEpisode: null, ...partial };
}

/** Interpreta um nome de arquivo ou caminho relativo (ex.: "Série/Temporada 03/Episodio 07.mkv"). */
export function parseMediaName(input: string): ParsedMediaName {
  const parts = input.split(/[\\/]+/).filter(Boolean);
  const file = clean((parts.pop() ?? '').replace(EXTENSION, ''));

  const seasonIndex = parts.findIndex((part) => SEASON_FOLDER.test(clean(part)));
  const seasonMatch = seasonIndex >= 0 ? SEASON_FOLDER.exec(clean(parts[seasonIndex]!)) : null;
  const folderSeason = seasonMatch ? Number(seasonMatch[1] ?? seasonMatch[3] ?? seasonMatch[4]) : null;
  // O nome da série vem da própria pasta da temporada ou da pasta acima dela.
  const seriesFolder = seasonMatch?.[2] || (seasonIndex > 0 ? clean(parts[seasonIndex - 1]!) : '');
  const folderShow = seriesFolder ? extractYear(seriesFolder) : null;

  const episode = (
    match: RegExpExecArray,
    season: number | null,
    number: number,
    absolute = false,
  ): ParsedMediaName => {
    const own = extractYear(file.slice(0, match.index));
    return result({
      kind: 'episode',
      title: own.title || folderShow?.title || '',
      year: own.year ?? folderShow?.year ?? null,
      season,
      episode: absolute ? null : number,
      absoluteEpisode: absolute ? number : null,
    });
  };

  const standard = SEASON_EPISODE.exec(file) ?? /\b(\d{1,2})x(\d{2,3})\b/i.exec(file);
  if (standard) return episode(standard, Number(standard[1]), Number(standard[2]));

  const worded = SEASON_WORDS.exec(file);
  if (worded) return episode(worded, Number(worded[1] ?? worded[2]), Number(worded[3]));

  if (folderSeason !== null) {
    // "1x6" só é marcação quando o primeiro número é o da própria pasta.
    const short = /\b(\d{1,2})x(\d)\b/i.exec(file);
    if (short && Number(short[1]) === folderSeason) return episode(short, folderSeason, Number(short[2]));
    // Arquivo que repete o nome da série: "Série - 05 - Título", "Série E05".
    if (folderShow?.title) {
      const prefixed = new RegExp(
        `^${escape(folderShow.title)}\\s*(?:\\(\\d{4}\\))?[\\s\\-–]+(?:(?:epis[oó]dio|episode|ep|e)\\s*)?(\\d{1,3})(?=\\s*(?:$|[-–(]))`,
        'iu',
      ).exec(file);
      if (prefixed) return episode(prefixed, folderSeason, Number(prefixed[1]));
    }
  }

  const named = /\b(?:epis[oó]dio|episode|ep)\s*(\d{1,4})\b/iu.exec(file);
  if (named) return episode(named, folderSeason, Number(named[1]), folderSeason === null);

  if (folderSeason !== null) {
    const leading = /^E?(\d{1,3})\b/i.exec(file);
    if (leading) return episode(leading, folderSeason, Number(leading[1]));
  }

  const tagless = file.replace(RELEASE_TAG, '').replace(/\(\s*\)/g, '').trim();
  const dashed = /\s-\s(\d{1,4})(?:v\d)?(?=\s*(?:\(|$))/.exec(tagless);
  if (dashed && !/^(19|20)\d{2}$/.test(dashed[1]!)) {
    return episode(dashed, folderSeason, Number(dashed[1]), folderSeason === null);
  }

  const movie = extractYear(file);
  const title = trimTitle(movie.title.replace(RELEASE_TAG, ''));
  return result({
    kind: title ? (movie.year ? 'movie' : 'unknown') : 'unknown',
    title,
    year: movie.year,
  });
}
