/**
 * Wikidata + Wikipédia: filmes e séries em geral.
 * Os dados estruturados vêm do SPARQL do Wikidata; resumo e pôster, do resumo REST da Wikipédia (pt/en).
 */
import type { ProviderHttp } from '../http';
import { ProviderError } from '../types';
import type {
  ProviderAdapter,
  ProviderAttribution,
  ProviderCandidate,
  ProviderCredit,
  ProviderEntry,
  ProviderImage,
} from '../types';

type Lang = 'pt' | 'en';

const API = 'https://www.wikidata.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const TTL_MS = 24 * 60 * 60_000;
const FILM = 'Q11424';
const SERIES = 'Q5398426';
const MINUTE = 'Q7727';
const SECOND = 'Q11574';
const MAX_CAST = 12;
const MAX_PRODUCERS = 5;

/** Rótulos aceitos, por ordem de preferência. "mul" é o rótulo comum a todos os idiomas (nomes de pessoas). */
const LABELS: Record<Lang, readonly string[]> = { pt: ['pt-br', 'pt'], en: ['en', 'mul'] };
const LABEL_LANGS = '"pt-br","pt","en","mul"';

const attribution: ProviderAttribution = {
  provider: 'wikidata',
  name: 'Wikidata',
  url: 'https://www.wikidata.org',
  license: 'Wikidata: CC0 · Wikipédia: CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  text: 'Dados: Wikidata (CC0) e Wikipédia (CC BY-SA 4.0)',
};

const bad = () => new ProviderError('bad_response', 'wikidata');

/** pt-BR → pt, en-US → en; idioma sem wiki suportada cai no alternativo e, por fim, em inglês. */
function languages(language = 'pt-BR', fallback = 'en'): [Lang, Lang] {
  const supported = [language, fallback]
    .map((code) => code.toLowerCase().split(/[-_]/)[0])
    .find((code): code is Lang => code === 'pt' || code === 'en');
  return supported === 'pt' ? ['pt', 'en'] : ['en', 'pt'];
}

const normalize = (value: string) => value.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
const fold = (value: string) => normalize(value).normalize('NFD').replace(/\p{M}/gu, '');

// ---------------------------------------------------------------- SPARQL

/** Toda consulta devolve linhas (item, p = o que é, v = valor, x = idioma/precisão/unidade, e = entidade, n = fama). */
interface Binding {
  [name: string]: { value: string } | undefined;
}

interface Row {
  item: string;
  p: string;
  v: string;
  x: string;
  e: string;
  n: number;
}

const qid = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

async function sparql(http: ProviderHttp, branches: string[], cacheKey: string): Promise<Row[]> {
  const query = `SELECT ?item ?p ?v ?x ?e ?n WHERE {\n{ ${branches.join(' }\nUNION { ')} }\n}`;
  const { data } = await http.request<{ results?: { bindings?: Binding[] } }>({
    url: SPARQL,
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/sparql-results+json' },
    body: `query=${encodeURIComponent(query)}`,
    cacheKey,
    ttlMs: TTL_MS,
  });
  const bindings = data?.results?.bindings;
  if (!Array.isArray(bindings)) throw bad();
  return bindings.map((row) => ({
    item: qid(row.item?.value ?? ''),
    p: row.p?.value ?? '',
    v: row.v?.value ?? '',
    x: row.x?.value ?? '',
    e: qid(row.e?.value ?? ''),
    n: Number(row.n?.value ?? 0),
  }));
}

/** O VALUES é repetido em cada ramo para o otimizador não percorrer o grafo inteiro. */
function branches(ids: readonly string[]) {
  const values = `VALUES ?item { ${ids.map((id) => `wd:${id}`).join(' ')} }`;
  const flag = (name: string, type: string) =>
    `${values} FILTER EXISTS { ?item wdt:P31/wdt:P279* wd:${type} } BIND("${name}" AS ?p)`;
  const literals = (properties: string[]) =>
    `${values} VALUES (?prop ?p) { ${properties.map((id) => `(wdt:${id} "${id}")`).join(' ')} } ?item ?prop ?v.`;
  const dates = (properties: string[]) =>
    `${values} VALUES (?claim ?psv ?p) { ${properties.map((id) => `(p:${id} psv:${id} "${id}")`).join(' ')} } ` +
    '?item ?claim ?s. ?s a wikibase:BestRank; ?psv ?node. ?node wikibase:timeValue ?v; wikibase:timePrecision ?x.';
  return {
    values,
    flags: [flag('isFilm', FILM), flag('isSeries', SERIES)],
    labels: `${values} ?item rdfs:label ?v. FILTER(LANG(?v) IN (${LABEL_LANGS})) BIND("label" AS ?p) BIND(LANG(?v) AS ?x)`,
    literals,
    dates,
  };
}

function verifyQuery(ids: readonly string[]): string[] {
  const q = branches(ids);
  return [...q.flags, q.labels, q.dates(['P577', 'P580']), q.literals(['P345', 'P4947', 'P4983'])];
}

function detailQuery(id: string): string[] {
  const q = branches([id]);
  const label = `?e rdfs:label ?v. FILTER(LANG(?v) IN (${LABEL_LANGS})) BIND(LANG(?v) AS ?x)`;
  const entities = ['P136', 'P495', 'P57', 'P161', 'P162', 'P272', 'P449'];
  return [
    ...q.flags,
    q.labels,
    q.dates(['P577', 'P580', 'P582']),
    `${q.values} ?item p:P2047 ?s. ?s a wikibase:BestRank; psv:P2047 ?node. ` +
      '?node wikibase:quantityAmount ?v; wikibase:quantityUnit ?x. BIND("P2047" AS ?p)',
    q.literals(['P345', 'P4947', 'P4983', 'P856', 'P1113']),
    // O RDF não guarda a ordem do elenco: a contagem de artigos (sitelinks) escolhe os principais, em JS.
    // Uma subconsulta com ORDER BY/LIMIT aqui passa de 60 s no serviço real.
    `${q.values} VALUES (?prop ?p) { ${entities.map((e) => `(wdt:${e} "${e}")`).join(' ')} } ?item ?prop ?e. ` +
      `OPTIONAL { ?e wikibase:sitelinks ?n. } ${label}`,
    `${q.values} VALUES ?wiki { <https://pt.wikipedia.org/> <https://en.wikipedia.org/> } ` +
      '?article schema:about ?item; schema:isPartOf ?wiki; schema:inLanguage ?x; schema:name ?v. BIND("wiki" AS ?p)',
  ];
}

// ---------------------------------------------------------------- leitura das linhas

function label(rows: Row[], lang: Lang): string | null {
  for (const code of LABELS[lang]) {
    const found = rows.find((row) => row.x === code);
    if (found) return found.v;
  }
  return null;
}

/** Datas com a precisão declarada: sem dia exato não se inventa "1º de janeiro". */
function dates(rows: Row[], property: string): { day: string | null; year: number | null } {
  const read = rows
    .filter((row) => row.p === property && Number(row.x) >= 9 && /^\d{4}-\d{2}-\d{2}T/.test(row.v))
    .map((row) => ({ day: Number(row.x) >= 11 ? row.v.slice(0, 10) : null, year: Number(row.v.slice(0, 4)) }));
  const year = read.length ? Math.min(...read.map((date) => date.year)) : null;
  const day = read.flatMap((date) => (date.year === year && date.day ? [date.day] : [])).sort()[0] ?? null;
  return { day, year };
}

const values = (rows: Row[], property: string) => rows.filter((row) => row.p === property).map((row) => row.v);

/** Entidades de uma propriedade, uma por QID, com o rótulo no idioma preferido. */
function entities(rows: Row[], property: string, order: [Lang, Lang]): { id: string; name: string; fame: number }[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.p !== property) continue;
    groups.set(row.e, [...(groups.get(row.e) ?? []), row]);
  }
  return [...groups].flatMap(([id, group]) => {
    const name = label(group, order[0]) ?? label(group, order[1]);
    return name ? [{ id, name, fame: group[0]!.n }] : [];
  });
}

const names = (list: { name: string }[]) => [...new Set(list.map((item) => item.name))];

function runtime(rows: Row[]): number | null {
  for (const row of rows) {
    if (row.p !== 'P2047') continue;
    const unit = qid(row.x);
    const amount = Number(row.v);
    const minutes = unit === MINUTE ? amount : unit === SECOND ? amount / 60 : 0;
    if (Math.round(minutes) > 0) return Math.round(minutes);
  }
  return null;
}

function externalIds(rows: Row[], isSeries: boolean): Record<string, string> {
  const ids: Record<string, string> = {};
  const imdb = values(rows, 'P345').find((value) => /^tt\d+$/.test(value));
  // O TMDB numera filmes (P4947) e séries (P4983) separadamente.
  const tmdb = values(rows, isSeries ? 'P4983' : 'P4947').find((value) => /^\d+$/.test(value));
  if (imdb) ids.imdb = imdb;
  if (tmdb) ids.tmdb = tmdb;
  return ids;
}

// ---------------------------------------------------------------- Wikipédia

interface Summary {
  extract: string | null;
  poster: ProviderImage | null;
  url: string | null;
}

interface SummaryBody {
  type?: string;
  extract?: string;
  originalimage?: { source?: string; width?: number; height?: number };
  content_urls?: { desktop?: { page?: string } };
}

function poster(image: SummaryBody['originalimage'], lang: Lang): ProviderImage | null {
  try {
    const url = new URL(image?.source ?? '');
    const file = url.pathname.slice(url.pathname.lastIndexOf('/') + 1);
    // Logotipos (comuns em séries) não são pôster; SVG rasterizado vem de outro host.
    const usable =
      url.protocol === 'https:' &&
      url.hostname === 'upload.wikimedia.org' &&
      /\.(jpe?g|png|webp)$/i.test(file) &&
      !/logo/i.test(file);
    if (!usable) return null;
    url.search = '';
    return { url: url.href, width: image?.width ?? null, height: image?.height ?? null, language: lang };
  } catch {
    return null;
  }
}

async function summary(http: ProviderHttp, lang: Lang, title: string): Promise<Summary | null> {
  let body: SummaryBody;
  try {
    ({ data: body } = await http.request<SummaryBody>({
      url: `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      cacheKey: `wiki:${lang}:${title}`,
      ttlMs: TTL_MS,
    }));
  } catch (error) {
    if (error instanceof ProviderError && error.kind === 'not_found') return null;
    throw error;
  }
  if (body?.type === 'disambiguation') return null;
  const page = body?.content_urls?.desktop?.page;
  return {
    extract: body?.type === 'standard' ? body.extract?.trim() || null : null,
    poster: poster(body?.originalimage, lang),
    url: page?.startsWith(`https://${lang}.wikipedia.org/`) ? page : null,
  };
}

/** "Bacurau (filme)" → "Bacurau", sem mexer em parênteses que fazem parte do título. */
const withoutQualifier = (title: string) =>
  title.replace(/\s+\((?:[^()]*(?:filme|film|série|series|telenovela|anime|TV)\b[^()]*|\d{4})\)$/i, '');

// ---------------------------------------------------------------- busca

interface SearchHit {
  id?: string;
  label?: string;
  description?: string;
}

async function searchEntities(http: ProviderHttp, lang: Lang, title: string): Promise<SearchHit[]> {
  const params = new URLSearchParams({
    action: 'wbsearchentities',
    search: title,
    language: lang,
    uselang: lang === 'pt' ? 'pt-br' : 'en',
    type: 'item',
    limit: '10',
    format: 'json',
  });
  const input = { url: `${API}?${params}`, cacheKey: `search-entities:${lang}:${normalize(title)}`, ttlMs: TTL_MS };
  type Body = { search?: SearchHit[] };
  let response = await http.request<Body>(input);
  // Um erro da API chega como 200: se veio do cache, pergunta de novo.
  if (!Array.isArray(response.data?.search) && response.fromCache) {
    response = await http.request<Body>({ ...input, fresh: true });
  }
  if (!Array.isArray(response.data?.search)) throw bad();
  return response.data.search.filter((hit) => /^Q\d{1,12}$/.test(hit.id ?? ''));
}

async function candidates(
  http: ProviderHttp,
  lang: Lang,
  title: string,
  kind: 'movie' | 'series',
): Promise<ProviderCandidate[]> {
  const hits = await searchEntities(http, lang, title);
  if (!hits.length) return [];
  const ids = hits.map((hit) => hit.id!);
  const rows = await sparql(http, verifyQuery(ids), `verify:${kind}:${[...ids].sort().join(',')}`);
  const wanted = fold(title);
  const found = hits.flatMap((hit) => {
    const own = rows.filter((row) => row.item === hit.id);
    if (!own.some((row) => row.p === (kind === 'movie' ? 'isFilm' : 'isSeries'))) return [];
    const labels = own.filter((row) => row.p === 'label');
    // Alguns rótulos trazem o qualificador da Wikipédia: "Chernobyl (minissérie)".
    const [pt, en] = (['pt', 'en'] as const).map((code) => {
      const value = label(labels, code);
      return value === null ? null : withoutQualifier(value);
    });
    const name = pt ?? en ?? hit.label;
    if (!name) return [];
    const released = dates(own, 'P577');
    const started = dates(own, 'P580');
    const first = started.year !== null && (released.year === null || started.year < released.year) ? started : released;
    const candidate: ProviderCandidate = {
      provider: 'wikidata',
      externalId: hit.id!,
      title: name,
      originalTitle: en && en !== name ? en : null,
      year: first.year,
      overview: hit.description?.trim() || null,
      format: kind === 'movie' ? 'FILM' : 'TV_SERIES',
      imageUrl: null,
      url: `https://www.wikidata.org/wiki/${hit.id}`,
      startDate: first.day,
    };
    const exact = [pt, en, hit.label].some((value) => value && fold(value) === wanted);
    return [{ candidate, exact }];
  });
  // Ordenação estável: rótulo exato primeiro, o resto na ordem da busca.
  return found.sort((a, b) => Number(b.exact) - Number(a.exact)).map((item) => item.candidate);
}

// ---------------------------------------------------------------- obra

export const wikidataAdapter: ProviderAdapter = {
  id: 'wikidata',
  name: 'Wikidata',
  kinds: ['movie', 'series'],
  hosts: ['www.wikidata.org', 'query.wikidata.org', 'pt.wikipedia.org', 'en.wikipedia.org'],
  imageHosts: ['upload.wikimedia.org'],
  attribution,

  async search(http, query) {
    const title = query.title.trim();
    if (!title || query.kind === 'anime') return [];
    for (const lang of languages(query.language, query.fallbackLanguage)) {
      const found = await candidates(http, lang, title, query.kind);
      if (found.length) return found;
    }
    return [];
  },

  async fetch(http, externalId, options) {
    if (!/^Q\d{1,12}$/.test(externalId)) throw new ProviderError('not_found', 'wikidata');
    const order = languages(options?.language, options?.fallbackLanguage);
    const rows = await sparql(http, detailQuery(externalId), `item:${externalId}:${order[0]}`);
    const isSeries = rows.some((row) => row.p === 'isSeries');
    // Inexistente, redirecionado ou que não é filme nem série.
    if (!isSeries && !rows.some((row) => row.p === 'isFilm')) throw new ProviderError('not_found', 'wikidata');

    const labels = rows.filter((row) => row.p === 'label');
    const articles: Partial<Record<Lang, string>> = {};
    for (const row of rows) if (row.p === 'wiki' && (row.x === 'pt' || row.x === 'en')) articles[row.x] = row.v;

    let overview: string | null = null;
    let image: ProviderImage | null = null;
    let page: string | null = null;
    for (const lang of order) {
      const article = articles[lang];
      // O segundo idioma só é consultado para completar o que faltou.
      if (!article || (overview && image)) continue;
      const found = await summary(http, lang, article);
      overview ??= found?.extract ?? null;
      image ??= found?.poster ?? null;
      page ??= found?.url ?? null;
    }

    const titleOf = (lang: Lang) => {
      const article = articles[lang];
      const value = label(labels, lang) ?? article;
      return value ? withoutQualifier(value) : null;
    };
    const preferred = titleOf(order[0]) ?? titleOf(order[1]);
    if (!preferred) throw bad();

    const released = dates(rows, 'P577');
    const started = dates(rows, 'P580');
    const ended = dates(rows, 'P582');
    const startDate = isSeries ? (started.day ?? released.day) : released.day;
    const episodes = Math.max(0, ...values(rows, 'P1113').map(Number).filter(Number.isFinite));

    const credit = (property: string, role: ProviderCredit['role'], limit = Infinity): ProviderCredit[] =>
      entities(rows, property, order)
        .sort((a, b) => b.fame - a.fame)
        .slice(0, limit)
        .map((person, index) => ({
          externalId: person.id,
          name: person.name,
          role,
          character: null,
          imageUrl: null,
          order: index,
        }));
    const producers = names(entities(rows, 'P272', order));

    const entry: ProviderEntry = {
      provider: 'wikidata',
      externalId,
      url: page ?? `https://www.wikidata.org/wiki/${externalId}`,
      format: isSeries ? 'TV_SERIES' : 'FILM',
      kind: isSeries ? 'series' : 'movie',
      episodesCount: isSeries && episodes > 0 ? episodes : null,
      startDate,
      endDate: isSeries ? ended.day : null,
      status: !isSeries ? null : ended.year !== null ? 'Ended' : started.year !== null ? 'Returning Series' : null,
      titles: {
        preferred,
        romaji: null,
        english: label(labels, 'en'),
        native: null,
        synonyms: [...new Set(order.flatMap((lang) => (articles[lang] ? [withoutQualifier(articles[lang])] : [])))].filter(
          (title) => title !== preferred,
        ),
      },
      overview,
      tagline: null,
      genres: names(entities(rows, 'P136', order)),
      studios: producers.length ? producers : names(entities(rows, 'P449', order)),
      countries: names(entities(rows, 'P495', order)),
      ageRating: null,
      runtimeMinutes: runtime(rows),
      ratings: [],
      images: { poster: image, backdrop: null, logo: null },
      credits: [
        ...credit('P57', 'DIRECTOR'),
        ...credit('P161', 'ACTOR', MAX_CAST),
        ...credit('P162', 'PRODUCER', MAX_PRODUCERS),
      ],
      seasons: [],
      relations: [],
      nextEpisode: null,
      attribution,
      complete: overview !== null || (startDate !== null && image !== null),
      trailers: [],
      externalIds: externalIds(rows, isSeries),
    };
    return entry;
  },
};
