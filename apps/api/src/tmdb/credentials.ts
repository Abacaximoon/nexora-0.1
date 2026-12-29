import { tmdbCredentialType } from '@nexora/config';
import type { PrismaClient } from '@nexora/database';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { badRequest, conflict } from '../core/errors';

export const CREDENTIAL_SETTING = 'tmdb.credential';

/** AES-256-GCM do OpenSSL (node:crypto). O AAD prende o texto cifrado a este uso. */
const ALGORITHM = 'aes-256-gcm';
const AAD = Buffer.from('nexora.tmdb.v1');

export interface Credential {
  value: string | null;
  source: 'env' | 'panel' | null;
  type: 'token' | 'key' | null;
  /** Há algo salvo que não pode ser decifrado (chave perdida ou dado alterado). */
  unreadable: boolean;
}

interface Sealed {
  iv: string;
  tag: string;
  data: string;
}

/**
 * Credencial do painel: cifrada no banco, com a chave em um arquivo do diretório de configuração.
 * Um dump do banco, sozinho, não revela o segredo.
 */
export class CredentialStore {
  constructor(
    private readonly prisma: Pick<PrismaClient, 'serverSetting' | '$transaction'>,
    private readonly configDir: string,
    private readonly fromEnv: string | null,
  ) {}

  private get keyFile(): string {
    return path.join(this.configDir, 'tmdb.key');
  }

  private async readKey(): Promise<Buffer | 'missing' | 'invalid'> {
    try {
      const key = Buffer.from(await readFile(this.keyFile, 'utf8'), 'base64');
      return key.length === 32 ? key : 'invalid';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
      throw error;
    }
  }

  /** Cria o arquivo da chave sem nunca substituir um existente. */
  private async createKey(): Promise<void> {
    const encoded = randomBytes(32).toString('base64');
    const options = { flag: 'wx', mode: 0o600, flush: true } as const;
    const temporary = `${this.keyFile}.${randomBytes(6).toString('hex')}.tmp`;
    const keepExisting = (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
    };
    try {
      await writeFile(temporary, encoded, options);
      // link é atômico e falha se o destino existe: a chave aparece completa, e a de outro fica.
      await link(temporary, this.keyFile).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code === 'EEXIST') return;
        // Sistema de arquivos sem links rígidos: criação exclusiva direta.
        await writeFile(this.keyFile, encoded, options).catch(keepExisting);
      });
    } finally {
      await rm(temporary, { force: true });
    }
  }

  /** Só chamada com a trava do banco: entre processos do Nexora, um grava por vez. */
  private async ensureKey(): Promise<Buffer> {
    let key = await this.readKey();
    if (typeof key !== 'string') return key;
    await mkdir(this.configDir, { recursive: true });
    // Arquivo corrompido não decifra nada: dá lugar a uma chave nova.
    if (key === 'invalid') await rm(this.keyFile, { force: true });
    await this.createKey();
    // Vale o que ficou no disco: se outro criou primeiro, a chave é a dele.
    key = await this.readKey();
    if (typeof key === 'string') throw new Error('tmdb.key inválida');
    return key;
  }

  async read(): Promise<Credential> {
    if (this.fromEnv) {
      return { value: this.fromEnv, source: 'env', type: tmdbCredentialType(this.fromEnv), unreadable: false };
    }
    const none: Credential = { value: null, source: null, type: null, unreadable: false };
    const row = await this.prisma.serverSetting.findUnique({ where: { key: CREDENTIAL_SETTING } });
    if (!row) return none;
    try {
      // Chave ausente, corrompida ou sem permissão de leitura: ilegível, sem derrubar quem consulta.
      const key = await this.readKey();
      if (typeof key === 'string') return { ...none, unreadable: true };
      const sealed = row.value as unknown as Sealed;
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.iv, 'base64'), { authTagLength: 16 });
      decipher.setAAD(AAD);
      decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
      const value = Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]).toString();
      return { value, source: 'panel', type: tmdbCredentialType(value), unreadable: false };
    } catch {
      return { ...none, unreadable: true };
    }
  }

  async save(input: string): Promise<void> {
    const value = input.trim();
    if (!tmdbCredentialType(value)) {
      throw badRequest(
        'TMDB_CREDENTIAL_INVALID',
        'Informe o token de leitura (v4) ou a chave de API (v3) da sua conta no TMDB.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      // Vale entre processos e é solta pelo banco mesmo se um deles morrer.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('nexora.tmdb.credential'))`;
      const key = await this.ensureKey().catch(() => {
        throw conflict('TMDB_KEY_UNAVAILABLE', 'Não foi possível ler ou criar tmdb.key. Verifique as permissões de /config.');
      });
      const iv = randomBytes(12);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: 16 });
      cipher.setAAD(AAD);
      const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      const sealed = {
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: data.toString('base64'),
      };
      await tx.serverSetting.upsert({
        where: { key: CREDENTIAL_SETTING },
        create: { key: CREDENTIAL_SETTING, value: sealed },
        update: { value: sealed },
      });
    });
  }

  async remove(): Promise<void> {
    await this.prisma.serverSetting.deleteMany({ where: { key: CREDENTIAL_SETTING } });
  }
}
