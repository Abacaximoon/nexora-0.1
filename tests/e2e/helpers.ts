/**
 * Apoio compartilhado do E2E. Todos os vídeos são fixtures sintéticas (geradas com FFmpeg)
 * e todas as contas são sorteadas a cada execução.
 */
import { test as base, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Mesma regra de displayVersion: "0.4.0-beta.1" -> "Nexora 0.4.0 Beta". O Playwright roda na raiz.
const [core, pre] = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version.split('-', 2);
const label = pre?.split('.')[0];
export const VERSION_NAME = ['Nexora', core, label && label.charAt(0).toUpperCase() + label.slice(1)]
  .filter(Boolean)
  .join(' ');
export const SYSTEM_NAME = 'Não classificados';
export const MOVIE_FILE = 'Filme.Teste.2025.1080p.mp4';
export const EPISODE_1 = 'Serie.Teste.S01E01.1080p.mkv';
export const EPISODE_2 = 'Serie.Teste.S01E02.1080p.mkv';
/** Só pastas de teste: o E2E grava arquivos na raiz de mídia do servidor. */
export const E2E_ROOT = /[\\/]nexora-e2e[^\\/]*[\\/]media$/;
export const MEDIA_DIR = process.env.E2E_MEDIA_DIR ?? path.join(tmpdir(), 'opencode', 'nexora-test-media');
export const EVIDENCE = path.join('test-results', 'e2e');
export const media = (name: string) => path.join(MEDIA_DIR, name);
export const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function account(label: string, name: string) {
  return {
    name,
    email: `${label}-${randomBytes(6).toString('hex')}@e2e.local`,
    // Prefixo e sufixo garantem letras + números/símbolos exigidos pela política de senha.
    password: `Aa1!${randomBytes(18).toString('base64url')}`,
  };
}

export const test = base.extend<{ watchPage: void; workdir: string }>({
  watchPage: [
    async ({ page }, use, info) => {
      mkdirSync(EVIDENCE, { recursive: true });
      const log = (line: string) => appendFileSync(path.join(EVIDENCE, 'console.log'), `[${info.title}] ${line}\n`);
      const crashes: string[] = [];
      page.on('pageerror', (error) => {
        crashes.push(error.message);
        log(`pageerror: ${error.message}`);
      });
      page.on('console', (message) => message.type() === 'error' && log(`console: ${message.text()} ${message.location().url}`));
      page.on('response', (response) => response.status() >= 400 && log(`HTTP ${response.status()} ${response.url()}`));
      await use();
      // 4xx esperados ficam só no registro; exceção não tratada na página reprova.
      expect(crashes, 'erros de JavaScript na página').toEqual([]);
    },
    { auto: true },
  ],
  /** Pasta temporária do teste; só é apagada depois que ele termina (o envio lê o arquivo aos poucos). */
  // O Playwright exige desestruturar o primeiro argumento, mesmo sem dependências.
  // eslint-disable-next-line no-empty-pattern
  workdir: async ({}, use) => {
    const directory = mkdtempSync(path.join(tmpdir(), 'nexora-e2e-files-'));
    try {
      await use(directory);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
});

/**
 * Cópia de um vídeo sintético com checksum único: acrescenta um elemento de preenchimento
 * válido no contêiner (box `free` no MP4, `Void` no Matroska), sem afetar a reprodução.
 */
export function uniqueVideo(source: string, directory: string, relative: string): string {
  const target = path.join(directory, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(media(source), target);
  const header = relative.endsWith('.mkv') ? Buffer.from([0xec, 0x90]) : Buffer.from([0, 0, 0, 24, 0x66, 0x72, 0x65, 0x65]);
  appendFileSync(target, Buffer.concat([header, randomBytes(16)]));
  return target;
}

export async function shot(page: Page, name: string) {
  // Espera o fade de entrada das páginas, senão a captura sai esmaecida.
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('main div[style*="opacity"]')).every((element) => getComputedStyle(element).opacity === '1'),
  );
  await page.screenshot({ path: path.join(EVIDENCE, `${name}.png`) });
}

export async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Início');
}

export async function logout(page: Page, name: string) {
  await page.getByRole('button', { name: `Menu da conta de ${name}` }).first().click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login/);
}

export async function choose(page: Page, combobox: Locator, option: string | RegExp) {
  await combobox.click();
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
}

// ---------------------------------------------------------------- contratos da API

export interface LibraryDto {
  id: string;
  name: string;
  type: string;
  isSystem: boolean;
  itemCount: number;
  roleIds: string[];
  autoOrganize: boolean;
  folders: { path: string; storageLocationId: string }[];
}

export interface UploadDto {
  id: string;
  fileName: string;
  status: string;
  libraryId: string | null;
  mode: 'auto' | 'inbox';
  processing: { inboxFileId: string | null; inboxStatus: string | null; mediaItemId: string | null } | null;
}

export interface Preferences {
  uiVariant: 'MINIMAL' | 'BETA';
  uiVariantOverride: 'MINIMAL' | 'BETA' | null;
  accentColor: string;
  reduceMotion: boolean;
  defaultLibraryId: string | null;
  hideEmptySystemLibrary: boolean;
  duplicatePolicy: 'REVIEW' | 'SKIP';
}

/** O guard do servidor confere `Origin` em métodos não seguros. */
export const originHeader = (page: Page) => ({ Origin: new URL(page.url()).origin });

export async function getJson<T>(request: APIRequestContext, url: string): Promise<T> {
  const response = await request.get(url);
  expect(response.ok(), `GET ${url} -> ${response.status()}`).toBeTruthy();
  return (await response.json()) as T;
}

export async function libraries(page: Page): Promise<LibraryDto[]> {
  return getJson<LibraryDto[]>(page.request, '/api/libraries');
}

export async function library(page: Page, name: string): Promise<LibraryDto> {
  const found = (await libraries(page)).find((entry) => entry.name === name);
  expect(found, `biblioteca ${name}`).toBeTruthy();
  return found!;
}

export async function systemLibrary(page: Page): Promise<LibraryDto> {
  const found = (await libraries(page)).filter((entry) => entry.isSystem);
  expect(found.map((entry) => entry.name)).toEqual([SYSTEM_NAME]);
  return found[0]!;
}

/** A biblioteca do sistema é liberada para exatamente os papéis que podem enviar. */
export async function expectUploadRoles(page: Page) {
  const roles = await getJson<{ id: string; permissions: string[] }[]>(page.request, '/api/admin/roles');
  const uploaders = roles.filter((role) => role.permissions.includes('media.upload')).map((role) => role.id);
  expect([...(await systemLibrary(page)).roleIds].sort()).toEqual(uploaders.sort());
}

export async function findMedia(page: Page, title: string) {
  const { items } = await getJson<{ items: { id: string; title: string }[] }>(
    page.request,
    `/api/search?q=${encodeURIComponent(title)}`,
  );
  return items.filter((item) => item.title === title);
}

export async function mediaId(page: Page, title: string): Promise<string> {
  const [found] = await findMedia(page, title);
  expect(found, `mídia ${title}`).toBeTruthy();
  return found!.id;
}

export const mediaLibraryId = async (page: Page, id: string) =>
  (await getJson<{ libraryId: string }>(page.request, `/api/media/${id}`)).libraryId;

export async function preferences(page: Page): Promise<Preferences> {
  return (await getJson<{ user: { preferences: Preferences } }>(page.request, '/api/auth/me')).user.preferences;
}

export async function patchPreferences(page: Page, data: Partial<Preferences>) {
  const response = await page.request.patch('/api/auth/preferences', { data, headers: originHeader(page) });
  expect(response.ok(), `PATCH preferences -> ${response.status()}`).toBeTruthy();
}

export const uploadsNamed = async (page: Page, fileName: string) =>
  (await getJson<{ items: UploadDto[] }>(page.request, '/api/uploads?limit=100')).items.filter(
    (item) => item.fileName === fileName,
  );

/** Espera o servidor terminar de processar o envio mais recente com esse nome. */
export async function settledUpload(page: Page, fileName: string): Promise<UploadDto> {
  let found: UploadDto | undefined;
  await expect
    .poll(
      async () => {
        [found] = await uploadsNamed(page, fileName);
        return found?.status ?? 'AUSENTE';
      },
      { message: `processamento de ${fileName}`, timeout: 60_000 },
    )
    .toMatch(/^(COMPLETED|FAILED|CANCELLED)$/);
  return found!;
}

/** Prepara um item da Caixa de entrada pelo protocolo tus (`mode=inbox`), sem depender da UI de envio. */
export async function seedInbox(page: Page, file: string, libraryId: string): Promise<string> {
  const name = path.basename(file);
  const body = readFileSync(file);
  const metadata = Object.entries({ filename: name, mode: 'inbox', libraryId })
    .map(([key, value]) => `${key} ${Buffer.from(value).toString('base64')}`)
    .join(',');
  const headers = { ...originHeader(page), 'Tus-Resumable': '1.0.0' };
  const created = await page.request.post('/api/uploads', {
    headers: { ...headers, 'Upload-Length': String(body.length), 'Upload-Metadata': metadata },
  });
  expect(created.status()).toBe(201);
  const sent = await page.request.patch(created.headers()['location']!, {
    headers: { ...headers, 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' },
    data: body,
  });
  expect(sent.status()).toBe(204);
  const upload = await settledUpload(page, name);
  expect(upload.processing?.inboxFileId, 'item na Caixa de entrada').toBeTruthy();
  return upload.processing!.inboxFileId!;
}

// ---------------------------------------------------------------- interface de envio

/** Cartão de biblioteca (destino de envio e de movimentação) na área principal. */
export const libraryCard = (page: Page, id: string) => page.getByRole('main').locator(`[data-upload-library-id="${id}"]`).first();

export const noSendDialog = (page: Page) =>
  expect(page.getByRole('dialog', { name: /^(Envio manual|Enviar vídeos)$/ })).toHaveCount(0);

export const transferPanel = (page: Page) =>
  page
    .getByRole('region', { name: /^Transferências/ })
    .or(page.getByRole('dialog', { name: /^Transferências/ }))
    .first();

export const transferRow = (page: Page, file: string) => transferPanel(page).getByRole('listitem').filter({ hasText: file });

export async function expectDone(page: Page, file: string) {
  await expect(transferRow(page, file)).toContainText('Concluído', { timeout: 60_000 });
}

/** Abre a biblioteca e envia pelo seletor nativo dela: começa direto, sem modal. */
export async function uploadInto(page: Page, libraryId: string, files: string | string[], button = 'Enviar arquivos') {
  await page.goto(`/libraries/${libraryId}`);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('main').getByRole('button', { name: button, exact: true }).first().click();
  await (await chooser).setFiles(files);
  await noSendDialog(page);
  await expect(transferPanel(page)).toBeVisible();
}

/**
 * Arraste nativo (CDP, só Chromium): arquivos e pastas reais chegam ao `drop` como viriam do
 * sistema operacional, inclusive com `webkitGetAsEntry` para percorrer diretórios.
 */
export async function nativeDrop(page: Page, target: Locator, paths: string[]) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box, 'alvo do arraste visível').toBeTruthy();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files: paths.map((entry) => path.resolve(entry)), dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await session.send('Input.dispatchDragEvent', { type, x, y, data });
  }
  await session.detach();
}

/**
 * Segura os blocos (PATCH) no navegador para controlar o envio sem esperas fixas nem arquivos grandes.
 * `held()` conta quantos PATCH já foram retidos; `drop()` derruba os retidos como queda de rede;
 * `release()` libera os retidos e os próximos.
 */
export async function holdUploads(page: Page) {
  const waiting = new Set<(abort: boolean) => void>();
  let total = 0;
  let open = false;
  const flush = (abort: boolean) => {
    for (const resume of waiting) resume(abort);
    waiting.clear();
  };
  await page.route(/\/api\/uploads\/[^/?]+$/, async (route) => {
    let abort = false;
    if (route.request().method() === 'PATCH' && !open) {
      total += 1;
      abort = await new Promise<boolean>((resolve) => waiting.add(resolve));
    }
    // A requisição pode já ter sido abortada por pausa, cancelamento ou recarregamento.
    await (abort ? route.abort('internetdisconnected') : route.continue()).catch(() => undefined);
  });
  return {
    held: () => total,
    drop: () => flush(true),
    release: () => {
      open = true;
      flush(false);
    },
  };
}

/** Abre o painel de transferências (minimizado ou fechado). */
export async function openTransfers(page: Page) {
  await page
    .getByRole('button', { name: /^(Expandir|Restaurar) transferências/i })
    .or(page.getByRole('banner').getByRole('button', { name: /^Transferências/ }))
    .first()
    .click();
  await expect(transferPanel(page)).toBeVisible();
}

export async function cancelTransfer(page: Page, file: string) {
  const row = transferRow(page, file);
  await row.getByRole('button', { name: 'Cancelar', exact: true }).click();
  // Só há confirmação quando já existem bytes enviados.
  const confirm = page.getByRole('dialog', { name: 'Cancelar envio?' });
  await expect(confirm.or(row.getByText('Cancelado')).first()).toBeVisible();
  if (await confirm.isVisible()) await confirm.getByRole('button', { name: 'Cancelar envio' }).click();
  await expect(row).toContainText('Cancelado');
}
