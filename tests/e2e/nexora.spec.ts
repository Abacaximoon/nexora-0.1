import { expect, type Locator, type Page } from '@playwright/test';
import { copyFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  account,
  cancelTransfer,
  choose,
  E2E_ROOT,
  EPISODE_1,
  EPISODE_2,
  escapeRegExp,
  expectDone,
  expectUploadRoles,
  findMedia,
  getJson,
  holdUploads,
  libraries,
  library,
  libraryCard,
  login,
  logout,
  media,
  mediaId,
  mediaLibraryId,
  MOVIE_FILE,
  nativeDrop,
  noSendDialog,
  openTransfers,
  originHeader,
  patchPreferences,
  preferences,
  seedInbox,
  settledUpload,
  shot,
  SYSTEM_NAME,
  systemLibrary,
  test,
  transferPanel,
  transferRow,
  uniqueVideo,
  uploadInto,
  uploadsNamed,
  VERSION_NAME,
} from './helpers';

const ADMIN = account('admin', 'Admin E2E');
const USER = account('user', 'Usuário E2E');
const GUEST = account('guest', 'Convidado E2E');
const EDITED_TITLE = 'Filme Editado E2E';
const INBOX_TITLE = 'Filme da Inbox E2E';

/** Raiz informada pelo próprio servidor antes do setup (depois ele deixa de expô-la). */
let mediaRoot = '';

/** Sessão do administrador reaproveitada entre os testes (evita o limite de logins). */
let adminCookies: Awaited<ReturnType<Page['context']>>['cookies'] extends () => Promise<infer C> ? C : never = [];

async function asAdmin(page: Page) {
  if (adminCookies.length) {
    await page.context().addCookies(adminCookies);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Olá, /);
  } else {
    await login(page, ADMIN);
    adminCookies = await page.context().cookies();
  }
}

const html = (page: Page) => page.locator('html');

/** Aciona um controle de Configurações pelo teclado e espera o servidor gravar. */
async function savePreference(page: Page, control: Locator) {
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/auth/preferences') && response.request().method() === 'PATCH',
  );
  await control.focus();
  await page.keyboard.press('Space');
  expect((await saved).ok()).toBeTruthy();
}

async function chooseSetting(page: Page, label: string, option: string | RegExp) {
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/auth/preferences') && response.request().method() === 'PATCH',
  );
  await choose(page, page.getByRole('combobox', { name: label }), option);
  expect((await saved).ok()).toBeTruthy();
}

async function chooseInterface(page: Page, name: 'Minimalista' | 'Beta') {
  await page.goto('/settings');
  const radio = page.getByRole('radio', { name, exact: true });
  await savePreference(page, radio);
  await expect(radio).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-ui', 'minimal');
}

async function expectNoHorizontalScroll(page: Page, route: string) {
  await expect(page.getByRole('status', { name: /Carregando/ })).toHaveCount(0);
  await expect(page.locator('.skeleton')).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    `rolagem horizontal em ${route}`,
  ).toBeLessThanOrEqual(1);
}

/** O fade de entrada dos diálogos fica fora de <main>, que é o que `shot` espera. */
const expectOpaque = (dialog: Locator) => expect(dialog.locator('.ui-dialog')).toHaveCSS('opacity', '1');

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

    const roots = (status.availableRoots as { path: string }[]).map((root) => root.path);
    mediaRoot = roots.find((root) => E2E_ROOT.test(root)) ?? '';
    expect(mediaRoot, `raiz de mídia de teste entre ${roots.join(', ')}`).toBeTruthy();
    expect(status.versionName).toBe(VERSION_NAME);

    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Boas-vindas ao Nexora');
    await expect(page.getByText(VERSION_NAME)).toBeVisible();
    // Sem NEXORA_SETUP_SKIP o servidor não pode oferecer o atalho de teste.
    await expect(page.getByRole('button', { name: /Pular configuração/ })).toHaveCount(0);
    await shot(page, '00-setup-boas-vindas');
    const title = page.getByRole('heading', { level: 1 });
    const next = page.getByRole('button', { name: 'Avançar' });
    const step = async (name: string) => {
      await expect(title).toHaveText(name);
    };

    // Modo rápido: quatro etapas, começando pela conta; voltar retorna à escolha do modo.
    await page.getByRole('button', { name: /Configuração rápida/ }).click();
    await step('Administrador e servidor');
    await expect(page.getByText('Etapa 1 de 4')).toBeVisible();
    await next.click();
    await step('Administrador e servidor');
    await expect(page.getByLabel('E-mail')).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();

    await page.getByRole('button', { name: /Configuração avançada/ }).click();
    await expect(page.getByText('Etapa 1 de 11')).toBeVisible();
    await expect(page.getByText(VERSION_NAME)).toBeVisible();
    await step('Idioma e região');
    await expect(page.getByRole('combobox', { name: 'Idioma preferido' })).toContainText('Português (Brasil)');
    await next.click();

    await step('Identificação do servidor');
    await page.getByLabel('Nome do servidor').fill('Nexora E2E');
    await next.click();

    await step('Conta administrativa');
    await page.getByLabel('Nome', { exact: true }).fill(ADMIN.name);
    await page.getByLabel('E-mail').fill(ADMIN.email);
    await page.getByLabel('Senha', { exact: true }).fill(ADMIN.password);
    await page.getByLabel('Confirmar senha', { exact: true }).fill(ADMIN.password);
    await next.click();
    await step('Diretórios e armazenamento');

    // Recarregar retoma o rascunho, mas a senha nunca fica guardada no navegador.
    const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
    expect(stored).toContain('Nexora E2E');
    expect(stored).not.toContain(ADMIN.password);
    await page.reload();
    await page.getByRole('button', { name: 'Continuar de onde parei' }).click();
    await step('Conta administrativa');
    await expect(page.getByText('Por segurança, a senha não é salva.')).toBeVisible();
    await expect(page.getByLabel('E-mail')).toHaveValue(ADMIN.email);
    await expect(page.getByLabel('Senha', { exact: true })).toHaveValue('');
    await page.getByLabel('Senha', { exact: true }).fill(ADMIN.password);
    await page.getByLabel('Confirmar senha', { exact: true }).fill(ADMIN.password);
    await next.click();

    await step('Diretórios e armazenamento');
    const root = page.getByRole('checkbox', { name: new RegExp(`${escapeRegExp(mediaRoot)}$`) });
    // Raízes legíveis já vêm marcadas como recomendação.
    if (!(await root.isChecked())) await root.click();
    await expect(root).toBeChecked();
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

    await step('Organização automática');
    await next.click();

    // A autorização de identificação é obrigatória: sem escolha nenhum rádio vem marcado e não avança.
    await step('Metadados e provedores');
    const allow = page.getByRole('radio', { name: 'Permitir identificação automática' });
    const deny = page.getByRole('radio', { name: 'Continuar sem compartilhar' });
    await expect(allow).not.toBeChecked();
    await expect(deny).not.toBeChecked();
    await next.click();
    await expect(page.getByText('Escolha uma das duas opções para continuar.')).toBeVisible();
    await step('Metadados e provedores');
    // O E2E nunca autoriza: nenhuma consulta externa sai deste servidor.
    await deny.check();
    await shot(page, '00b-setup-metadados');
    await next.click();

    for (const name of ['Hardware e aceleração', 'Transcodificação']) {
      await step(name);
      await next.click();
    }

    await step('Interface e personalização');
    // O padrão do servidor segue Minimalista; a Beta é escolhida depois, por conta.
    await expect(page.getByRole('radio', { name: 'Minimalista', exact: true })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Beta', exact: true })).not.toBeChecked();
    await expect(page.getByRole('radio', { name: 'Azul Nexora' })).toBeChecked();
    await next.click();

    await step('Revisão e conclusão');
    await expect(page.locator('form')).toContainText('Filmes (Filmes)');
    await expect(page.locator('form')).toContainText('Séries (Séries)');
    await expect(page.locator('form')).toContainText('Identificação automática: Sem compartilhamento');
    await shot(page, '01-setup-revisao');
    await page.getByRole('button', { name: 'Concluir' }).click();
    await expect(title).toHaveText('Tudo pronto');
    await expect(page.getByText(VERSION_NAME)).toBeVisible();
    await page.getByRole('button', { name: 'Entrar no Nexora' }).click();

    await expect(title).toHaveText('Olá, Admin');
    await expect(page).not.toHaveURL(/setup/);
    await page.goto('/setup');
    await expect(page).not.toHaveURL(/setup/);
    const created = await libraries(page);
    expect(created.filter((entry) => !entry.isSystem).map((entry) => [entry.name, entry.autoOrganize]).sort()).toEqual([
      ['Filmes', true],
      ['Séries', true],
    ]);
    expect((await systemLibrary(page)).itemCount).toBe(0);
    await expectUploadRoles(page);
    await expect(html(page)).toHaveAttribute('data-ui', 'minimal');
    await expect(page.getByText(VERSION_NAME).filter({ visible: true }).first()).toBeVisible();
    adminCookies = await page.context().cookies();
    await shot(page, '02-inicio-apos-setup');
  });

  test('2. upload de filme, edição, favoritos e minha lista', async ({ page }) => {
    await asAdmin(page);
    await uploadInto(page, (await library(page, 'Filmes')).id, media(MOVIE_FILE));
    const row = transferRow(page, MOVIE_FILE);
    await expectDone(page, MOVIE_FILE);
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
    await uploadInto(page, (await library(page, 'Séries')).id, [media(EPISODE_1), media(EPISODE_2)]);
    for (const file of [EPISODE_1, EPISODE_2]) await expectDone(page, file);
    await transferRow(page, EPISODE_1).getByRole('link', { name: 'Abrir' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Serie Teste');
    const episodes = page.getByRole('region', { name: 'Episódios' });
    await expect(episodes.getByRole('heading', { level: 2 })).toHaveText('Temporada 1');
    await expect(episodes.getByRole('link', { name: /^Assistir episódio 1:/ })).toBeVisible();
    await expect(episodes.getByRole('link', { name: /^Assistir episódio 2:/ })).toBeVisible();
    await expect(episodes.getByText('Indisponível')).toHaveCount(0);
    await shot(page, '08-serie');

    const playback = page.waitForResponse((response) => /\/api\/episodes\/[^/]+\/playback/.test(response.url()));
    await episodes.getByRole('link', { name: /^Assistir episódio 1:/ }).click();
    const { nextEpisode } = (await (await playback).json()) as { nextEpisode: { id: string; number: number } };
    expect(nextEpisode.number).toBe(2);
    await page.getByRole('button', { name: 'Assistir', exact: true }).click();
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.5, undefined, { polling: 50 });
    await pauseVideo(page);
    await page.getByRole('button', { name: 'Próximo episódio' }).click();
    await expect(page).toHaveURL(new RegExp(`/watch/episode/${nextEpisode.id}$`));
    await expect(page.getByText(/S01E02/).first()).toBeAttached();
    await expect.poll(() => videoTime(page)).toBeGreaterThan(0);
    // O último episódio não oferece um próximo.
    await expect(page.getByRole('button', { name: 'Próximo episódio' })).toHaveCount(0);
  });

  test('5. caixa de entrada: revisar e salvar na biblioteca', async ({ page, workdir }) => {
    await asAdmin(page);
    const name = 'Filme.Sem.Ano.1080p.mp4';
    await page.goto('/inbox');
    await noSendDialog(page);
    await page.getByRole('main').getByRole('button', { name: /^(Envio manual|Enviar vídeos)$/ }).first().click();
    const send = page.getByRole('dialog', { name: 'Envio manual' });
    await send.locator('input[type="file"][accept]').setInputFiles(uniqueVideo(MOVIE_FILE, workdir, name));
    await choose(page, send.getByRole('combobox', { name: 'Biblioteca de destino' }), 'Filmes');
    await send.getByRole('radio', { name: /Enviar para a Caixa de entrada/ }).check();
    await send.getByRole('button', { name: 'Iniciar envio' }).click();
    const row = transferRow(page, name);
    await expect(row).toContainText('Aguardando organização', { timeout: 60_000 });
    expect((await settledUpload(page, name)).mode).toBe('inbox');
    await row.getByRole('link', { name: 'Abrir na Caixa de entrada' }).click();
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

  test('6. caixa de entrada: ignorar e restaurar', async ({ page, workdir }) => {
    await asAdmin(page);
    const name = 'Sem.Identificacao.1080p.mp4';
    const item = await seedInbox(page, uniqueVideo(MOVIE_FILE, workdir, name), (await library(page, 'Filmes')).id);
    await page.goto(`/inbox?item=${item}`);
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
      ['Bibliotecas', 3],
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
    expect(mediaRoot, 'o teste 1 informa a raiz de mídia').toBeTruthy();
    expect(folder).toBe(path.join(mediaRoot, 'series'));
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

  test('9. Minimalista e Beta com o mesmo desenho, preferências por conta e do servidor', async ({ page }) => {
    await asAdmin(page);
    await page.goto('/settings');
    await expect(page.getByRole('radio', { name: 'Seguir o padrão do servidor' })).toBeChecked();
    await expect(page.getByRole('main').getByText(VERSION_NAME)).toBeVisible();
    // Atribuição exigida pelo TMDB: aviso literal em inglês e logo local.
    const credits = page.getByRole('region', { name: 'Créditos' });
    await expect(credits.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')).toBeVisible();
    const logo = credits.getByRole('img', { name: 'The Movie Database (TMDB)' });
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    for (const name of ['Minimalista', 'Beta']) {
      await expect(page.getByRole('radio', { name, exact: true })).toHaveAccessibleDescription(/^Menu lateral/);
    }

    const pin = page.getByRole('button', { name: /^(Desafixar menu|Fixar menu aberto)$/ });
    const expectHome = async () => {
      await page.goto('/');
      await expect(html(page)).toHaveAttribute('data-ui', 'minimal');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Olá, Admin');
      await expect(page.getByRole('region', { name: 'Destaques' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Buscar no acervo' })).toBeVisible();
      await expect(pin).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Filmes' })).toBeVisible();
      await expect(page.getByText(VERSION_NAME).filter({ visible: true }).first()).toBeVisible();
      await expectNoHorizontalScroll(page, '/');
    };
    // A Minimalista é o padrão.
    await expectHome();
    await shot(page, '15b-minimalista-inicio');

    await chooseInterface(page, 'Beta');
    expect(await preferences(page)).toMatchObject({ uiVariant: 'BETA', uiVariantOverride: 'BETA' });
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Beta', exact: true })).toBeChecked();
    await expectHome();
    await shot(page, '16-beta-inicio');

    // Padrão do servidor: grava BETA, vale para quem o segue e volta para MINIMAL.
    const setServerDefault = async (name: 'Minimalista' | 'Beta') => {
      await page.goto('/admin/appearance');
      const saved = page.waitForResponse(
        (response) => response.url().endsWith('/api/admin/settings/ui') && response.request().method() === 'PATCH',
      );
      await page.getByRole('radio', { name, exact: true }).focus();
      await page.keyboard.press('Space');
      expect((await saved).ok()).toBeTruthy();
      await page.reload();
      await expect(page.getByRole('radio', { name, exact: true })).toBeChecked();
    };
    await setServerDefault('Beta');
    await page.goto('/settings');
    await savePreference(page, page.getByRole('radio', { name: 'Seguir o padrão do servidor' }));
    expect(await preferences(page)).toMatchObject({ uiVariant: 'BETA', uiVariantOverride: null });
    await expectHome();
    await setServerDefault('Minimalista');
    expect(await preferences(page)).toMatchObject({ uiVariant: 'MINIMAL', uiVariantOverride: null });
    await chooseInterface(page, 'Beta');

    // Contrato de preferências no servidor real: grava, sobrevive ao recarregamento e volta.
    await page.goto('/settings');
    await savePreference(page, page.getByRole('radio', { name: 'Verde' }));
    await savePreference(page, page.getByRole('switch', { name: /Reduzir animações/ }));
    await page.reload();
    await expect(html(page)).toHaveAttribute('data-reduce-motion', 'true');
    expect(await html(page).evaluate((element) => element.style.getPropertyValue('--accent'))).toBe('#32D296');
    expect(await preferences(page)).toMatchObject({ accentColor: '#32D296', reduceMotion: true });
    await savePreference(page, page.getByRole('radio', { name: 'Azul' }));
    await savePreference(page, page.getByRole('switch', { name: /Reduzir animações/ }));
    expect(await preferences(page)).toMatchObject({ accentColor: '#397BFF', reduceMotion: false });

    await chooseInterface(page, 'Minimalista');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Minimalista', exact: true })).toBeChecked();
    await expectHome();
    expect(await preferences(page)).toMatchObject({ uiVariant: 'MINIMAL', uiVariantOverride: 'MINIMAL' });
    await shot(page, '18-minimalista-de-volta');
  });

  test('10. usuário comum, acesso às bibliotecas e permissões', async ({ page, playwright }) => {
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

    // A biblioteca do sistema já nasce liberada a quem envia, sem edição manual.
    await expectUploadRoles(page);
    const system = await systemLibrary(page);

    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Novo usuário' }).click();
    const guestForm = page.getByRole('dialog', { name: 'Novo usuário' });
    await guestForm.getByLabel('Nome', { exact: true }).fill(GUEST.name);
    await guestForm.getByLabel('E-mail').fill(GUEST.email);
    await guestForm.getByLabel('Senha', { exact: true }).fill(GUEST.password);
    await choose(page, guestForm.getByRole('combobox', { name: 'Papel' }), 'Guest');
    await guestForm.getByRole('button', { name: 'Salvar' }).click();
    await expect(guestForm).toBeHidden();

    // Convidado (sem media.upload) em sessão própria: não vê o sistema, não envia e não move.
    const origin = originHeader(page);
    const guest = await playwright.request.newContext({ baseURL: origin.Origin, extraHTTPHeaders: origin });
    expect((await guest.post('/api/auth/login', { data: { email: GUEST.email, password: GUEST.password } })).ok()).toBeTruthy();
    expect((await getJson<{ id: string }[]>(guest, '/api/libraries')).map((entry) => entry.id)).not.toContain(system.id);
    expect((await guest.get(`/api/libraries/${system.id}`)).status()).toBe(404);
    const refused = await guest.post('/api/uploads', { headers: { 'Tus-Resumable': '1.0.0', 'Upload-Length': '1' } });
    expect(refused.status()).toBe(403);
    const moved = await guest.post('/api/libraries/move', {
      data: { mediaItemIds: [await mediaId(page, EDITED_TITLE)], libraryId: system.id },
    });
    expect(moved.status()).toBe(403);
    await guest.dispose();

    // Nem o administrador remove ou renomeia a biblioteca do sistema.
    for (const response of [
      await page.request.delete(`/api/libraries/${system.id}`, { headers: origin }),
      await page.request.patch(`/api/libraries/${system.id}`, { headers: origin, data: { name: 'Renomeada' } }),
    ]) {
      expect(response.status()).toBeGreaterThanOrEqual(400);
      expect(response.status()).toBeLessThan(500);
    }
    expect((await systemLibrary(page)).id).toBe(system.id);

    await logout(page, ADMIN.name);
    adminCookies = [];
    await expect(page.getByText(VERSION_NAME)).toBeVisible();
    await login(page, USER);
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await expect(nav.getByRole('link', { name: 'Filmes', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Séries', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: SYSTEM_NAME, exact: true })).toBeVisible();
    for (const item of ['Visão geral', 'Gerenciar bibliotecas', 'Processamento', 'Usuários e papéis']) {
      await expect(nav.getByRole('link', { name: item })).toHaveCount(0);
    }
    await nav.getByRole('link', { name: 'Filmes', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Filmes');
    await expect(page.getByRole('heading', { level: 3, name: EDITED_TITLE })).toBeVisible();
    await shot(page, '19-usuario-biblioteca');

    // Sem library.manage nem media.edit_metadata: não há seleção, e a API recusa mover e editar em lote.
    await expect(page.getByRole('checkbox', { name: /^Selecionar/ })).toHaveCount(0);
    const mediaItemIds = [await mediaId(page, EDITED_TITLE)];
    const target = await systemLibrary(page);
    for (const response of [
      await page.request.post('/api/libraries/move', { headers: originHeader(page), data: { mediaItemIds, libraryId: target.id } }),
      await page.request.patch('/api/libraries/batch', { headers: originHeader(page), data: { mediaItemIds, year: 1999 } }),
    ]) {
      expect(response.status()).toBe(403);
    }

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: '403 · Acesso negado' })).toBeVisible();
    expect((await page.request.get('/api/admin/overview')).status()).toBe(403);
    await shot(page, '20-usuario-403');

    await logout(page, USER.name);
    await login(page, ADMIN);
    adminCookies = await page.context().cookies();
  });

test.describe('celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('11. telas principais sem rolagem horizontal e navegação móvel', async ({ page }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    for (const [route, heading, file] of [
      ['/', /Olá, /, 'm-inicio'],
      ['/explore', 'Explorar', 'm-explorar'],
      [`/libraries/${films.id}`, 'Filmes', 'm-biblioteca'],
      ['/inbox', 'Caixa de entrada', 'm-inbox'],
      ['/admin', 'Visão geral', 'm-admin'],
    ] as const) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
      // Mede depois de os dados chegarem, não só o esqueleto.
      await expectNoHorizontalScroll(page, route);
      await expect(page.getByRole('navigation', { name: 'Atalhos' })).toBeVisible();
      await shot(page, file);
    }
    await page.getByRole('button', { name: 'Mais' }).click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu.getByRole('link', { name: 'Caixa de entrada' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Processamento' })).toBeVisible();
    await shot(page, 'm-menu');
    await page.keyboard.press('Escape');

    await chooseInterface(page, 'Beta');
    for (const [route, file] of [
      ['/', 'm-beta-inicio'],
      [`/libraries/${films.id}`, 'm-beta-biblioteca'],
      ['/inbox', 'm-beta-inbox'],
      ['/admin', 'm-beta-admin'],
      ['/settings', 'm-beta-configuracoes'],
    ] as const) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoHorizontalScroll(page, `${route} (Beta)`);
      await expect(page.getByRole('navigation', { name: 'Atalhos' })).toBeVisible();
      await shot(page, file);
    }
    await chooseInterface(page, 'Minimalista');
  });
});

  test('12. cartões, ordem, biblioteca do sistema protegida e preferências de envio', async ({ page }) => {
    await asAdmin(page);
    const [films, series, system] = [await library(page, 'Filmes'), await library(page, 'Séries'), await systemLibrary(page)];
    // As obras anteriores deixam a Home em fileiras; os cartões precisam continuar disponíveis.
    await expect(libraryCard(page, films.id)).toBeVisible();
    await expect(libraryCard(page, system.id)).toContainText('Sistema');
    await expect(libraryCard(page, system.id)).toContainText('0 itens');

    await page.getByRole('button', { name: `Ações de ${SYSTEM_NAME}` }).press('Enter');
    await expect(page.getByRole('menuitem', { name: /Editar/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', { name: /Excluir/ })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');

    const order = () =>
      page
        .getByRole('main')
        .locator('[data-upload-library-id]')
        .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-upload-library-id')));
    await page.getByRole('button', { name: 'Ações de Séries' }).press('Enter');
    await page.getByRole('menuitem', { name: 'Mover para antes' }).click();
    await expect.poll(order).toEqual([series.id, films.id, system.id]);
    await page.reload();
    await expect.poll(order).toEqual([series.id, films.id, system.id]);

    await page.goto('/settings');
    const hide = page.getByRole('switch', { name: /Ocultar Não classificados/ });
    if (!(await hide.isChecked())) await savePreference(page, hide);
    await chooseSetting(page, 'Biblioteca padrão', /^Filmes/);
    await chooseSetting(page, 'Arquivos duplicados', 'Ignorar duplicados');
    expect(await preferences(page)).toMatchObject({ hideEmptySystemLibrary: true, defaultLibraryId: films.id, duplicatePolicy: 'SKIP' });
    await page.goto('/');
    await expect(libraryCard(page, films.id)).toBeVisible();
    await expect(libraryCard(page, system.id)).toHaveCount(0);

    await page.goto('/settings');
    await savePreference(page, hide);
    await chooseSetting(page, 'Arquivos duplicados', 'Enviar para revisão');
    expect(await preferences(page)).toMatchObject({ hideEmptySystemLibrary: false, duplicatePolicy: 'REVIEW' });
    await page.goto('/');
    await expect(libraryCard(page, system.id)).toBeVisible();
    await shot(page, '21-cartoes-bibliotecas');
  });

  test('13. arraste nativo: no cartão e fora dele (biblioteca padrão), sem modal', async ({ page, workdir }) => {
    await asAdmin(page);
    const [films, series] = [await library(page, 'Filmes'), await library(page, 'Séries')];
    // Padrão diferente do cartão: prova que o cartão tem prioridade.
    await patchPreferences(page, { defaultLibraryId: series.id });
    await page.reload();
    await nativeDrop(page, libraryCard(page, films.id), [uniqueVideo(MOVIE_FILE, workdir, 'Filme.Arrastado.2024.1080p.mp4')]);
    await noSendDialog(page);
    await expectDone(page, 'Filme.Arrastado.2024.1080p.mp4');
    expect(await settledUpload(page, 'Filme.Arrastado.2024.1080p.mp4')).toMatchObject({ libraryId: films.id, mode: 'auto' });

    await patchPreferences(page, { defaultLibraryId: films.id });
    await page.goto('/');
    await nativeDrop(page, page.getByRole('heading', { level: 1 }), [
      uniqueVideo(MOVIE_FILE, workdir, 'Filme.Padrao.2023.1080p.mp4'),
    ]);
    await noSendDialog(page);
    expect(await settledUpload(page, 'Filme.Padrao.2023.1080p.mp4')).toMatchObject({ libraryId: films.id, mode: 'auto' });
    await patchPreferences(page, { defaultLibraryId: null });
  });

  test('14. pastas viram série e temporada (arraste e botão "Enviar pasta")', async ({ page, workdir }) => {
    await asAdmin(page);
    const series = await library(page, 'Séries');
    const show = path.join(workdir, 'arraste', 'Serie Pasta');
    for (const name of ['01 - Alfa.mkv', '02 - Bravo.mkv']) {
      uniqueVideo(EPISODE_1, show, path.join('Temporada 02', name));
    }
    await nativeDrop(page, libraryCard(page, series.id), [show]);
    await noSendDialog(page);
    for (const name of ['01 - Alfa.mkv', '02 - Bravo.mkv']) await expectDone(page, name);
    await expect(transferRow(page, '01 - Alfa.mkv')).toContainText('Serie Pasta/Temporada 02/01 - Alfa.mkv');

    const chosen = path.join(workdir, 'seletor', 'Serie Pasta');
    uniqueVideo(EPISODE_1, chosen, path.join('Temporada 03', '01 - Charlie.mkv'));
    await uploadInto(page, series.id, chosen, 'Enviar pasta');
    await expectDone(page, '01 - Charlie.mkv');

    expect(await findMedia(page, 'Serie Pasta')).toHaveLength(1);
    const id = await mediaId(page, 'Serie Pasta');
    for (const [season, episodes] of [
      [2, 2],
      [3, 1],
    ] as const) {
      await page.goto(`/media/${id}?season=${season}`);
      const region = page.getByRole('region', { name: 'Episódios' });
      await expect(region.getByRole('heading', { level: 2 })).toHaveText(`Temporada ${season}`);
      await expect(region.getByRole('link', { name: /^Assistir episódio \d+:/ })).toHaveCount(episodes);
    }
    await shot(page, '22-serie-por-pasta');
  });

  test('15. múltiplos envios: navegar, minimizar e excluir um durante a transferência', async ({ page, workdir }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    const names = ['Lote.Um.2021.mp4', 'Lote.Dois.2021.mp4', 'Lote.Tres.2021.mp4'];
    const { release } = await holdUploads(page);
    await uploadInto(page, films.id, names.map((name) => uniqueVideo(MOVIE_FILE, workdir, name)));
    await expect(transferRow(page, names[0]!)).toContainText('Enviando');
    await expect(transferRow(page, names[1]!)).toContainText('Enviando');
    await expect(transferRow(page, names[2]!)).toContainText('Na fila');

    // Navegação interna: a página não recarrega e a fila continua.
    await page.evaluate(() => Object.assign(window, { e2eSamePage: true }));
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await nav.getByRole('link', { name: 'Séries', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Séries');
    for (const name of names) await expect(transferRow(page, name)).toBeVisible();

    await transferPanel(page).getByRole('button', { name: /^Minimizar/ }).click();
    await expect(transferRow(page, names[0]!)).toBeHidden();
    await nav.getByRole('link', { name: 'Caixa de entrada' }).click();
    await openTransfers(page);
    await expect(transferRow(page, names[0]!)).toBeVisible();
    await shot(page, '23-painel-transferencias');

    await cancelTransfer(page, names[0]!);
    release();

    for (const name of names.slice(1)) await expectDone(page, name);
    expect((await uploadsNamed(page, names[0]!))[0]?.status).toBe('CANCELLED');
    expect(await findMedia(page, 'Lote Um')).toHaveLength(0);
    expect(await page.evaluate(() => (window as { e2eSamePage?: boolean }).e2eSamePage)).toBe(true);
  });

  test('16. arquivos incompatíveis não são enviados', async ({ page, workdir }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    const text = path.join(workdir, 'anotacoes.txt');
    writeFileSync(text, 'fixture sintética: não é vídeo');
    const created: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'POST' || !request.url().endsWith('/api/uploads')) return;
      created.push(request.headers()['upload-metadata'] ?? '');
    });

    await nativeDrop(page, libraryCard(page, films.id), [text]);
    await expect(page.getByText(/não suportad|ignorad/i).filter({ visible: true }).first()).toBeVisible();
    await noSendDialog(page);
    expect(created).toHaveLength(0);

    const video = uniqueVideo(MOVIE_FILE, workdir, 'Filme.Misto.2020.mp4');
    await nativeDrop(page, libraryCard(page, films.id), [text, video]);
    await expectDone(page, 'Filme.Misto.2020.mp4');
    expect(created).toHaveLength(1);
    await expect(transferRow(page, 'anotacoes.txt')).toHaveCount(0);
  });

  test('17. duplicados: revisar ou ignorar conforme a preferência', async ({ page, workdir }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    const original = uniqueVideo(MOVIE_FILE, workdir, 'Original.2019.mp4');
    const [review, skip] = ['Copia.2019.mp4', 'Outra.Copia.2019.mp4'].map((name) => path.join(workdir, name)) as [string, string];
    copyFileSync(original, review);
    copyFileSync(original, skip);
    await patchPreferences(page, { duplicatePolicy: 'REVIEW' });
    await uploadInto(page, films.id, original);
    await expectDone(page, 'Original.2019.mp4');

    await uploadInto(page, films.id, review);
    await expect(transferRow(page, 'Copia.2019.mp4').first()).toContainText('Aguardando organização', { timeout: 60_000 });
    expect((await settledUpload(page, 'Copia.2019.mp4')).processing?.inboxFileId).toBeTruthy();

    await patchPreferences(page, { duplicatePolicy: 'SKIP' });
    const before = (await library(page, 'Filmes')).itemCount;
    await uploadInto(page, films.id, skip);
    await settledUpload(page, 'Outra.Copia.2019.mp4');
    await expect(transferRow(page, 'Outra.Copia.2019.mp4')).toContainText('Já existe (não adicionado)', { timeout: 60_000 });
    const inbox = await getJson<{ items: { fileName: string; status: string }[] }>(page.request, '/api/inbox?limit=100');
    expect(
      inbox.items.filter((item) => item.fileName === 'Outra.Copia.2019.mp4' && !['IMPORTED', 'IGNORED'].includes(item.status)),
    ).toEqual([]);
    expect((await library(page, 'Filmes')).itemCount).toBe(before);
    expect(await findMedia(page, 'Outra Copia')).toHaveLength(0);
    await patchPreferences(page, { duplicatePolicy: 'REVIEW' });
  });

  test('18. mover obras (menu e arraste) e editar em lote', async ({ page }) => {
    await asAdmin(page);
    const [films, system] = [await library(page, 'Filmes'), await systemLibrary(page)];
    const one = await mediaId(page, 'Lote Dois');
    const two = await mediaId(page, 'Lote Tres');

    await page.goto(`/libraries/${films.id}`);
    await page.getByTestId(`media-${one}`).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Mover para…' })).toBeVisible();
    // O botão direito só abre o menu: nada é selecionado (o menu modal esconde a página da árvore de acessibilidade).
    await expect(page.getByRole('checkbox', { name: 'Selecionar Lote Dois', includeHidden: true })).not.toBeChecked();
    await expect(page.getByRole('toolbar', { name: 'Ações da seleção', includeHidden: true })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Mover para…' }).click();
    await page.getByRole('radio', { name: new RegExp(SYSTEM_NAME) }).check();
    await page.getByRole('button', { name: 'Mover', exact: true }).click();
    await expect.poll(() => mediaLibraryId(page, one)).toBe(system.id);
    await expect(page.getByTestId(`media-${one}`)).toHaveCount(0);

    // Arraste de obra (não é envio de arquivo): o destino aparece durante o arraste.
    await page.goto(`/libraries/${system.id}`);
    const posts: string[] = [];
    page.on('request', (request) => request.method() === 'POST' && request.url().endsWith('/api/uploads') && posts.push(request.url()));
    const source = page.getByTestId(`media-${one}`);
    const box = (await source.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 30, { steps: 5 });
    const target = page.getByRole('region', { name: 'Soltar para mover' }).locator(`[data-upload-library-id="${films.id}"]`);
    await target.hover();
    await target.hover();
    await page.mouse.up();
    await expect.poll(() => mediaLibraryId(page, one)).toBe(films.id);
    expect(posts).toEqual([]);

    await page.goto(`/libraries/${films.id}`);
    await page.getByRole('checkbox', { name: 'Selecionar Lote Dois' }).check();
    await page.getByRole('checkbox', { name: 'Selecionar Lote Tres' }).check();
    await page.getByRole('button', { name: 'Editar em lote' }).click();
    const dialog = page.getByRole('dialog', { name: /^Editar/ });
    await dialog.getByRole('checkbox', { name: 'Alterar ano' }).check();
    await dialog.getByRole('textbox', { name: 'Ano' }).fill('2001');
    await dialog.getByRole('button', { name: 'Aplicar' }).click();
    await expect(dialog).toBeHidden();
    for (const id of [one, two]) {
      await expect.poll(async () => (await getJson<{ year: number }>(page.request, `/api/media/${id}`)).year).toBe(2001);
    }
  });

  test('19. excluir biblioteca com obras transfere para Não classificados', async ({ page, workdir }) => {
    await asAdmin(page);
    const [films, system] = [await library(page, 'Filmes'), await systemLibrary(page)];
    const name = 'Temporária E2E';
    const created = await page.request.post('/api/libraries', {
      headers: originHeader(page),
      data: {
        name,
        type: 'MOVIE',
        autoOrganize: true,
        watchEnabled: false,
        folders: [{ storageLocationId: films.folders[0]!.storageLocationId, path: 'temporaria' }],
      },
    });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    await uploadInto(page, id, uniqueVideo(MOVIE_FILE, workdir, 'Obra.Transferida.2018.mp4'));
    await expectDone(page, 'Obra.Transferida.2018.mp4');
    const moved = await mediaId(page, 'Obra Transferida');
    await patchPreferences(page, { defaultLibraryId: id });

    await page.goto('/');
    await page.getByRole('button', { name: `Ações de ${name}` }).press('Enter');
    await page.getByRole('menuitem', { name: /Excluir/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir biblioteca?' });
    await expect(dialog.getByRole('combobox', { name: 'Transferir itens para' })).toContainText(SYSTEM_NAME);
    await dialog.getByRole('button', { name: 'Excluir biblioteca' }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await libraries(page)).some((entry) => entry.id === id)).toBe(false);
    expect(await mediaLibraryId(page, moved)).toBe(system.id);
    expect((await preferences(page)).defaultLibraryId).toBeNull();
    await expect(libraryCard(page, system.id)).toContainText('1 item');
    await shot(page, '24-transferidos-para-sistema');
  });

  test('20. metadados e provedores sem autorização: nada é consultado', async ({ page }) => {
    await asAdmin(page);
    await page.goto('/admin/metadata');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('Metadados e provedores');
    await expect(main.getByRole('heading', { level: 2, name: 'Identificação automática: Sem compartilhamento' })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Permitir identificação automática' })).toBeEnabled();

    await expect(main.getByRole('heading', { level: 2, name: 'Configurações' })).toBeVisible();
    for (const name of [/^Identificação automática/, /^Buscar imagens de episódios/, /^Buscar pôsteres/]) {
      const toggle = main.getByRole('switch', { name });
      await expect(toggle).toBeDisabled();
      await expect(toggle).not.toBeChecked();
    }
    await expect(main.getByRole('switch', { name: /^Gerar miniaturas locais/ })).toBeEnabled();
    await expect(main).toContainText('Ativado após autorização');

    // O painel do TMDB tem um "Testar conexão" próprio: vale o card de ações do motor.
    const actions = main.getByRole('heading', { level: 2, name: 'Ações', exact: true }).locator('..');
    for (const name of ['Testar conexão', 'Identificar acervo novamente', 'Atualizar vinculados']) {
      await expect(actions.getByRole('button', { name, exact: true })).toBeDisabled();
    }
    await expect(main.getByRole('heading', { level: 2, name: 'Acompanhamento' })).toBeVisible();
    for (const name of ['Mídias identificadas', 'Pendentes', 'Sem correspondência', 'Cache', 'Erros de sincronização']) {
      await expect(main.getByRole('heading', { level: 3, name, exact: true })).toBeVisible();
    }
    await expectNoHorizontalScroll(page, '/admin/metadata');
    await shot(page, '25-metadados-sem-autorizacao');

    // O bloqueio vale no servidor, não só nos botões desabilitados.
    for (const [route, data] of [
      ['/api/admin/metadata/test', {}],
      ['/api/admin/metadata/reprocess', { refresh: false }],
    ] as const) {
      const response = await page.request.post(route, { headers: originHeader(page), data });
      expect(response.status(), route).toBe(409);
      expect(await response.text()).toContain('METADATA_CONSENT_REQUIRED');
    }

    await page.setViewportSize({ width: 360, height: 800 });
    await expectNoHorizontalScroll(page, '/admin/metadata (360px)');
    await shot(page, '25b-metadados-360');
  });

  test('21. corrigir identificação pelo menu da obra, sem autorização', async ({ page }) => {
    await asAdmin(page);
    const films = await library(page, 'Filmes');
    const id = await mediaId(page, EDITED_TITLE);
    await page.goto(`/libraries/${films.id}`);
    await page.getByTestId(`media-${id}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Corrigir identificação' }).click();

    const dialog = page.getByRole('dialog', { name: 'Corrigir identificação' });
    await expect(dialog.getByRole('status').filter({ hasText: 'Não identificada' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Pesquisar' })).toBeDisabled();
    await expect(dialog).toContainText('Ativado após autorização: Administração → Metadados e provedores.');
    await expectOpaque(dialog);
    await shot(page, '26-corrigir-identificacao');

    const search = await page.request.get(`/api/media/${id}/metadata/search`);
    expect(search.status()).toBe(409);
    expect(await search.text()).toContain('METADATA_CONSENT_REQUIRED');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // A página da obra oferece o mesmo diálogo.
    await page.goto(`/media/${id}`);
    const section = page.getByRole('region', { name: 'Identificação da obra' });
    await section.getByRole('button', { name: 'Corrigir identificação' }).click();
    await expect(dialog.getByRole('status').filter({ hasText: 'Não identificada' })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expectOpaque(dialog);
    await shot(page, '26b-corrigir-identificacao-360');
  });
});
