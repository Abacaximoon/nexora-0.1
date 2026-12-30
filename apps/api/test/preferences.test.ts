import 'reflect-metadata';
import { displayVersion } from '@nexora/config';
import { DEFAULT_ACCENT_COLOR } from '@nexora/shared';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SettingsController, UiSettingsDto } from '../src/admin/settings';
import { AuthController, UpdatePreferencesDto } from '../src/auth/auth.controller';
import { REQUIRED_ALL } from '../src/auth/decorators';
import { loadSessionUser } from '../src/auth/session-user';
import { createValidationPipe } from '../src/core/validation';
import { SetupDto } from '../src/setup/setup.dto';

const validate = (metatype: new () => object, value: unknown) =>
  createValidationPipe().transform(value, { type: 'body', metatype });

const account = (uiVariant: string | null) =>
  ({
    id: 'u',
    name: 'A',
    email: 'a@b.co',
    role: { id: 'r', name: 'User', permissions: [] },
    preference: { uiVariant },
  }) as never;

const settings = (value: unknown) => ({
  serverSetting: { findUnique: vi.fn(async () => (value === undefined ? null : { value })) },
});

describe('interface efetiva', () => {
  it.each([
    [null, undefined, 'MINIMAL'],
    [null, 'BETA', 'BETA'],
    [null, 'valor-invalido', 'MINIMAL'],
    ['MINIMAL', 'BETA', 'MINIMAL'],
  ])('escolha %s com padrão %s resulta em %s', async (own, server, expected) => {
    const user = await loadSessionUser(settings(server) as never, account(own));
    expect(user.preferences).toMatchObject({ uiVariant: expected, uiVariantOverride: own });
  });

  it('não consulta o padrão quando o usuário já escolheu', async () => {
    const db = settings('MINIMAL');
    await loadSessionUser(db as never, account('BETA'));
    expect(db.serverSetting.findUnique).not.toHaveBeenCalled();
  });
});

describe('alteração de preferência', () => {
  it('grava somente no próprio usuário e permite voltar ao padrão', async () => {
    const upsert = vi.fn(async () => ({ theme: 'dark', uiVariant: null }));
    const prisma = { ...settings('BETA'), userPreference: { upsert } };
    const controller = new AuthController({} as never, {} as never, {} as never, prisma as never);
    const auth = { sessionId: 's', user: { id: 'u', preferences: { theme: 'dark' } } } as never;

    await expect(controller.preferences({ uiVariant: null }, auth)).resolves.toMatchObject({
      user: { id: 'u', preferences: { theme: 'dark', uiVariant: 'BETA', uiVariantOverride: null } },
    });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u' } }));
  });

  const change = async (body: object) => {
    const upsert = vi.fn(async ({ update }: { update: Record<string, unknown> }) => ({
      uiVariant: update.uiVariant ?? null,
      accentColor: update.accentColor ?? '#9CCB9A',
      reduceMotion: update.reduceMotion ?? true,
    }));
    const prisma = { ...settings('BETA'), userPreference: { upsert } };
    const controller = new AuthController({} as never, {} as never, {} as never, prisma as never);
    const dto = await validate(UpdatePreferencesDto, body);
    const { user } = await controller.preferences(dto, { sessionId: 's', user: { id: 'u' } } as never);
    return { data: upsert.mock.calls[0]![0].update, preferences: user.preferences };
  };

  it('grava cor e movimento sem tocar no que foi omitido', async () => {
    const { data, preferences } = await change({ accentColor: '#8fbce6', reduceMotion: true });
    expect(data).toEqual({ uiVariant: undefined, accentColor: '#8FBCE6', reduceMotion: true });
    expect(preferences).toMatchObject({ accentColor: '#8FBCE6', reduceMotion: true, uiVariant: 'BETA' });
  });

  it('null volta aos padrões', async () => {
    const { data } = await change({ accentColor: null, reduceMotion: null });
    expect(data).toEqual({ uiVariant: undefined, accentColor: DEFAULT_ACCENT_COLOR, reduceMotion: false });
  });

  it('valida cor, movimento e corpo sem campos conhecidos', async () => {
    for (const body of [
      { accentColor: '#000000' },
      { accentColor: '#7c5cff' },
      { accentColor: '#397BFF' },
      { accentColor: 1 },
      { reduceMotion: 'true' },
      { theme: 'light' },
    ]) {
      await expect(validate(UpdatePreferencesDto, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('usa um único padrão de cor e trata o default antigo como padrão', async () => {
    const accentOf = async (accentColor?: string) => {
      const row = { id: 'u', role: { permissions: [] }, preference: { uiVariant: 'BETA', accentColor } };
      return (await loadSessionUser(settings(undefined) as never, row as never)).preferences.accentColor;
    };
    expect(await accentOf()).toBe(DEFAULT_ACCENT_COLOR);
    expect(await accentOf('#7c5cff')).toBe(DEFAULT_ACCENT_COLOR);
    // Paleta anterior à 0.3.0: o banco guarda o valor antigo e a leitura o traduz.
    expect(await accentOf('#397BFF')).toBe(DEFAULT_ACCENT_COLOR);
    expect(await accentOf('#32D296')).toBe('#9CCB9A');
    expect(await accentOf('#F0A3AE')).toBe('#F0A3AE');
    const schema = readFileSync(join(__dirname, '../../../packages/database/prisma/schema.prisma'), 'utf8');
    expect(schema).toMatch(new RegExp(`accentColor\\s+String\\s+@default\\("${DEFAULT_ACCENT_COLOR}"\\)`));
  });

  it('valida os valores aceitos', async () => {
    await expect(validate(UpdatePreferencesDto, { uiVariant: null })).resolves.toBeDefined();
    await expect(validate(UpdatePreferencesDto, {})).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(validate(UpdatePreferencesDto, { uiVariant: 'x' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(validate(UiSettingsDto, { defaultUiVariant: null })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('padrão do servidor exige settings.manage', () => {
    expect(Reflect.getMetadata(REQUIRED_ALL, SettingsController)).toEqual(['settings.manage']);
  });
});

describe('setup rápido', () => {
  const minimal = {
    language: 'pt-BR',
    serverName: 'Casa',
    admin: { name: 'Admin', email: 'a@b.co', password: 'frase longa 42' },
  };

  it('aceita somente os campos obrigatórios, listas vazias e a interface opcional', async () => {
    await expect(validate(SetupDto, minimal)).resolves.toMatchObject(minimal);
    await expect(
      validate(SetupDto, { ...minimal, storageLocations: [], libraries: [], uiVariant: 'BETA' }),
    ).resolves.toMatchObject({ uiVariant: 'BETA' });
    await expect(validate(SetupDto, { ...minimal, uiVariant: 'x' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('versão apresentada', () => {
  it('deriva o nome da versão técnica', () => {
    expect(displayVersion('0.2.0-beta.1')).toBe('Nexora 0.2.0 Beta');
    expect(displayVersion('1.0.0')).toBe('Nexora 1.0.0');
  });
});
