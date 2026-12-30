/** Download e cache das imagens dos provedores: só HTTPS, host da lista, JPEG ou PNG de verdade. */
import { ENGINE_PROVIDERS, type EngineProviderId } from '@nexora/shared';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { APP_VERSION } from '../core/version';
import { testAddress } from './http';

export const ENGINE_PREVIEWS = 'engine-preview';
export const ENGINE_USER_AGENT = `Nexora/${APP_VERSION} (servidor de mídia auto-hospedado; identificação de metadados)`;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const EXTENSIONS = ['jpg', 'png'] as const;
type Extension = (typeof EXTENSIONS)[number];

const IMAGE_PATH = new RegExp(`^(${ENGINE_PROVIDERS.join('|')})/[0-9a-f]{32}\\.(jpg|png)$`);
export const isEngineImagePath = (localPath: string | null | undefined): boolean => IMAGE_PATH.test(localPath ?? '');

export function sniffImage(data: Uint8Array): Extension | null {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'png';
  return null;
}

async function existing(base: string): Promise<{ extension: Extension; bytes: number } | null> {
  for (const extension of EXTENSIONS) {
    const file = `${base}.${extension}`;
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) continue;
    // Reaproveitada: volta a ser "recente" para a limpeza não a apagar antes da linha no banco.
    const now = new Date();
    await utimes(file, now, now).catch(() => undefined);
    return { extension, bytes: info.size };
  }
  return null;
}

export class MetadataImageStore {
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;
  private readonly testUrls: Partial<Record<EngineProviderId, string>>;

  constructor(
    private readonly cacheDir: string,
    opts: { fetchImpl?: typeof fetch; userAgent?: string; testUrls?: Partial<Record<EngineProviderId, string>> } = {},
  ) {
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
    this.userAgent = opts.userAgent ?? ENGINE_USER_AGENT;
    this.testUrls = opts.testUrls ?? {};
  }

  /** null em qualquer falha: uma imagem que não baixa não derruba a identificação. */
  async downloadArtwork(
    provider: EngineProviderId,
    allowedHosts: readonly string[],
    url: string,
    opts: { fresh?: boolean } = {},
  ): Promise<{ localPath: string; bytes: number } | null> {
    const stored = await this.store(provider, provider, allowedHosts, url, opts.fresh === true);
    return stored ? { localPath: `${provider}/${stored.file}`, bytes: stored.bytes } : null;
  }

  /** Miniatura de resultado de busca; `file` é só o nome do arquivo. */
  async downloadPreview(
    provider: EngineProviderId,
    allowedHosts: readonly string[],
    url: string,
  ): Promise<{ file: string } | null> {
    const stored = await this.store(path.join(ENGINE_PREVIEWS, provider), provider, allowedHosts, url, false);
    return stored ? { file: stored.file } : null;
  }

  private async store(
    folder: string,
    provider: EngineProviderId,
    allowedHosts: readonly string[],
    url: string,
    fresh: boolean,
  ): Promise<{ file: string; bytes: number } | null> {
    try {
      // O provedor vira nome de pasta.
      if (!(ENGINE_PROVIDERS as readonly string[]).includes(provider) || !allowed(url, allowedHosts)) return null;
      const name = createHash('sha256').update(url).digest('hex').slice(0, 32);
      const base = path.join(this.cacheDir, folder, name);
      if (!fresh) {
        const found = await existing(base);
        if (found) return { file: `${name}.${found.extension}`, bytes: found.bytes };
      }
      const data = await this.download(url, allowedHosts, this.testUrls[provider]);
      const extension = data && sniffImage(data);
      if (!data || !extension) return null;
      await mkdir(path.dirname(base), { recursive: true });
      const temporary = `${base}.tmp-${randomUUID()}.${extension}`;
      try {
        await writeFile(temporary, data, { flag: 'wx' });
        await rename(temporary, `${base}.${extension}`);
      } finally {
        await rm(temporary, { force: true });
      }
      return { file: `${name}.${extension}`, bytes: data.byteLength };
    } catch {
      return null;
    }
  }

  private async download(start: string, allowedHosts: readonly string[], testUrl?: string): Promise<Buffer | null> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let url = start;
    for (let hops = 0; hops <= MAX_REDIRECTS; hops += 1) {
      const response = await this.fetchImpl(testAddress(new URL(url), testUrl), {
        redirect: 'manual',
        signal,
        headers: { accept: 'image/jpeg, image/png', 'user-agent': this.userAgent },
      });
      const location = response.headers.get('location');
      if ([301, 302, 303, 307, 308].includes(response.status) && location) {
        await response.body?.cancel().catch(() => undefined);
        const next = new URL(location, url).href;
        if (!allowed(next, allowedHosts)) return null;
        url = next;
        continue;
      }
      // O tipo declarado não decide: a assinatura do arquivo é conferida depois. HTML e SVG já saem aqui.
      const type = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (!response.ok || /^text\/|svg|webp/.test(type) || Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength;
        if (size > MAX_IMAGE_BYTES) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }
    return null;
  }
}

function allowed(address: string, hosts: readonly string[]): boolean {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && hosts.includes(url.hostname);
  } catch {
    return false;
  }
}

/** Apaga miniaturas de busca antigas. */
export async function removeStalePreviews(
  cacheDir: string,
  maxAgeMs = 7 * 86_400_000,
  now = Date.now(),
): Promise<number> {
  let removed = 0;
  for (const provider of ENGINE_PROVIDERS) {
    const directory = path.join(cacheDir, ENGINE_PREVIEWS, provider);
    for (const name of await readdir(directory).catch(() => [])) {
      const file = path.join(directory, name);
      const info = await stat(file).catch(() => null);
      if (info?.isFile() && now - info.mtimeMs > maxAgeMs) {
        await rm(file, { force: true });
        removed += 1;
      }
    }
  }
  return removed;
}
