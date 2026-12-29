/**
 * TVmaze de ponta a ponta: navegador, API e worker reais. Só o TVmaze é simulado, por HTTP em
 * loopback; nenhuma chamada ao serviço real. Séries, pessoas e textos são sintéticos.
 *
 * Opt-in. Exige um servidor limpo, descartável, fora de produção, com
 *   NEXORA_TVMAZE_TEST_URL=http://127.0.0.1:<E2E_TVMAZE_FAKE_PORT, padrão 8633>
 * e, no Playwright: E2E_TVMAZE_BASE_URL, E2E_TVMAZE_MEDIA_DIR (raiz de mídia dele) e FFMPEG_PATH.
 */
import { expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, utimesSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { account, E2E_ROOT, expectDone, getJson, libraries, mediaId, originHeader, shot, systemLibrary, test, uploadInto } from './helpers';

const BASE_URL = process.env.E2E_TVMAZE_BASE_URL;
const MEDIA_ROOT = process.env.E2E_TVMAZE_MEDIA_DIR ?? '';
const PORT = Number(process.env.E2E_TVMAZE_FAKE_PORT ?? 8633);
const IMAGES = 'https://static.tvmaze.com/uploads/images';

const ffmpeg = (args: string[]) => execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-v', 'error', '-y', ...args]);

function makeVideo(file: string, frequency: number) {
  mkdirSync(path.dirname(file), { recursive: true });
  ffmpeg([
    '-f', 'lavfi', '-i', 'testsrc=duration=8:size=320x180:rate=12',
    '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=8`,
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file,
  ]);
  // O escaneamento ignora arquivos que ainda parecem estar sendo copiados.
  const past = new Date(Date.now() - 3_600_000);
  utimesSync(file, past, past);
  return file;
}

const image = (folder: string, id: number) => `${IMAGES}/${folder}/1/${id}.jpg`;
const poster = (id: number) => ({ medium: image('medium_portrait', id), original: image('original_untouched', id) });

/** Duas refilmagens com o mesmo nome (nunca escolhidas sozinhas) e uma série sem homônimo. */
const SHOWS = [
  { id: 101, name: 'Serie Teste', premiered: '1999-03-01', network: { name: 'Canal Antigo' } },
  { id: 102, name: 'Serie Teste', premiered: '2015-03-01', network: { name: 'Canal Novo' } },
  { id: 103, name: 'Obra Unica', premiered: '2010-03-01', network: { name: 'Canal Novo' } },
].map((show) => ({
  ...show,
  url: `https://www.tvmaze.com/shows/${show.id}/sintetica`,
  language: 'English',
  type: 'Scripted',
  genres: ['Drama'],
  rating: { average: 7.5 },
  summary: `<p>Synthetic summary of ${show.id}.</p>`,
  image: poster(show.id),
}));

const embedded = (id: number) => ({
  // Temporada sem capa própria: a interface usa o pôster da série.
  seasons: [{ number: 1, name: '', summary: '<p>Synthetic season summary.</p>', image: null }],
  episodes: [1, 2].map((number) => ({
    season: 1,
    number,
    name: `Synthetic chapter ${number === 1 ? 'one' : 'two'}`,
    airdate: `2015-03-0${number}`,
    summary: `<p>Synthetic episode ${number}.</p>`,
    image: { original: image('original_untouched', id * 10 + number) },
  })),
  cast: [{ person: { id: 1, name: 'Pessoa Sintética', image: null }, character: { name: 'Personagem' } }],
  crew: [],
  images: [],
});

async function startTvmaze(workdir: string) {
  const jpeg = path.join(workdir, 'sintetico.jpg');
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x2d3563:s=200x300', '-frames:v', '1', jpeg]);
  const bytes = readFileSync(jpeg);
  const requests: { path: string; keys: string[]; url: string }[] = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url!, 'http://127.0.0.1');
    requests.push({ path: url.pathname, keys: [...url.searchParams.keys()], url: decodeURIComponent(request.url!) });
    if (url.pathname.startsWith('/uploads/images/')) {
      response.writeHead(200, { 'content-type': 'image/jpeg' });
      // Cada caminho devolve bytes diferentes.
      return response.end(Buffer.concat([bytes, Buffer.from(url.pathname)]));
    }
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.pathname === '/search/shows') {
      const wanted = url.searchParams.get('q')!.toLowerCase();
      return send(200, SHOWS.filter((show) => show.name.toLowerCase() === wanted).map((show) => ({ show })));
    }
    if (url.pathname === '/shows/1') return send(200, { id: 1 });
    const found = SHOWS.find((show) => url.pathname === `/shows/${show.id}`);
    return found ? send(200, { ...found, _embedded: embedded(found.id) }) : send(404, {});
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(PORT, '127.0.0.1', done));
  return {
    requests,
    close: () => {
      server.closeAllConnections();
      server.close();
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

const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test.describe('TVmaze com API real e TVmaze simulado', () => {
  test.skip(!BASE_URL, 'opt-in: defina E2E_TVMAZE_BASE_URL (veja o cabeçalho do arquivo)');
  test.use({ baseURL: BASE_URL });

  test('ativar, buscar o acervo, escolher a refilmagem, juntar o episódio solto e revogar', async ({ page, workdir }) => {
    test.setTimeout(240_000);
    expect(MEDIA_ROOT, 'raiz de mídia descartável').toMatch(E2E_ROOT);
    makeVideo(path.join(MEDIA_ROOT, 'series/Obra Unica/Temporada 01/Obra Unica - S01E01.mkv'), 330);
    const uploads = [
      makeVideo(path.join(workdir, 'Serie Teste - S01E01.mkv'), 440),
      // Sem temporada no nome: fora de uma biblioteca de séries entra como obra solta.
      makeVideo(path.join(workdir, 'Serie Teste - 02.mkv'), 550),
    ];
    const tvmaze = await startTvmaze(workdir);
    const outside: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith(BASE_URL!) && !/^(data|blob):/.test(request.url())) outside.push(request.url());
    });

    try {
      const setup = await page.request.post('/api/setup', {
        headers: { Origin: new URL(BASE_URL!).origin },
        data: {
          language: 'pt-BR',
          serverName: 'TVmaze E2E',
          admin: account('tvmaze', 'Admin TVmaze'),
          storageLocations: [{ name: 'Disco', path: MEDIA_ROOT }],
          libraries: [{ name: 'Séries', type: 'SERIES', autoOrganize: false, storageLocationPath: MEDIA_ROOT, folderPath: 'series' }],
        },
      });
      expect(setup.status(), 'o servidor precisa estar limpo').toBe(201);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      const shows = (await libraries(page)).find((library) => library.name === 'Séries')!;
      expect((await page.request.post(`/api/libraries/${shows.id}/scan`, { headers: originHeader(page) })).ok()).toBe(true);
      await uploadInto(page, (await systemLibrary(page)).id, uploads);
      await expectDone(page, 'Serie Teste - S01E01.mkv');
      await expectDone(page, 'Serie Teste - 02.mkv');
      await waitJobs(page);
      const series = await mediaId(page, 'Serie Teste');
      const single = await mediaId(page, 'Obra Unica');

      // ---------- desligado por padrão: nada sai ----------
      await page.goto(`/media/${series}`);
      const item = region(page, 'Dados do TVmaze');
      await expect(item.getByRole('button', { name: 'Procurar no TVmaze' })).toBeDisabled();
      await page.goto('/admin/tmdb');
      await expect(page).toHaveURL(/\/admin\/metadata$/);
      const panel = region(page, 'TVmaze');
      const consent = panel.getByRole('checkbox', { name: 'Autorizo o envio de dados ao TVmaze' });
      await expect(consent).not.toBeChecked();
      await expect(panel.getByRole('button', { name: 'Buscar séries do acervo' })).toBeDisabled();
      await expect(panel.locator('input[type="password"]')).toHaveCount(0);
      await shot(page, '50-tvmaze-desligado');
      expect(tvmaze.requests).toEqual([]);

      // ---------- ativar pelo teclado e buscar o acervo, inclusive Não classificados ----------
      await consent.focus();
      await page.keyboard.press('Space');
      await expect(panel.getByRole('switch', { name: /Buscar séries novas/ })).toBeChecked();
      await panel.getByRole('button', { name: 'Testar conexão com o TVmaze' }).click();
      await expect.poll(() => tvmaze.requests.at(-1)?.path).toBe('/shows/1');
      await panel.getByRole('button', { name: 'Buscar séries do acervo' }).click();
      await expect(page.getByRole('dialog')).toContainText('Não classificados');
      await page.getByRole('button', { name: 'Enviar e buscar' }).click();
      await expect(page.getByText(/^Busca concluída\. 2 obras · 1 vinculada · 1 ambígua\.$/)).toBeVisible({ timeout: 60_000 });
      await waitJobs(page);
      await shot(page, '51-tvmaze-acervo');
      await page.goto('/admin/jobs');
      await expect(page.getByRole('main')).toContainText('Metadados · TVmaze');
      await expect(page.getByRole('main')).toContainText('Lote do acervo');

      // ---------- série vinculada sozinha ----------
      await page.goto(`/media/${single}`);
      await expect(item).toContainText('Vinculada ao TVmaze');
      await expect(region(page, 'Dados do TMDB')).toContainText('usa dados do TVmaze');

      // ---------- refilmagens: escolha manual ----------
      await page.goto(`/media/${series}`);
      await expect(item).toContainText('mais de um resultado');
      await item.getByRole('button', { name: 'Procurar no TVmaze' }).click();
      const dialog = page.getByRole('dialog', { name: 'Escolher série no TVmaze' });
      await dialog.getByRole('button', { name: 'Buscar' }).click();
      await expect(dialog.getByRole('radio')).toHaveCount(2);
      await expect(dialog.getByRole('radio', { name: /1999.*Canal Antigo/ })).toBeVisible();
      const preview = dialog.locator('img').first();
      await expect(preview).toHaveAttribute('src', /^\/api\/metadata\/tvmaze-preview\//);
      await expect.poll(() => preview.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
      await shot(page, '52-tvmaze-refilmagens');
      await dialog.getByRole('radio', { name: /2015.*Canal Novo/ }).check();
      await dialog.getByRole('button', { name: 'Usar este resultado' }).click();
      await expect(item).toContainText('Vinculada ao TVmaze', { timeout: 30_000 });
      await waitJobs(page);
      await page.reload();
      await expect(page.getByText('TVmaze 7,5/10', { exact: false })).toBeVisible();
      await expect(page.getByText(/Dados e imagens:/)).toBeVisible();
      await expect(page.getByRole('link', { name: /^TVmaze/ })).toHaveAttribute('href', 'https://www.tvmaze.com/shows/102/sintetica');
      await expect(region(page, 'Elenco e equipe')).toContainText('Pessoa Sintética');
      const hero = await page.getByRole('img', { name: 'Pôster de Serie Teste' }).getAttribute('src');
      expect(hero).toMatch(/^\/api\/artwork\//);
      await expect(region(page, 'Episódios').locator('img').first()).toHaveAttribute('src', hero!);
      await shot(page, '53-tvmaze-detalhe');

      // ---------- episódio solto em Não classificados ----------
      const loose = region(page, 'Episódios soltos');
      await expect(loose).toContainText('1 episódio solto encontrado');
      await expect(loose.getByLabel(/^Episódio de /)).toHaveValue('2');
      await loose.scrollIntoViewIfNeeded();
      await shot(page, '54-tvmaze-episodio-solto');
      await page.setViewportSize({ width: 360, height: 780 });
      await noOverflow(page);
      await loose.scrollIntoViewIfNeeded();
      await shot(page, '55-tvmaze-celular-solto');
      // Nada vem marcado: juntar exige escolher o arquivo e confirmar.
      const choice = loose.getByRole('checkbox', { name: 'Serie Teste - 02.mkv' });
      const join = loose.getByRole('button', { name: 'Juntar à série' });
      await expect(choice).not.toBeChecked();
      await expect(join).toBeDisabled();
      await loose.getByLabel(/^Episódio de /).fill('1');
      await expect(loose).toContainText('Numeração alterada: de T1 E2 para T1 E1');
      await expect(loose).toContainText('T1 E1 já existe: entra como outra versão');
      await expect(choice).not.toBeChecked();
      await noOverflow(page);
      await loose.scrollIntoViewIfNeeded();
      await shot(page, '55b-tvmaze-celular-avisos');
      await loose.getByLabel(/^Episódio de /).fill('2');
      await expect(loose).not.toContainText('Numeração alterada');
      await choice.focus();
      await page.keyboard.press('Space');
      await join.click();
      const confirmation = page.getByRole('dialog');
      await expect(confirmation).toContainText('Serie Teste - 02.mkv → T1 E2');
      await expect(confirmation).toContainText('Não há como desfazer automaticamente');
      // A captura só vale com a animação de abertura terminada.
      await confirmation.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)));
      await shot(page, '55c-tvmaze-celular-confirmacao');
      await confirmation.getByRole('button', { name: 'Juntar' }).click();
      await expect(loose).toHaveCount(0, { timeout: 30_000 });
      await waitJobs(page);
      await page.reload();
      await expect(region(page, 'Episódios')).toContainText('Synthetic chapter two');

      // ---------- celular ----------
      for (const [route, file] of [
        [`/media/${series}`, '56-tvmaze-celular-detalhe'],
        ['/admin/metadata', '57-tvmaze-celular-painel'],
      ] as const) {
        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await noOverflow(page);
        await shot(page, file);
      }

      // ---------- revogar: bloqueia a busca e permite desvincular ----------
      await consent.click();
      await expect(panel.getByRole('button', { name: 'Buscar séries do acervo' })).toBeDisabled();
      const before = tvmaze.requests.length;
      await page.goto(`/media/${series}`);
      await expect(item.getByRole('button', { name: 'Procurar no TVmaze' })).toBeDisabled();
      await expect(item.getByRole('button', { name: 'Atualizar dados' })).toBeDisabled();
      await item.getByRole('button', { name: 'Desvincular' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Desvincular' }).click();
      await expect(item).toContainText('Desvinculada');
      expect(tvmaze.requests.length).toBe(before);

      // ---------- privacidade ----------
      expect(tvmaze.requests.flatMap((request) => request.keys).filter((key) => !['q', 'embed[]'].includes(key))).toEqual([]);
      expect(tvmaze.requests.filter((request) => /mkv|Temporada|nexora-e2e/i.test(request.url))).toEqual([]);
      expect(outside, 'o navegador só fala com o Nexora').toEqual([]);
    } finally {
      tvmaze.close();
    }
  });
});
