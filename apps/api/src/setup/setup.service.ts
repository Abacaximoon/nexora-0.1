import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Prisma } from '@nexora/database';
import { ADMINISTRATOR_ROLE, DEFAULT_ACCENT_COLOR, type SessionUser } from '@nexora/shared';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { assertStrongPassword, hashPassword } from '../auth/password';
import { asUiVariant, toSessionUser, UI_DEFAULT_KEY, userWithAccess } from '../auth/session-user';
import { SessionService } from '../auth/session.service';
import { ensureRoles } from '../bootstrap/roles.service';
import { auditData } from '../core/audit.service';
import { ENV, type AppEnv } from '../core/env';
import { AppError, badRequest, conflict } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { applySettingsUpdate, ENGINE_SETTING_KEY, parseEngineState } from '../metadata/settings';
import type { ClientMeta } from '../core/request';
import { APP_VERSION, APP_VERSION_NAME } from '../core/version';
import { folderOverlap, foldersOverlap, insertLibrary, type NewLibrary } from '../libraries/library.writer';
import { ensureSystemLibrary } from '../libraries/system-library';
import { statusOf, type DirectoryInfo } from '@nexora/media';
import { isWithin } from '@nexora/media';
import { StorageService, type PlannedFolder } from '../storage/storage.service';
import { detectHardware } from '../system/hardware';
import { SetupCode } from './setup-code';
import type { SetupDto, SetupLibraryDto } from './setup.dto';

const SETUP_KEY = 'setup.completed';
/** Administrador criado por "Pular configuração". O e-mail é fixo (não é segredo); a senha, aleatória. */
const SKIP_ADMIN = { name: 'Administrador de testes', email: 'admin@nexora.local' };

interface PlannedLocation {
  name: string;
  path: string;
  info: DirectoryInfo;
}

interface PlannedLibrary {
  data: NewLibrary;
  folder: PlannedFolder | null;
  roleIds?: string[];
}

const alreadyCompleted = () =>
  conflict('SETUP_ALREADY_COMPLETED', 'A configuração inicial já foi concluída.');

@Injectable()
export class SetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Configuração inicial');
  private readonly code: SetupCode;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: AppEnv,
  ) {
    this.code = new SetupCode(env.setupCode ?? null);
  }

  /** O código só aparece no log do servidor: quem consegue lê-lo é o dono da instalação. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.code.value) return;
    // Sem resposta do banco, mostra assim mesmo: melhor sobrar do que o dono ficar sem o código.
    if (await this.isCompleted(this.prisma).catch(() => false)) return;
    this.logger.warn(`Código para configurar este servidor: ${this.code.value}`);
  }

  /** Lança 403 quando o servidor exige o código e ele não confere. */
  assertCode(given: unknown): void {
    if (!this.code.accepts(given)) {
      throw new AppError(
        403,
        'SETUP_CODE_INVALID',
        'Código de configuração incorreto. Ele aparece no log do servidor: docker compose logs nexora',
      );
    }
  }

  async status() {
    const [completed, settings] = await Promise.all([
      this.isCompleted(this.prisma),
      this.prisma.serverSetting.findMany({ where: { key: { in: ['server.name', 'server.language', UI_DEFAULT_KEY] } } }),
    ]);
    const setting = (key: string, fallback: string) => {
      const value = settings.find((entry) => entry.key === key)?.value;
      return typeof value === 'string' ? value : fallback;
    };
    return {
      needsSetup: !completed,
      skipAvailable: !completed && this.env.setupSkip,
      codeRequired: !completed && this.code.value !== null,
      serverName: setting('server.name', 'Nexora'),
      language: setting('server.language', 'pt-BR'),
      version: APP_VERSION,
      versionName: APP_VERSION_NAME,
      defaultUiVariant: asUiVariant(setting(UI_DEFAULT_KEY, '')),
      // Depois do setup a rota pública não expõe pastas nem dados da máquina.
      availableRoots: completed ? [] : await this.storage.available(),
      ...(completed ? {} : { hardware: await detectHardware() }),
    };
  }

  async run(input: SetupDto, meta: ClientMeta): Promise<{ user: SessionUser; token: string; expiresAt: Date }> {
    // Checagem antecipada: evita trabalho (e criação de pastas) em servidor já configurado.
    if (await this.isCompleted(this.prisma)) throw alreadyCompleted();
    assertStrongPassword(input.admin.password);

    const locations = await this.planLocations(input);
    const libraries = await this.planLibraries(input.libraries ?? [], locations);
    const passwordHash = await hashPassword(input.admin.password);

    return this.firstRun(async (tx, adminRole, created) => {
      const user = await tx.user.create({
        data: {
          name: input.admin.name,
          email: input.admin.email.toLowerCase(),
          passwordHash,
          roleId: adminRole.id,
          lastLoginAt: new Date(),
          preference: {
            create: { language: input.language, accentColor: input.appearance?.accentColor ?? DEFAULT_ACCENT_COLOR },
          },
        },
        include: userWithAccess,
      });

      const settings: { key: string; value: Prisma.InputJsonValue }[] = [
        // Chave primária: segunda garantia de que o setup acontece uma vez só.
        { key: SETUP_KEY, value: { completedAt: new Date().toISOString() } },
        { key: 'server.name', value: input.serverName },
        { key: 'server.language', value: input.language },
      ];
      if (input.transcode) settings.push({ key: 'transcode', value: { ...input.transcode } });
      if (input.uiVariant) settings.push({ key: UI_DEFAULT_KEY, value: input.uiVariant });
      if (input.appearance) settings.push({ key: 'appearance', value: { ...input.appearance } });
      await tx.serverSetting.createMany({ data: settings });
      // Sem o aceite não se grava nada: o padrão já nega o envio.
      if (input.metadataConsent === true) await this.authorizeMetadata(tx, user.id);

      const locationIds = new Map<string, string>();
      for (const location of locations) {
        const created = await tx.storageLocation.create({
          data: {
            name: location.name,
            path: location.path,
            status: statusOf(location.info),
            filesystemId: location.info.filesystemId,
            lastCheckedAt: new Date(),
          },
        });
        locationIds.set(location.path, created.id);
      }

      for (const library of libraries) {
        const folders = library.folder
          ? [
              {
                storageLocationId: locationIds.get(library.folder.locationPath)!,
                relativePath: library.folder.relativePath,
              },
            ]
          : [];
        await insertLibrary(tx, library.data, folders, library.roleIds ?? [adminRole.id]);
      }

      // Depois das escolhidas: pode usar um local recém-cadastrado ou uma raiz permitida.
      await ensureSystemLibrary(tx, this.storage.guard, created);

      const session = await this.sessions.create(user.id, meta, tx);
      await tx.auditLog.create({
        data: auditData({
          action: 'setup.completed',
          userId: user.id,
          ip: meta.ip,
          details: { locations: locations.length, libraries: libraries.length },
        }),
      });
      // Só agora, com tudo aceito pelo banco e sob o lock do setup.
      const chosen: string[] = [];
      try {
        for (const { folder } of libraries) {
          if (folder) await this.storage.createFolder(folder, chosen);
        }
      } finally {
        // Depois da pasta de sistema, que pode estar dentro de uma delas e precisa sair antes.
        created.push(...chosen);
      }
      return { user: toSessionUser(user, asUiVariant(input.uiVariant)), ...session };
    });
  }

  private async authorizeMetadata(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const key = ENGINE_SETTING_KEY;
    const row = await tx.serverSetting.findUnique({ where: { key } });
    const state = applySettingsUpdate(parseEngineState(row?.value), { consent: true, autoIdentify: true }, { actorId: userId });
    const value = state as unknown as Prisma.InputJsonValue;
    await tx.serverSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  /**
   * "Pular configuração", para testes: cria um administrador com senha aleatória, aplica os padrões e
   * conclui o setup, sem bibliotecas além de "Não classificados". A senha só existe no retorno.
   */
  async skip(meta: ClientMeta) {
    if (!this.env.setupSkip) {
      throw new AppError(403, 'SETUP_SKIP_DISABLED', 'Pular a configuração não está disponível neste servidor.');
    }
    if (await this.isCompleted(this.prisma)) throw alreadyCompleted();
    // O prefixo garante a política de senha; a força vem dos 144 bits aleatórios.
    const credentials = { email: SKIP_ADMIN.email, password: `Aa1!${randomBytes(18).toString('base64url')}` };
    assertStrongPassword(credentials.password);
    const passwordHash = await hashPassword(credentials.password);

    return this.firstRun(async (tx, adminRole, created) => {
      const user = await tx.user.create({
        data: {
          ...SKIP_ADMIN,
          passwordHash,
          roleId: adminRole.id,
          lastLoginAt: new Date(),
          preference: { create: { language: 'pt-BR', accentColor: DEFAULT_ACCENT_COLOR } },
        },
        include: userWithAccess,
      });
      await tx.serverSetting.createMany({
        data: [
          { key: SETUP_KEY, value: { completedAt: new Date().toISOString(), skipped: true } },
          { key: 'server.name', value: 'Nexora' },
          { key: 'server.language', value: 'pt-BR' },
        ],
      });
      await ensureSystemLibrary(tx, this.storage.guard, created);
      const session = await this.sessions.create(user.id, meta, tx);
      await tx.auditLog.create({
        data: auditData({ action: 'setup.skipped', userId: user.id, ip: meta.ip, details: { skipped: true } }),
      });
      return { user: toSessionUser(user, asUiVariant(null)), credentials, ...session };
    });
  }

  /**
   * Transação que conclui o setup uma única vez. Pastas anotadas em `created` são desfeitas se ela
   * falhar.
   */
  private async firstRun<T>(
    work: (tx: Prisma.TransactionClient, adminRole: { id: string }, created: string[]) => Promise<T>,
  ): Promise<T> {
    const created: string[] = [];
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // Serializa setups concorrentes; o segundo só prossegue após o commit do primeiro.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.setup'))`;
          if (await this.isCompleted(tx)) throw alreadyCompleted();

          await ensureRoles(tx);
          const adminRole = await tx.role.findUniqueOrThrow({ where: { name: ADMINISTRATOR_ROLE } });
          return work(tx, adminRole, created);
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (error) {
      if (created.length) await this.storage.removeCreated(created);
      throw error;
    }
  }

  private async isCompleted(db: Prisma.TransactionClient): Promise<boolean> {
    const flag = await db.serverSetting.findUnique({ where: { key: SETUP_KEY } });
    return Boolean(flag) || (await db.user.count()) > 0;
  }

  private async planLocations(input: SetupDto): Promise<PlannedLocation[]> {
    const planned: PlannedLocation[] = [];
    for (const location of input.storageLocations ?? []) {
      const valid = await this.storage.validateLocationPath(location.path);
      if (planned.some((p) => p.name === location.name || p.path === valid.path)) {
        throw badRequest('DUPLICATE_STORAGE', 'Há locais de armazenamento repetidos.');
      }
      planned.push({ name: location.name, ...valid });
    }
    return planned;
  }

  private async planLibraries(
    libraries: SetupLibraryDto[],
    locations: PlannedLocation[],
  ): Promise<PlannedLibrary[]> {
    // Só valida: as pastas são criadas na transação do setup.
    const chosen = libraries.map((library) => {
      const { storageLocationPath, folderPath, roleIds, ...data } = library;
      let location: PlannedLocation | undefined;
      if (storageLocationPath) {
        const wanted = path.resolve(storageLocationPath);
        location = locations.find((entry) => entry.path === wanted);
      } else if (folderPath) {
        location = path.isAbsolute(folderPath)
          ? locations.find((entry) => isWithin(entry.path, path.resolve(folderPath)))
          : locations.length === 1
            ? locations[0]
            : undefined;
      }
      if ((storageLocationPath || folderPath) && !location) {
        throw badRequest('STORAGE_NOT_FOUND', `Não há local de armazenamento para a biblioteca "${data.name}".`);
      }
      return { data, folderPath, location, roleIds };
    });

    const planned: PlannedLibrary[] = [];
    for (const { data, folderPath, location, roleIds } of chosen) {
      const folder = location ? await this.storage.planFolder(location.path, folderPath) : null;
      const record = (f: PlannedFolder) => ({ storageLocationId: f.locationPath, relativePath: f.relativePath });
      if (folder && planned.some((p) => p.folder && foldersOverlap(record(p.folder), record(folder)))) {
        throw folderOverlap();
      }
      planned.push({ data, folder, roleIds });
    }
    return planned;
  }
}
