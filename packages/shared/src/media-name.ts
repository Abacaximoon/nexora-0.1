export type Resolution = '480p' | '720p' | '1080p' | '1440p' | '2160p';
export type ReleaseSource =
  | 'BluRay'
  | 'BDRip'
  | 'BRRip'
  | 'WEB-DL'
  | 'WEBRip'
  | 'HDTV'
  | 'DVDRip'
  | 'REMUX'
  | 'TVRip';
export type VideoCodecTag = 'x264' | 'x265' | 'HEVC' | 'AVC' | 'AV1' | 'XviD' | 'VP9';
export type AudioTag =
  | 'AAC'
  | 'AC3'
  | 'EAC3'
  | 'DTS'
  | 'DTS-HD'
  | 'TrueHD'
  | 'FLAC'
  | 'MP3'
  | 'Opus'
  | 'Dual Áudio'
  | 'Dublado'
  | 'Legendado';
export type Edition = 'Extended' | "Director's Cut" | 'Unrated' | 'Theatrical' | 'Final Cut' | 'IMAX';
export type SpecialKind = 'OVA' | 'OAD' | 'ONA' | 'SPECIAL' | 'RECAP';

export interface ParsedMediaName {
  kind: 'movie' | 'episode' | 'unknown';
  title: string;
  year: number | null;
  season: number | null;
  episode: number | null;
  /** Numeração absoluta (comum em anime), quando não há temporada. */
  absoluteEpisode: number | null;
  resolution: Resolution | null;
  source: ReleaseSource | null;
  videoCodec: VideoCodecTag | null;
  audio: AudioTag[];
  releaseGroup: string | null;
  edition: Edition | null;
  special: SpecialKind | null;
  /** "Part 2" / "Parte 2" (só número arábico). Continua no título, pois costuma fazer parte dele. */
  part: number | null;
  /** O nome do arquivo (nunca a pasta) segue um padrão típico de anime. */
  animeHint: boolean;
  /** Entrada exatamente como recebida. */
  original: string;
}

const EXTENSION = /\.(mkv|mp4|m4v|avi|mov|webm|ts|m2ts|mpg|mpeg|srt|ass|vtt)$/i;
const RELEASE_TAG =
  /\b(480p|720p|1080p|1440p|2160p|4k|uhd|blu[ -]?ray|brrip|bdrip|web[ -]?dl|web[ -]?rip|hd[ -]?tv|tv[ -]?rip|dvd[ -]?rip|remux|x264|x265|h ?264|h ?265|hevc|av1|xvid|vp9|hdr|aac(?:[257])?|e?ac3|ddp?\+?[257]|truehd|flac|dts|dual[ -][aá]udio|dublado|legendado)\b.*$/i;
/** "Temporada 1", "1ª Temporada", "S1" ou "Série (2005) - 1ª Temporada". */
const SEASON_FOLDER =
  /^(?:s\s*(\d{1,2})|(?:(.*?)[\s\-–:]+)??(?:(?:season|temporada)\s*(\d{1,2})|(\d{1,2})\s*[ªa°º]?\s*temporada))$/i;
/** S01E02, T01E02, "S01 - E02", "S1 Ep2". */
const SEASON_EPISODE = /\b[ST](\d{1,2})\s*[-–]?\s*E(?:p\s*)?(\d{1,4})\b/i;
/** "1ª Temporada Episódio 2", "Temporada 1 Ep 2". */
const SEASON_WORDS =
  /(?:\b(?:season|temporada)\s*(\d{1,2})|\b(\d{1,2})\s*[ªa°º]?\s*temporada)[\s\-–]*(?:epis[oó]dio|episode|ep|e)\s*(\d{1,4})\b/iu;

type TagTable<T> = ReadonlyArray<readonly [T, RegExp]>;

/** A ordem define a prioridade: a primeira que casar vence. */
const RESOLUTIONS: TagTable<Resolution> = [
  ['2160p', /\b2160p\b/i],
  ['1440p', /\b1440p\b/i],
  ['1080p', /\b1080p\b/i],
  ['720p', /\b720p\b/i],
  ['480p', /\b480p\b/i],
  ['2160p', /\b(?:4k|uhd)\b/i],
];
const SOURCES: TagTable<ReleaseSource> = [
  ['REMUX', /\bremux\b/i],
  ['BDRip', /\bbd[ -]?rip\b/i],
  ['BRRip', /\bbr[ -]?rip\b/i],
  ['BluRay', /\bblu[ -]?ray\b/i],
  ['WEB-DL', /\bweb[ -]?dl\b/i],
  ['WEBRip', /\bweb[ -]?rip\b/i],
  ['HDTV', /\bhd[ -]?tv\b/i],
  ['TVRip', /\btv[ -]?rip\b/i],
  ['DVDRip', /\bdvd[ -]?rip\b/i],
];
/** x264/x265 nomeiam o codificador; H.264 vira AVC e H.265 vira HEVC (nomes do padrão). */
const CODECS: TagTable<VideoCodecTag> = [
  ['x265', /\bx265\b/i],
  ['x264', /\bx264\b/i],
  ['HEVC', /\b(?:hevc|h ?265)\b/i],
  ['AVC', /\b(?:avc|h ?264)\b/i],
  ['AV1', /\bav1\b/i],
  ['XviD', /\bxvid\b/i],
  ['VP9', /\bvp9\b/i],
];
const AUDIO: TagTable<AudioTag> = [
  ['AAC', /\baac(?:[257])?\b/i],
  ['AC3', /\b(?:ac-?3|dd ?[257])\b/i],
  ['EAC3', /\b(?:e-?ac-?3\b|ddp(?:[257]\b|\b)|dd\+)/i],
  ['DTS-HD', /\bdts[ -]?hd\b/i],
  ['DTS', /\bdts\b(?![ -]?hd)/i],
  ['TrueHD', /\btruehd\b/i],
  ['FLAC', /\bflac\b/i],
  ['MP3', /\bmp3\b/i],
  ['Opus', /\bopus\b/i],
  ['Dual Áudio', /\bdual\b/i],
  ['Dublado', /\bdublado\b/i],
  ['Legendado', /\blegendado\b/i],
];
const EDITIONS: TagTable<Edition> = [
  ["Director's Cut", /\bdirector['’]?s cut\b/i],
  ['Final Cut', /\bfinal cut\b/i],
  ['Extended', /\bextended\b/i],
  ['Unrated', /\bunrated\b/i],
  ['Theatrical', /\btheatrical\b/i],
  ['IMAX', /\bimax\b/i],
];

/** Edições que podem ser tiradas do fim do título quando vem um ano ou uma marca técnica depois. */
const TRAILING_EDITION = /\s+(?:extended(?: (?:cut|edition))?|director['’]?s cut|unrated|imax(?: edition)?)$/i;
/** Qualquer edição separada por " - " no fim. */
const DASHED_EDITION =
  /\s-\s+(?:extended(?: (?:cut|edition))?|director['’]?s cut|unrated|theatrical(?: cut)?|final cut|imax(?: edition)?)$/i;
const TRAILING_AUDIO = /\s+(?:-\s+)?(?:dual[ -][aá]udio|dublado|legendado)$/i;

/** Número opcional depois da marca: "OVA 02", "OVA - 02". */
const SPECIAL_END = String.raw`(?:\s*(?:-\s*)?(\d{1,3})(?:v\d)?)?(?=\s*(?:$|-|\())`;
/** OVA/OAD/ONA soltos só em maiúsculas ("Ona" é nome); depois de " - " em qualquer caixa. */
const SPECIAL_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`\s-\s+([Oo][Vv][Aa]|[Oo][Aa][Dd]|[Oo][Nn][Aa])${SPECIAL_END}`),
  new RegExp(String.raw`(?<=^|\s)(OVA|OAD|ONA)${SPECIAL_END}`),
  new RegExp(String.raw`\s-\s+([Ss]pecial|SPECIAL|[Ee]special|ESPECIAL|[Rr]ecap|RECAP)${SPECIAL_END}`),
];
const BRACKETED_SPECIAL = /[[({]\s*(ova|oad|ona|special|especial|recap)\s*[\])}]/i;

const LANGUAGE = /^(?:pt|pt[ -]?br|por|eng?|jpn?|jap|spa|esp|multi(?:[ -]?subs?)?|subs?|dual)$/i;

const firstTag = <T>(table: TagTable<T>, text: string): T | null =>
  table.find(([, pattern]) => pattern.test(text))?.[0] ?? null;

function isTechnical(value: string): boolean {
  const tables = [RESOLUTIONS, SOURCES, CODECS, AUDIO, EDITIONS];
  return (
    RELEASE_TAG.test(value) ||
    LANGUAGE.test(value) ||
    tables.some((table) => firstTag<string>(table, value) !== null) ||
    /^(?:\d+|[0-9a-f]{8}|v\d|dl|rip|hd|ray|tv|ma|ova|oad|ona)$/i.test(value)
  );
}

/** Grupo em colchetes no início, ou "-GRUPO" no fim depois de marcas técnicas. */
function findReleaseGroup(stem: string): string | null {
  const leading = /^\s*(?:\[[^\]]*\]\s*)+/.exec(stem)?.[0] ?? '';
  for (const match of leading.matchAll(/\[([^\]]*)\]/g)) {
    const name = match[1]!.trim();
    if (name && !isTechnical(name.replace(/[._]+/g, ' '))) return name;
  }
  const bare = stem.replace(/(?:\s*\[[^\]]*\])+\s*$/, '');
  const trailing = /(?<=\S)-([\p{L}\p{N}]{2,20})$/u.exec(bare);
  if (!trailing || isTechnical(trailing[1]!)) return null;
  const before = bare.slice(0, trailing.index).replace(/[._]+/g, ' ');
  return RELEASE_TAG.test(before) ? trailing[1]! : null;
}

function findSpecial(file: string): RegExpExecArray | null {
  const tagless = file.replace(RELEASE_TAG, '').replace(/[\s(]+$/, '');
  for (const pattern of SPECIAL_PATTERNS) {
    const match = pattern.exec(tagless);
    // Sem nada antes, a palavra é o próprio título.
    if (match && match.index > 0) return match;
  }
  return null;
}

function specialKind(tag: string | undefined): SpecialKind | null {
  if (!tag) return null;
  const upper = tag.toUpperCase();
  if (upper === 'ESPECIAL') return 'SPECIAL';
  return upper as SpecialKind;
}

/** Numeração "Nome - 12" sem marcação de temporada. */
function hasAbsoluteNumber(file: string): boolean {
  if (SEASON_EPISODE.test(file) || /\b\d{1,2}x\d{2,3}\b/i.test(file) || SEASON_WORDS.test(file)) return false;
  const tagless = file.replace(RELEASE_TAG, '').replace(/[\s(]+$/, '');
  const match = /\s-\s(\d{2,4})(?:v\d)?(?=\s*(?:\(|$))/.exec(tagless);
  return match !== null && !/^(19|20)\d{2}$/.test(match[1]!);
}

/** Trecho onde ficam as marcas: colchetes, parênteses e o que vem depois do ano ou da primeira marca. */
function tagZone(spaced: string, file: string, episodic: boolean): string {
  const enclosed = spaced.match(/\[[^\]]*\]|\{[^}]*\}|\([^)]*\)/g) ?? [];
  const year = episodic ? null : findYear(file);
  const starts = [
    RELEASE_TAG.exec(file)?.index ?? file.length,
    year ? year.index + year[0].length : file.length,
    DASHED_EDITION.exec(file)?.index ?? file.length,
  ];
  return [...enclosed, file.slice(Math.min(...starts))].join(' ');
}

/** Tira do fim do título as marcas que não ajudam na busca. */
function searchTitle(value: string, followedByTag: boolean): string {
  let title = value;
  let previous: string;
  do {
    previous = title;
    title = trimTitle(title.replace(TRAILING_AUDIO, '').replace(DASHED_EDITION, ''));
    if (followedByTag) title = trimTitle(title.replace(TRAILING_EDITION, ''));
    const special = findSpecial(title);
    if (special && special[2] === undefined) title = trimTitle(title.slice(0, special.index));
  } while (title !== previous);
  return title;
}

type Tags = Pick<
  ParsedMediaName,
  'resolution' | 'source' | 'videoCodec' | 'audio' | 'releaseGroup' | 'edition' | 'special' | 'part' | 'animeHint'
>;

function readTags(stem: string, file: string, episodic: boolean, season: number | null): Tags {
  const spaced = stem.replace(/[._]+/g, ' ');
  const zone = tagZone(spaced, file, episodic);
  const special =
    specialKind(findSpecial(file)?.[1] ?? BRACKETED_SPECIAL.exec(spaced)?.[1]) ?? (season === 0 ? 'SPECIAL' : null);
  const part = /\b(?:part|parte)\s*(\d{1,2})\b/i.exec(file);
  // "Filme Dublado 2019": áudio antes do ano também é marca.
  const headAudio = spaced.match(/\b(?:dual[ -][aá]udio|dublado|legendado)\b/gi)?.join(' ') ?? '';
  const audioText = `${zone} ${headAudio}`;
  const trailing = TRAILING_EDITION.exec(file.replace(RELEASE_TAG, '').trim())?.[0] ?? '';
  return {
    resolution: firstTag(RESOLUTIONS, zone),
    source: firstTag(SOURCES, zone),
    videoCodec: firstTag(CODECS, zone),
    audio: AUDIO.filter(([, pattern]) => pattern.test(audioText)).map(([tag]) => tag),
    releaseGroup: findReleaseGroup(stem),
    edition: firstTag(EDITIONS, `${zone} ${RELEASE_TAG.test(file) ? trailing : ''}`),
    special,
    part: part ? Number(part[1]) : null,
    animeHint: special === 'OVA' || special === 'OAD' || special === 'ONA' || hasAbsoluteNumber(file),
  };
}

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

function findYear(value: string): RegExpExecArray | undefined {
  const matches = [...value.matchAll(/\((19\d{2}|20\d{2})\)|\b(19\d{2}|20\d{2})\b/g)];
  return matches.filter((m) => m[1]).at(-1) ?? matches.filter((m) => m.index > 0).at(-1);
}

function extractYear(value: string): { title: string; year: number | null } {
  const match = findYear(value);
  if (!match) return { title: trimTitle(value), year: null };
  return { title: trimTitle(value.slice(0, match.index)), year: Number(match[1] ?? match[2]) };
}

type Core = Pick<ParsedMediaName, 'kind' | 'title' | 'year' | 'season' | 'episode' | 'absoluteEpisode'>;

function result(partial: Partial<Core> & Pick<Core, 'kind' | 'title'>): Core {
  return { year: null, season: null, episode: null, absoluteEpisode: null, ...partial };
}

/** Interpreta um nome de arquivo ou caminho relativo (ex.: "Série/Temporada 03/Episodio 07.mkv"). */
export function parseMediaName(input: string): ParsedMediaName {
  const parts = input.split(/[\\/]+/).filter(Boolean);
  const stem = (parts.pop() ?? '').replace(EXTENSION, '').normalize('NFC');
  const file = clean(stem);
  const core = parseCore(parts, file);
  const tags = readTags(stem, file, core.kind === 'episode', core.season);
  return { ...core, ...tags, original: input };
}

/** Título, ano e numeração; `parts` são as pastas e `file` é o nome já limpo. */
function parseCore(parts: string[], file: string): Core {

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
  ): Core => {
    const head = file.slice(0, match.index);
    const own = extractYear(head);
    return result({
      kind: 'episode',
      title: searchTitle(own.title, RELEASE_TAG.test(head) || own.year !== null) || folderShow?.title || '',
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

  // Especial numerado sem temporada vai para a temporada 0, sem colidir com a numeração normal.
  const special = findSpecial(file);
  if (special?.[2]) return episode(special, folderSeason ?? 0, Number(special[2]));

  if (folderSeason !== null) {
    const leading = /^E?(\d{1,3})\b/i.exec(file);
    if (leading) return episode(leading, folderSeason, Number(leading[1]));
  }

  let tagless = file.replace(RELEASE_TAG, '').replace(/\(\s*\)/g, '').trim();
  if (special) tagless = tagless.slice(0, special.index).trim();
  const dashed = /\s-\s(\d{1,4})(?:v\d)?(?=\s*(?:\(|$))/.exec(tagless);
  if (dashed && !/^(19|20)\d{2}$/.test(dashed[1]!)) {
    const season = folderSeason ?? (special ? 0 : null);
    return episode(dashed, season, Number(dashed[1]), season === null);
  }

  const movie = extractYear(file);
  const title = searchTitle(
    trimTitle(movie.title.replace(RELEASE_TAG, '')),
    movie.year !== null || RELEASE_TAG.test(file),
  );
  return result({
    kind: title ? (movie.year ? 'movie' : 'unknown') : 'unknown',
    title,
    year: movie.year,
  });
}
