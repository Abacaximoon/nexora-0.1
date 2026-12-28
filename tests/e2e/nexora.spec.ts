import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ADMIN = { name: 'Admin E2E', email: 'admin@e2e.local', password: 'NexoraE2E#2026' };
const USER = { name: 'Usuário E2E', email: 'user@e2e.local', password: 'UsuarioE2E#2026' };
const MOVIE_FILE = 'Filme.Teste.2025.1080p.mp4';
const EPISODE_1 = 'Serie.Teste.S01E01.1080p.mkv';
const EPISODE_2 = 'Serie.Teste.S01E02.1080p.mkv';
const EDITED_TITLE = 'Filme Editado E2E';
const INBOX_TITLE = 'Filme da Inbox E2E';

const MEDIA_DIR = process.env.E2E_MEDIA_DIR ?? path.join(tmpdir(), 'opencode', 'nexora-test-media');
const EVIDENCE = path.join('test-results', 'e2e');
const media = (name: string) => path.join(MEDIA_DIR, name);

/** Sessão do administrador reaproveitada entre os testes (evita o limite de logins). */
let adminCookies: Awaited<ReturnType<Page['context']>>['cookies'] extends () => Promise<infer C> ? C : never = [];

const test = base.extend<{ watchPage: void }>({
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
});

async function shot(page: Page, name: string) {
  // Espera o fade de entrada das páginas, senão a captura sai esmaecida.
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('main div[style*="opacity"]')).every((element) => getComputedStyle(element).opacity === '1'),
  );
  await page.screenshot({ path: path.join(EVIDENCE, `${name}.png`) });
}

async function login(page: Page, account: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(account.email);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Bom dia|Boa tarde|Boa noite/);
}

async function asAdmin(page: Page) {
  if (adminCookies.length) {
    await page.context().addCookies(adminCookies);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Bom dia|Boa tarde|Boa noite/);
  } else {
    await login(page, ADMIN);
    adminCookies = await page.context().cookies();
  }
}

async function logout(page: Page, name: string) {
  await page.getByRole('button', { name: `Menu da conta de ${name}` }).first().click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login/);
}

async function choose(page: Page, combobox: Locator, option: string) {
  await combobox.click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

interface LibraryDto {
  id: string;
  name: string;
  roleIds: string[];
  autoOrganize: boolean;
  folders: { path: string }[];
}

async function libraries(page: Page): Promise<LibraryDto[]> {
  const response = await page.request.get('/api/libraries');
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as LibraryDto[] | { libraries?: LibraryDto[]; items?: LibraryDto[] };
  return Array.isArray(body) ? body : (body.libraries ?? body.items ?? []);
}

async function library(page: Page, name: string): Promise<LibraryDto> {
  const found = (await libraries(page)).find((entry) => entry.name === name);
  expect(found, `biblioteca ${name}`).toBeTruthy();
  return found!;
}

async function mediaId(page: Page, title: string): Promise<string> {
  const response = await page.request.get(`/api/search?q=${encodeURIComponent(title)}`);
  const { items } = (await response.json()) as { items: { id: string; title: string }[] };
  const found = items.find((item) => item.title === title);
  expect(found, `mídia ${title}`).toBeTruthy();
  return found!.id;
}

/** Envia pela interface, em modo automático, e devolve a central de transferências aberta. */
async function upload(page: Page, files: string[], libraryName: string) {
  await page.getByRole('banner').getByRole('button', { name: 'Enviar vídeos' }).click();
  const dialog = page.getByRole('dialog', { name: 'Enviar vídeos' });
  await dialog.locator('input[type="file"][accept]').setInputFiles(files);
  await choose(page, dialog.getByRole('combobox', { name: 'Biblioteca de destino' }), libraryName);
  await expect(dialog.getByRole('radio', { name: /Organizar automaticamente/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Iniciar envio' }).click();
  const center = page.getByRole('dialog', { name: 'Transferências' });
  await expect(center).toBeVisible();
  return center;
}

const transferRow = (center: Locator, file: string) => center.getByRole('listitem').filter({ hasText: file });

/** Cópia temporária com outro nome (o conteúdo continua sendo um vídeo real). */
async function withCopy(source: string, name: string, run: (file: string) => Promise<void>) {
  const directory = mkdtempSync(path.join(tmpdir(), 'nexora-e2e-'));
  try {
    const target = path.join(directory, name);
    copyFileSync(media(source), target);
    await run(target);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const videoTime = (page: Page) => page.locator('video').evaluate((video: HTMLVideoElement) => video.currentTime);

async function pauseVideo(page: Page) {
  const video = page.locator('video');
  // Mover o ponteiro reexibe os controles que se escondem sozinhos.
  await page.mouse.move(200, 200);
  await page.mouse.move(300, 250);
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
}

test.describe.serial('Nexora de ponta a ponta', () => {
  test('1. setup inicial pelo assistente', async ({ page }) => {
    const status = await (await page.request.get('/api/setup/status')).json();
    expect(status.needsSetup, 'o servidor precisa estar limpo (needsSetup: true)').toBe(true);

    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    const title = page.getByRole('heading', { level: 1 });
    const next = page.getByRole('button', { name: 'Avançar' });
    const step = async (name: string) => {
      await expect(title).toHaveText(name);
    };

    await step('Idioma');
    await expect(page.getByRole('combobox', { name: 'Idioma preferido' })).toContainText('Português (Brasil)');
    await next.click();

    await step('Servidor');
    await page.getByLabel('Nome do servidor').fill('Nexora E2E');
    await next.click();

    await step('Administrador');
    await page.getByLabel('Nome', { exact: true }).fill(ADMIN.name);
    await page.getByLabel('E-mail').fill(ADMIN.email);
    await page.getByLabel('Senha', { exact: true }).fill(ADMIN.password);
    await page.getByLabel('Confirmar senha', { exact: true }).fill(ADMIN.password);
    await next.click();

    await step('Diretórios');
    const root = page.getByRole('checkbox', { name: /nexora-e2e[\\/]media/ });
    await root.click();
    await expect(root).toBeChecked();
    await next.click();

    await step('Armazenamento');
    await expect(page.locator('form')).toContainText('Leitura e escrita');
    await next.click();

    await step('Bibliotecas');
    for (const [index, entry] of [
      { name: 'Filmes', type: 'Filmes', folder: 'filmes' },
      { name: 'Séries', type: 'Séries', folder: 'series' },
    ].entries()) {
      await page.getByRole('button', { name: 'Adicionar biblioteca' }).click();
      const fields = page.locator('form fieldset').nth(index);
      await fields.getByLabel('Nome', { exact: true }).fill(entry.name);
      await choose(page, fields.getByRole('combobox', { name: 'Tipo' }), entry.type);
      await fields.getByLabel('Subpasta (opcional)').fill(entry.folder);
      await choose(page, fields.getByRole('combobox', { name: 'Organização automática' }), 'Ligado');
      // Sem monitoramento: a indexação do 3º episódio deve vir do "Escanear".
      await choose(page, fields.getByRole('combobox', { name: 'Monitorar novos arquivos' }), 'Desligado');
    }
    await next.click();

    for (const name of ['Organização', 'Metadados', 'Hardware', 'Transcodificação', 'Aparência']) {
      await step(name);
      await next.click();
    }

    await step('Revisão');
    await expect(page.locator('form')).toContainText('Filmes (Filmes)');
    await expect(page.locator('form')).toContainText('Séries (Séries)');
    await shot(page, '01-setup-revisao');
    await page.getByRole('button', { name: 'Concluir' }).click();

    await expect(title).toContainText(/(Bom dia|Boa tarde|Boa noite), Admin/);
    await expect(page).not.toHaveURL(/setup/);
    await page.goto('/setup');
    await expect(page).not.toHaveURL(/setup/);
    expect((await libraries(page)).map((entry) => [entry.name, entry.autoOrganize]).sort()).toEqual([
      ['Filmes', true],
      ['Séries', true],
    ]);
    adminCookies = await page.context().cookies();
    await shot(page, '02-inicio-apos-setup');
  });

  test('2. upload de filme, edição, favoritos e minha lista', async ({ page }) => {
    await asAdmin(page);
    const center = await upload(page, [media(MOVIE_FILE)], 'Filmes');
    const row = transferRow(center, MOVIE_FILE);
    await expect(row).toContainText('Concluído', { timeout: 60_000 });
    await shot(page, '03-central-transferencias');
    await row.getByRole('link', { name: 'Abrir' }).click();

    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('Filme Teste');
    await page.getByRole('button', { name: 'Editar', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar metadados' });
    await dialog.getByLabel('Título', { exact: true }).fill(EDITED_TITLE);
    await dialog.getByLabel('Ano', { exact: true }).fill('2025');
    await dialog.getByLabel('Sinopse').fill('Sinopse escrita pelo teste de ponta a ponta.');
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(dialog).toBeHidden();
    await expect(heading).toHaveText(EDITED_TITLE);
    await expect(page.getByRole('region', { name: 'Sinopse' })).toContainText('teste de ponta a ponta');

    for (const [button, endpoint] of [
      ['Favorito', 'favorite'],
      ['Minha lista', 'watchlist'],
    ] as const) {
      const toggle = page.getByRole('article').getByRole('button', { name: button, exact: true });
      const saved = page.waitForResponse((response) => response.url().endsWith(`/${endpoint}`) && response.request().method() === 'PUT');
      await toggle.click();
      expect((await saved).ok()).toBeTruthy();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    await shot(page, '04-detalhe-filme');

    await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Filmes', exact: true }).click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Filmes');
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
    await shot(page, '05-biblioteca-filmes');
    await page.goto('/favorites');
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
    await page.goto('/list');
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
  });

  test('3. player, progresso, retomada e histórico', async ({ page }) => {
    await asAdmin(page);
    const id = await mediaId(page, EDITED_TITLE);
    await page.goto(`/media/${id}`);
    const detail = page.getByRole('article');
    await detail.getByRole('link', { name: 'Assistir', exact: true }).click();
    await page.getByRole('button', { name: 'Assistir', exact: true }).click();
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 1.2, undefined, { polling: 50 });
    await shot(page, '06-player');
    await pauseVideo(page);
    await expect
      .poll(async () => (await (await page.request.get(`/api/media/${id}`)).json()).progress?.positionSeconds ?? 0)
      .toBeGreaterThan(1);

    await page.getByRole('link', { name: 'Voltar', exact: true }).click();
    const resume = detail.getByRole('link', { name: /^Continuar de/ });
    await expect(resume).toBeVisible();
    await page.reload();
    await resume.click();
    const resumeButton = page.getByRole('button', { name: /^Continuar de/ });
    await expect(resumeButton).toBeVisible();
    await shot(page, '07-player-retomada');
    await resumeButton.click();
    await expect.poll(() => videoTime(page), { intervals: [50, 100] }).toBeGreaterThan(0.5);
    await pauseVideo(page);

    await page.goto('/history');
    // `exact`: a linha também tem o link "Continuar: <título>".
    await expect(page.getByRole('main').getByRole('link', { name: EDITED_TITLE, exact: true })).toBeVisible();
    await expect(page.getByRole('main')).toContainText('parou em');
  });

  test('4. série: dois episódios', async ({ page }) => {
    await asAdmin(page);
    const center = await upload(page, [media(EPISODE_1), media(EPISODE_2)], 'Séries');
    for (const file of [EPISODE_1, EPISODE_2]) {
      await expect(transferRow(center, file)).toContainText('Concluído', { timeout: 60_000 });
    }
    await transferRow(center, EPISODE_1).getByRole('link', { name: 'Abrir' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Serie Teste');
    const episodes = page.getByRole('region', { name: 'Episódios' });
    await expect(episodes.getByRole('heading', { level: 2 })).toHaveText('Temporada 1');
    await expect(episodes.getByRole('link', { name: /^Assistir episódio 1:/ })).toBeVisible();
    await expect(episodes.getByRole('link', { name: /^Assistir episódio 2:/ })).toBeVisible();
    await expect(episodes.getByText('Indisponível')).toHaveCount(0);
    await shot(page, '08-serie');
  });

  test('5. caixa de entrada: revisar e salvar na biblioteca', async ({ page }) => {
    await asAdmin(page);
    const name = 'Filme.Sem.Ano.1080p.mp4';
    await withCopy(MOVIE_FILE, name, async (file) => {
      const center = await upload(page, [file], 'Filmes');
      const row = transferRow(center, name);
      await expect(row).toContainText('Aguardando organização', { timeout: 60_000 });
      await row.getByRole('link', { name: 'Abrir na Caixa de entrada' }).click();
    });
    await expect(page).toHaveURL(/\/inbox\?item=/);
    const panel = page.getByRole('region', { name: 'Detalhes do item' });
    await expect(panel.getByRole('heading', { name })).toBeVisible();
    await expect(panel.locator('video')).toBeVisible();
    await panel.getByLabel('Título', { exact: true }).fill(INBOX_TITLE);
    await panel.getByLabel('Ano', { exact: true }).fill('2024');
    await shot(page, '09-inbox');
    const itemId = new URL(page.url()).searchParams.get('item')!;
    const refreshed = page.waitForResponse(
      (response) => response.url().endsWith(`/api/inbox/${itemId}`) && response.request().method() === 'GET',
    );
    await panel.getByRole('button', { name: 'Salvar alterações' }).click();
    await refreshed;
    await expect(panel.getByLabel('Título', { exact: true })).toHaveValue(INBOX_TITLE);
    await panel.getByRole('button', { name: 'Salvar na biblioteca' }).click();
    await expect(panel).toContainText('Este item já foi importado');
    await panel.getByRole('link', { name: 'Abrir mídia' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(INBOX_TITLE);
    await page.goto(`/libraries/${(await library(page, 'Filmes')).id}`);
    await expect(page.getByRole('heading', { level: 3, name: INBOX_TITLE })).toBeVisible();
  });

  test('6. caixa de entrada: ignorar e restaurar', async ({ page }) => {
    await asAdmin(page);
    const name = 'Sem.Identificacao.1080p.mp4';
    await withCopy(MOVIE_FILE, name, async (file) => {
      const center = await upload(page, [file], 'Filmes');
      const row = transferRow(center, name);
      await expect(row).toContainText('Aguardando organização', { timeout: 60_000 });
      await row.getByRole('link', { name: 'Abrir na Caixa de entrada' }).click();
    });
    const panel = page.getByRole('region', { name: 'Detalhes do item' });
    await panel.getByRole('button', { name: 'Ignorar / mover para lixeira' }).click();
    await page.getByRole('dialog', { name: 'Ignorar este item?' }).getByRole('button', { name: 'Ignorar item' }).click();
    await expect(page).not.toHaveURL(/item=/);

    await choose(page, page.getByRole('combobox', { name: 'Filtrar por situação' }), 'Ignorado');
    await page.getByRole('main').getByRole('button', { name: new RegExp(name.replaceAll('.', '\\.')) }).click();
    await expect(panel).toContainText('Este item foi ignorado');
    await shot(page, '10-inbox-ignorado');
    await panel.getByRole('button', { name: 'Restaurar item' }).click();
    await expect(panel.getByRole('button', { name: 'Salvar na biblioteca' })).toBeVisible();
    await expect(panel).toContainText('Precisa de revisão');
  });

  test('7. explorar, visão geral e jobs', async ({ page }) => {
    await asAdmin(page);
    await page.goto('/explore');
    await page.getByRole('searchbox', { name: 'Buscar' }).fill(EDITED_TITLE);
    await expect(page).toHaveURL(/q=Filme/);
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
    await expect(page.getByRole('main').getByRole('status')).toHaveText('1 resultado');
    await shot(page, '11-explorar');

    await page.goto('/admin');
    const numbers = page.getByRole('region', { name: 'Números do acervo' });
    for (const [label, minimum] of [
      ['Bibliotecas', 2],
      ['Filmes', 1],
      ['Séries', 1],
      ['Capacidade total', 1],
    ] as const) {
      const card = numbers.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) });
      // "Capacidade total" vem formatada (ex.: "930 GB"); as demais são contagens.
      await expect.poll(async () => parseFloat((await card.locator('dd').innerText()).replace(/\./g, ''))).toBeGreaterThanOrEqual(minimum);
    }
    await shot(page, '12-admin-visao-geral');

    await page.goto('/admin/jobs');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: 'Importação' }).first()).toBeVisible();
    await expect(main.getByRole('listitem').filter({ hasText: 'Importação' }).first()).toContainText('Concluído');
    await shot(page, '13-admin-jobs');
  });

  test('8. escanear pasta encontra o terceiro episódio', async ({ page }) => {
    await asAdmin(page);
    const series = await library(page, 'Séries');
    const folder = series.folders[0]!.path;
    expect(folder).toMatch(/nexora-e2e[\\/]media[\\/]series$/);
    const target = path.join(folder, 'Serie.Teste.S01E03.1080p.mkv');
    copyFileSync(media(EPISODE_1), target);
    // O scan ignora arquivos modificados há poucos segundos (cópia em andamento).
    const past = new Date(Date.now() - 60_000);
    utimesSync(target, past, past);

    await page.goto('/admin/libraries');
    await page.getByRole('button', { name: /^Escanear\s*Séries$/ }).click();
    await expect(page.getByText('Escaneamento enfileirado').first()).toBeVisible();
    await page.goto('/admin/jobs');
    await choose(page, page.getByRole('combobox', { name: 'Filtrar por tipo' }), 'Escaneamento');
    const job = page.getByRole('main').getByRole('listitem').first();
    await expect(job).toContainText('Concluído', { timeout: 60_000 });
    await expect(job).toContainText('encontrados');
    await shot(page, '14-scan-concluido');

    await page.goto(`/media/${await mediaId(page, 'Serie Teste')}`);
    await expect(page.getByRole('link', { name: /^Assistir episódio 3:/ })).toBeVisible();
    await shot(page, '15-serie-3-episodios');
  });

  test('9. usuário comum, acesso às bibliotecas e permissões', async ({ page }) => {
    await asAdmin(page);
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Novo usuário' }).click();
    const form = page.getByRole('dialog', { name: 'Novo usuário' });
    await form.getByLabel('Nome', { exact: true }).fill(USER.name);
    await form.getByLabel('E-mail').fill(USER.email);
    await form.getByLabel('Senha', { exact: true }).fill(USER.password);
    await choose(page, form.getByRole('combobox', { name: 'Papel' }), 'User');
    await form.getByRole('button', { name: 'Salvar' }).click();
    await expect(form).toBeHidden();
    await expect(page.getByRole('main')).toContainText(USER.email);

    await page.goto('/admin/libraries');
    for (const name of ['Filmes', 'Séries']) {
      await page.getByRole('button', { name: `Editar ${name}`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Editar biblioteca' });
      const access = dialog.getByRole('checkbox', { name: 'User', exact: true });
      await access.click();
      await expect(access).toBeChecked();
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(dialog).toBeHidden();
      expect((await library(page, name)).roleIds).toHaveLength(2);
    }

    await logout(page, ADMIN.name);
    adminCookies = [];
    await login(page, USER);
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await expect(nav.getByRole('link', { name: 'Filmes', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Séries', exact: true })).toBeVisible();
    for (const item of ['Visão geral', 'Gerenciar bibliotecas', 'Processamento', 'Usuários e papéis']) {
      await expect(nav.getByRole('link', { name: item })).toHaveCount(0);
    }
    await nav.getByRole('link', { name: 'Filmes', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Filmes');
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
    await shot(page, '16-usuario-biblioteca');

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: '403 · Acesso negado' })).toBeVisible();
    expect((await page.request.get('/api/admin/overview')).status()).toBe(403);
    await shot(page, '17-usuario-403');

    await logout(page, USER.name);
    await login(page, ADMIN);
    adminCookies = await page.context().cookies();
  });
});

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('10. telas principais sem rolagem horizontal e navegação móvel', async ({ page }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    for (const [route, heading, file] of [
      ['/', /Bom dia|Boa tarde|Boa noite/, 'm-inicio'],
      ['/explore', 'Explorar', 'm-explorar'],
      [`/libraries/${films.id}`, 'Filmes', 'm-biblioteca'],
      ['/inbox', 'Caixa de entrada', 'm-inbox'],
      ['/admin', 'Visão geral', 'm-admin'],
    ] as const) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
      // Mede depois de os dados chegarem, não só o esqueleto.
      await expect(page.getByRole('status', { name: /Carregando/ })).toHaveCount(0);
      await expect(page.locator('.skeleton')).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `rolagem horizontal em ${route}`,
      ).toBeLessThanOrEqual(1);
      await expect(page.getByRole('navigation', { name: 'Atalhos' })).toBeVisible();
      await shot(page, file);
    }
    await page.getByRole('button', { name: 'Mais' }).click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu.getByRole('link', { name: 'Caixa de entrada' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Processamento' })).toBeVisible();
    await shot(page, 'm-menu');
  });
});
