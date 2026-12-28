/** Coleta de arquivos escolhidos ou arrastados. Nunca lê o conteúdo: só repassa o objeto `File`. */

// Mesmas extensões de packages/media/src/formats.ts.
const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
};

export const ACCEPT = Object.keys(MIME_BY_EXTENSION)
  .map((extension) => `.${extension}`)
  .join(',');

/** Lista para textos da interface, sempre a partir dos formatos realmente aceitos. */
export const FORMAT_NAMES = Object.keys(MIME_BY_EXTENSION)
  .map((extension) => extension.toUpperCase())
  .join(', ');

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();

export const isSupportedVideo = (name: string) => name.includes('.') && extensionOf(name) in MIME_BY_EXTENSION;

export const mimeTypeOf = (file: { name: string; type: string }) =>
  file.type || MIME_BY_EXTENSION[extensionOf(file.name)] || 'application/octet-stream';

const JUNK_NAMES = new Set(['thumbs.db', 'desktop.ini', '__macosx', '@eadir']);

/** Ocultos e lixo do sistema, inclusive dentro de pastas. */
export const isJunk = (path: string) =>
  path.split('/').some((part) => part.startsWith('.') || JUNK_NAMES.has(part.toLowerCase()));

export interface Candidate {
  file: File;
  /** Só quando veio de uma pasta; sem barra inicial. */
  relativePath?: string;
}

export interface Selection {
  files: Candidate[];
  /** Arquivos ignorados por formato não suportado (lixo do sistema não conta). */
  unsupported: number;
  /** Nomes recusados (formato ou arquivo vazio), para avisar o usuário. */
  rejected?: string[];
}

/** "a, b, c e mais 2": nomes legíveis sem estourar o aviso. */
export const listNames = (names: string[], limit = 4) =>
  names.length > limit ? `${names.slice(0, limit).join(', ')} e mais ${names.length - limit}` : names.join(', ');

export const candidateKey = ({ file, relativePath }: Candidate) =>
  `${relativePath || file.name}:${file.size}:${file.lastModified}`;

/** Filtra e junta à seleção atual, sem repetir `caminho + tamanho + data`. */
export function addToSelection(current: Selection, incoming: Candidate[]): Selection {
  const seen = new Set(current.files.map(candidateKey));
  const files = [...current.files];
  let unsupported = current.unsupported;
  const rejected = [...(current.rejected ?? [])];
  for (const candidate of incoming) {
    const relativePath = candidate.relativePath?.replace(/^\/+/, '') || undefined;
    if (isJunk(relativePath ?? candidate.file.name)) continue;
    if (!isSupportedVideo(candidate.file.name)) {
      unsupported += 1;
      rejected.push(`${relativePath ?? candidate.file.name} (formato não suportado)`);
      continue;
    }
    // O servidor recusa envios sem conteúdo.
    if (candidate.file.size === 0) {
      rejected.push(`${relativePath ?? candidate.file.name} (arquivo vazio)`);
      continue;
    }
    const next = { file: candidate.file, relativePath };
    const key = candidateKey(next);
    if (seen.has(key)) continue;
    seen.add(key);
    files.push(next);
  }
  return { files, unsupported, rejected };
}

export const fromFileList = (list: FileList | File[]): Candidate[] =>
  Array.from(list, (file) => ({ file, relativePath: file.webkitRelativePath || undefined }));

/** Subconjunto de `FileSystemEntry` usado aqui (facilita testar sem DOM). */
export interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  fullPath: string;
  file?: (success: (file: File) => void, failure: (error: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: EntryLike[]) => void, failure: (error: unknown) => void) => void;
  };
}

async function walk(entry: EntryLike, output: Candidate[], failures: string[]): Promise<void> {
  const path = entry.fullPath.replace(/^\/+/, '');
  if (isJunk(path)) return;
  try {
    if (entry.isFile && entry.file) {
      const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
      // Arquivo solto (sem pasta) não precisa de caminho relativo.
      output.push({ file, relativePath: path.includes('/') ? path : undefined });
    } else if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      // `readEntries` entrega em lotes: repetir até vir vazio.
      for (;;) {
        const batch = await new Promise<EntryLike[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, output, failures);
      }
    }
  } catch {
    failures.push(path);
  }
}

export interface Collected {
  files: Candidate[];
  unreadable: number;
  unreadableNames: string[];
}

export async function collectEntries(entries: EntryLike[]): Promise<Collected> {
  const files: Candidate[] = [];
  const failures: string[] = [];
  for (const entry of entries) await walk(entry, files, failures);
  return { files, unreadable: failures.length, unreadableNames: failures };
}

/** Precisa ser chamado de forma síncrona dentro do `drop`: o DataTransfer expira depois. */
export function collectDrop(data: DataTransfer): Promise<Collected> {
  const entries: EntryLike[] = [];
  const loose: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.() as EntryLike | null | undefined;
    if (entry) entries.push(entry);
    else {
      const file = item.getAsFile();
      if (file) loose.push(file);
    }
  }
  if (!entries.length && !loose.length) loose.push(...Array.from(data.files));
  return collectEntries(entries).then((result) => ({
    ...result,
    files: [...result.files, ...fromFileList(loose)],
  }));
}
