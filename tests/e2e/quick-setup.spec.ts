/**
 * Configuração rápida sem biblioteca personalizada. Opt-in: exige um SEGUNDO servidor limpo,
 * com banco, Redis, pasta de mídia e pasta de uploads próprios (`E2E_QUICK_BASE_URL`).
 */
import { expect } from '@playwright/test';
import {
  account,
  cancelTransfer,
  E2E_ROOT,
  escapeRegExp,
  expectDone,
  expectUploadRoles,
  findMedia,
  holdUploads,
  libraries,
  libraryCard,
  login,
  MOVIE_FILE,
  nativeDrop,
  noSendDialog,
  openTransfers,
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
} from './helpers';

const BASE_URL = process.env.E2E_QUICK_BASE_URL;
const MAIN_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8585';

const ADMIN = account('quick', 'Rapido E2E');

test.describe.serial('configuração rápida limpa', () => {
  test.skip(!BASE_URL, 'opt-in: defina E2E_QUICK_BASE_URL apontando para um servidor isolado e limpo');
  test.use({ baseURL: BASE_URL });

  test('só a biblioteca do sistema; envio automático sem modal', async ({ page, workdir }) => {
    expect(new URL(BASE_URL!).origin, 'o servidor rápido precisa ser outro').not.toBe(new URL(MAIN_URL).origin);
    const status = await (await page.request.get('/api/setup/status')).json();
    expect(status.needsSetup, 'o servidor precisa estar limpo').toBe(true);
    const roots = (status.availableRoots as { path: string }[]).map((entry) => entry.path);
    const mediaRoot = roots.find((entry) => E2E_ROOT.test(entry));
    expect(mediaRoot, `raiz de mídia de teste entre ${roots.join(', ')}`).toBeTruthy();

    const title = page.getByRole('heading', { level: 1 });
    const next = page.getByRole('button', { name: 'Avançar' });
    await page.goto('/');
    await page.getByRole('button', { name: /Configuração rápida/ }).click();
    await expect(title).toHaveText('Administrador e servidor');
    await page.getByLabel('Nome', { exact: true }).fill(ADMIN.name);
    await page.getByLabel('E-mail').fill(ADMIN.email);
    await page.getByLabel('Senha', { exact: true }).fill(ADMIN.password);
    await page.getByLabel('Confirmar senha', { exact: true }).fill(ADMIN.password);
    await next.click();
    await expect(title).toHaveText('Diretórios e armazenamento');
    const root = page.getByRole('checkbox', { name: new RegExp(`${escapeRegExp(mediaRoot!)}$`) });
    if (!(await root.isChecked())) await root.click();
    await expect(root).toBeChecked();
    await next.click();
    await expect(title).toHaveText('Interface e personalização');
    await next.click();
    await expect(title).toHaveText('Revisão e conclusão');
    await page.getByRole('button', { name: 'Concluir' }).click();
    await expect(title).toHaveText('Tudo pronto');
    await page.getByRole('button', { name: 'Entrar no Nexora' }).click();
    await expect(title).toContainText(/Bom dia|Boa tarde|Boa noite/);

    expect(await libraries(page)).toHaveLength(1);
    const system = await systemLibrary(page);
    await expectUploadRoles(page);
    await expect(libraryCard(page, system.id)).toContainText('Sistema');

    // Três caminhos sem modal: fora de cartão, no cartão e pelo seletor da biblioteca aberta.
    const names = ['Rapido.Solto.2022.mp4', 'Rapido.Cartao.2022.mp4', 'Rapido.Seletor.2022.mp4'];
    const [loose, onCard, picked] = names.map((name) => uniqueVideo(MOVIE_FILE, workdir, name));
    await nativeDrop(page, title, [loose!]);
    await noSendDialog(page);
    await expectDone(page, names[0]!);
    await page.goto('/');
    await nativeDrop(page, libraryCard(page, system.id), [onCard!]);
    await noSendDialog(page);
    await expectDone(page, names[1]!);
    await uploadInto(page, system.id, picked!);
    await expectDone(page, names[2]!);

    for (const name of names) {
      expect(await settledUpload(page, name)).toMatchObject({ libraryId: system.id, mode: 'auto' });
    }
    expect((await systemLibrary(page)).itemCount).toBe(3);
    expect(await findMedia(page, 'Rapido Solto')).toHaveLength(1);
    await shot(page, '30-configuracao-rapida');
  });

  test('pausar, continuar, cancelar, perder a conexão, navegar e retomar após recarregar', async ({ page, context, workdir }) => {
    await login(page, ADMIN);
    const system = await systemLibrary(page);
    const names = ['Controle.Um.2017.mp4', 'Controle.Dois.2017.mp4', 'Controle.Tres.2017.mp4'];
    const [one, two, three] = names as [string, string, string];
    const paths = names.map((name) => uniqueVideo(MOVIE_FILE, workdir, name));
    const network = await holdUploads(page);
    const held = (count: number) => expect.poll(network.held, { message: `PATCH retidos >= ${count}` }).toBeGreaterThanOrEqual(count);
    const row = (name: string) => transferRow(page, name);

    await uploadInto(page, system.id, paths);
    await held(2);
    await expect(row(three)).toContainText('Na fila');
    const [first] = await uploadsNamed(page, one);
    expect(first, 'sessão criada no servidor').toBeTruthy();

    // Pausar libera a vaga; cancelar o terceiro; continuar o primeiro.
    await row(one).getByRole('button', { name: 'Pausar' }).click();
    await expect(row(one)).toContainText('Pausado');
    await held(3);
    await cancelTransfer(page, three);
    await row(one).getByRole('button', { name: 'Continuar' }).click();
    await held(4);
    await expect(row(one)).toContainText('Enviando');

    // Navegação interna mantém a fila.
    const nav = page.getByRole('navigation', { name: 'Principal' });
    await nav.getByRole('link', { name: 'Caixa de entrada' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Caixa de entrada');
    await nav.getByRole('link', { name: SYSTEM_NAME, exact: true }).click();
    await expect(row(one)).toContainText('Enviando');
    await expect(row(two)).toContainText('Enviando');

    // Queda de rede: os dois falham com aviso e retomam sozinhos quando a conexão volta.
    await context.setOffline(true);
    network.drop();
    for (const name of [one, two]) await expect(row(name)).toContainText('Falha de rede');
    await context.setOffline(false);
    await held(6);
    for (const name of [one, two]) await expect(row(name)).toContainText('Enviando');

    // Recarregar perde o `File`: retoma a mesma sessão escolhendo o mesmo arquivo.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (!(await transferPanel(page).isVisible())) await openTransfers(page);
    for (const [index, name] of [one, two].entries()) {
      await expect(row(name)).toContainText('Pausado');
      const chooser = page.waitForEvent('filechooser');
      await row(name).getByRole('button', { name: 'Retomar (escolher arquivo)' }).click();
      await (await chooser).setFiles(paths[index]!);
      await held(7 + index);
    }
    network.release();
    for (const name of [one, two]) await expectDone(page, name);

    const sessions = await uploadsNamed(page, one);
    expect(sessions.map((entry) => entry.id), 'sem sessão duplicada').toEqual([first!.id]);
    expect((await uploadsNamed(page, three)).filter((entry) => entry.status !== 'CANCELLED')).toEqual([]);
    expect(await findMedia(page, 'Controle Tres')).toHaveLength(0);
    await shot(page, '31-retomada');
  });
});
