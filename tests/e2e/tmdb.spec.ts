/**
 * TMDB de ponta a ponta: navegador, API e worker reais. Só o TMDB é simulado, por HTTP em loopback
 * (o mesmo simulador da integração); nenhuma chamada ao serviço real e nenhuma credencial real.
 *
 * Opt-in. Exige um servidor limpo, descartável, fora de produção, com:
 *   NEXORA_TMDB_TEST_URL=http://127.0.0.1:<E2E_TMDB_FAKE_PORT, padrão 8632>
 *   NEXORA_CONFIG_DIR próprio e sem NEXORA_TMDB_CREDENTIAL
 * e, no Playwright: E2E_TMDB_BASE_URL, E2E_TMDB_MEDIA_DIR (raiz de mídia dele) e FFMPEG_PATH.
 */
import { expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, utimesSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { account, E2E_ROOT, getJson, libraries, mediaId, originHeader, shot, test } from './helpers';

const BASE_URL = process.env.E2E_TMDB_BASE_URL;
const MEDIA_ROOT = process.env.E2E_TMDB_MEDIA_DIR ?? '';
const PORT = Number(process.env.E2E_TMDB_FAKE_PORT ?? 8632);

interface Fake {
  url: string;
  requests: { path: string; query: Record<string, string> }[];
  close: () => void;
}

const ffmpeg = (args: string[]) => execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-y', ...args]);

function makeVideo(relative: string, frequency: number) {
  const file = path.join(MEDIA_ROOT, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  ffmpeg([
    '-f', 'lavfi', '-i', 'testsrc=duration=8:size=320x180:rate=12',
    '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=8`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file,
  ]);
  // O escaneamento ignora arquivos que ainda parecem estar sendo copiados.
  const past = new Date(Date.now() - 3_600_000);
  utimesSync(file, past, past);
}

/** Sobe o simulador e um repasse na porta fixa que o servidor conhece. */
async function startTmdb(workdir: string) {
  const jpeg = path.join(workdir, 'sintetico.jpg');
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x2d3563:s=200x300', '-frames:v', '1', jpeg]);
  const simulator = await import(pathToFileURL(path.resolve('scripts/integration-tmdb.mjs')).href);
  const fake = (await simulator.startFakeTmdb(readFileSync(jpeg))) as Fake;
  const relay = http.createServer((request, response) => {
    const upstream = http.request(fake.url + request.url, { method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(response);
    });
    request.pipe(upstream);
  });
  await new Promise<void>((done, fail) => relay.once('error', fail).listen(PORT, '127.0.0.1', done));
  return {
    token: simulator.TOKEN as string,
    requests: fake.requests,
    close: () => {
      relay.closeAllConnections();
      relay.close();
      fake.close();
    },
  };
}

async function waitJobs(page: Page) {
  await expect
    .poll(
      async () => {
        const { items } = await getJson<{ items: { status: string }[] }>(page.request, '/api/admin/jobs?limit=100');
        return items.filter((job) => job.status === 'QUEUED' || job.status === 'RUNNING').length;
      },
      { message: 'fila vazia', timeout: 60_000 },
    )
    .toBe(0);
}

/** O painel de metadados tem TVmaze e TMDB: as ações abaixo são só do TMDB. */
const tmdbSection = (page: Page) => page.getByRole('region', { name: 'TMDB', exact: true });
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

const panel = (page: Page) => page.getByRole('region', { name: 'Dados do TMDB' });
const search = (page: Page) => panel(page).getByRole('button', { name: 'Procurar no TMDB' });

test.describe('TMDB com API real e TMDB simulado', () => {
  test.skip(!BASE_URL, 'opt-in: defina E2E_TMDB_BASE_URL (veja o cabeçalho do arquivo)');
  test.use({ baseURL: BASE_URL });

  test('sem credencial, configurar, reprocessar, corrigir, desvincular e revogar', async ({ page, workdir }) => {
    test.setTimeout(240_000);
    expect(MEDIA_ROOT, 'raiz de mídia descartável').toMatch(E2E_ROOT);
    makeVideo('filmes/Filme.Teste.2025.mp4', 330);
    makeVideo('filmes/aniversario da vila.mp4', 440);
    makeVideo('series/Serie Teste/Temporada 01/Serie Teste - S01E01.mkv', 550);
    const tmdb = await startTmdb(workdir);
    const outside: string[] = [];
    const urls: string[] = [];
    page.on('request', (request) => {
      urls.push(request.url());
      if (!request.url().startsWith(BASE_URL!) && !/^(data|blob):/.test(request.url())) outside.push(request.url());
    });

    try {
      const origin = { Origin: new URL(BASE_URL!).origin };
      const setup = await page.request.post('/api/setup', {
        headers: origin,
        data: {
          language: 'pt-BR',
          serverName: 'TMDB E2E',
          admin: account('tmdb', 'Admin TMDB'),
          storageLocations: [{ name: 'Disco', path: MEDIA_ROOT }],
          libraries: [
            { name: 'Filmes', type: 'MOVIE', autoOrganize: false, storageLocationPath: MEDIA_ROOT, folderPath: 'filmes' },
            { name: 'Séries', type: 'SERIES', autoOrganize: false, storageLocationPath: MEDIA_ROOT, folderPath: 'series' },
          ],
        },
      });
      expect(setup.status(), 'o servidor precisa estar limpo').toBe(201);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      for (const library of (await libraries(page)).filter((entry) => !entry.isSystem)) {
        const started = await page.request.post(`/api/libraries/${library.id}/scan`, { headers: originHeader(page) });
        expect(started.ok()).toBe(true);
      }
      await waitJobs(page);
      const movie = await mediaId(page, 'Filme Teste');
      const village = await mediaId(page, 'aniversario da vila');
      const series = await mediaId(page, 'Serie Teste');

      // ---------- sem credencial: nada sai e a busca fica bloqueada ----------
      await page.goto(`/media/${movie}`);
      await expect(search(page)).toBeDisabled();
      await expect(search(page)).toHaveAccessibleDescription(/Administração › Metadados/);
      await shot(page, '39-tmdb-obra-sem-credencial');

      await page.goto('/admin/metadata');
      const field = page.getByLabel('Token de leitura ou chave da API');
      await expect(field).toHaveAttribute('type', 'password');
      await expect(tmdbSection(page).getByRole('button', { name: 'Buscar dados do acervo' })).toBeDisabled();
      await shot(page, '40-tmdb-sem-credencial');
      expect(tmdb.requests).toEqual([]);

      // ---------- configurar pelo teclado ----------
      await field.fill(tmdb.token);
      await field.press('Enter');
      await expect(field).toHaveValue('');
      const consent = page.getByRole('checkbox', { name: 'Autorizo o envio de dados ao TMDB' });
      await consent.focus();
      await page.keyboard.press('Space');
      await expect(consent).toBeChecked();
      await tmdbSection(page).getByRole('button', { name: 'Testar conexão' }).click();
      await expect.poll(() => tmdb.requests.at(-1)?.path).toBe('/3/authentication');
      const stored = await page.evaluate(() => JSON.stringify([window.localStorage, window.sessionStorage]));
      expect(stored).not.toContain(tmdb.token);
      expect(urls.filter((url) => url.includes(tmdb.token))).toEqual([]);
      expect(await page.content()).not.toContain(tmdb.token);

      // ---------- acervo existente ----------
      await tmdbSection(page).getByRole('button', { name: 'Buscar dados do acervo' }).click();
      await expect(page.getByRole('dialog')).toContainText('Não classificados');
      await page.getByRole('button', { name: 'Enviar e buscar' }).click();
      const counts = page.getByRole('group', { name: 'Situação do acervo' });
      await expect(counts).toContainText('2 vinculadas', { timeout: 60_000 });
      await expect(counts).toContainText('1 com mais de um resultado');
      // Só o job concluído sem falhas autoriza anunciar sucesso.
      await expect(page.getByText(/^Busca concluída\. 3 obras · 2 vinculadas · 1 ambígua\.$/)).toBeVisible();
      await waitJobs(page);
      await shot(page, '41-tmdb-acervo');

      await page.goto('/admin/jobs');
      await expect(page.getByRole('main')).toContainText('3 obras · 2 vinculadas · 1 ambígua');
      await expect(page.getByRole('main')).toContainText('Lote do acervo');
      await shot(page, '41b-tmdb-processamento-lote');

      // ---------- filme ambíguo: escolha manual ----------
      await page.goto(`/media/${village}`);
      await expect(panel(page)).toContainText('mais de um resultado');
      await search(page).click();
      const dialog = page.getByRole('dialog', { name: 'Corrigir filme no TMDB' });
      await dialog.getByRole('button', { name: 'Buscar' }).click();
      await expect(dialog.getByRole('radio')).toHaveCount(2);
      await shot(page, '42-tmdb-escolha');
      await dialog.getByRole('radio', { name: /1999/ }).check();
      await dialog.getByRole('button', { name: 'Usar este resultado' }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Festa da Vila', { timeout: 30_000 });
      await waitJobs(page);
      await page.goto('/admin/jobs');
      await expect(page.getByRole('main')).toContainText('Obra vinculada ao TMDB');
      await page.getByRole('link', { name: 'Abrir obra' }).first().click();
      await expect(page).toHaveURL(new RegExp(`/media/${village}$`));

      // ---------- falha do TMDB em uma obra ----------
      const broken = await page.request.put(`/api/media/${village}/tmdb`, {
        headers: originHeader(page),
        data: { tmdbId: 500, mediaType: 'movie' },
      });
      expect(broken.status()).toBe(202);
      await waitJobs(page);
      await page.goto('/admin/jobs');
      await expect(page.getByRole('main')).toContainText('Falha');
      await shot(page, '42b-tmdb-processamento-falha');
      await page.goto(`/media/${village}`);
      await expect(panel(page)).toContainText('TMDB');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Festa da Vila');

      // ---------- ano apagado não vai para o TMDB ----------
      await page.goto(`/media/${movie}`);
      await search(page).click();
      const movieDialog = page.getByRole('dialog', { name: 'Corrigir filme no TMDB' });
      await movieDialog.getByLabel('Título').fill('Filme Teste');
      await movieDialog.getByLabel('Ano').fill('');
      tmdb.requests.length = 0;
      await movieDialog.getByRole('button', { name: 'Buscar' }).click();
      await expect(movieDialog.getByRole('radio')).toHaveCount(1);
      expect(tmdb.requests.filter((request) => request.path === '/3/search/movie').length).toBeGreaterThan(0);
      expect(tmdb.requests.filter((request) => request.query.primary_release_year)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(search(page)).toBeFocused();

      // ---------- detalhe da série ----------
      await page.goto(`/media/${series}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Série Oficial Sintética');
      await expect(page.getByText('TMDB 8/10 (10 votos)', { exact: false })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Elenco e equipe' })).toContainText('Pessoa Um');
      await shot(page, '43-tmdb-detalhe');
      await page.getByRole('region', { name: 'Elenco e equipe' }).scrollIntoViewIfNeeded();
      await shot(page, '44-tmdb-elenco');

      // ---------- celular ----------
      await page.setViewportSize({ width: 360, height: 780 });
      for (const [route, file] of [
        ['/admin/tmdb', '45-tmdb-celular-painel'],
        [`/media/${series}`, '46-tmdb-celular-detalhe'],
        ['/admin/jobs', '46b-tmdb-celular-processamento'],
      ] as const) {
        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await noOverflow(page);
        await shot(page, file);
      }
      await page.goto(`/media/${village}`);
      await search(page).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Buscar' }).click();
      await expect(page.getByRole('dialog').getByRole('status')).toBeVisible();
      await shot(page, '47-tmdb-celular-busca');
      await page.keyboard.press('Escape');

      // ---------- revogar: bloqueia busca e atualização, permite desvincular ----------
      await page.goto('/admin/tmdb');
      await page.getByRole('checkbox', { name: 'Autorizo o envio de dados ao TMDB' }).click();
      await expect(tmdbSection(page).getByRole('button', { name: 'Testar conexão' })).toBeDisabled();
      tmdb.requests.length = 0;
      await page.goto(`/media/${movie}`);
      await expect(search(page)).toBeDisabled();
      await expect(panel(page).getByRole('button', { name: 'Atualizar dados' })).toBeDisabled();
      const unlink = panel(page).getByRole('button', { name: 'Desvincular' });
      await expect(unlink).toBeEnabled();
      await noOverflow(page);
      await panel(page).scrollIntoViewIfNeeded();
      await shot(page, '48-tmdb-celular-revogado');
      await unlink.click();
      await page.getByRole('dialog').getByRole('button', { name: 'Desvincular' }).click();
      await expect(panel(page)).toContainText('Desvinculada');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Filme Teste');
      expect(tmdb.requests).toEqual([]);

      expect(outside, 'o navegador só fala com o Nexora').toEqual([]);
    } finally {
      tmdb.close();
    }
  });
});
