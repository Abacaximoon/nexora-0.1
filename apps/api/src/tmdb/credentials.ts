import { tmdbCredentialType } from '@nexora/config';
import type { PrismaClient } from '@nexora/database';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { badRequest } from '../core/errors';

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
    private readonly prisma: Pick<PrismaClient, 'serverSetting'>,
    private readonly configDir: string,
    private readonly fromEnv: string | null,
  ) {}

  private get keyFile(): string {
    return path.join(this.configDir, 'tmdb.key');
  }

  private async readKey(): Promise<Buffer | null> {
    try {
      const key = Buffer.from(await readFile(this.keyFile, 'utf8'), 'base64');
      return key.length === 32 ? key : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private async ensureKey(): Promise<Buffer> {
    const current = await this.readKey();
    if (current) return current;
    const key = randomBytes(32);
    await mkdir(this.configDir, { recursive: true });
    const temporary = `${this.keyFile}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await writeFile(temporary, key.toString('base64'), { flag: 'wx', mode: 0o600 });
      await rename(temporary, this.keyFile);
    } finally {
      await rm(temporary, { force: true });
    }
    return key;
  }

  async read(): Promise<Credential> {
    if (this.fromEnv) {
      return { value: this.fromEnv, source: 'env', type: tmdbCredentialType(this.fromEnv), unreadable: false };
    }
    const none: Credential = { value: null, source: null, type: null, unreadable: false };
    const row = await this.prisma.serverSetting.findUnique({ where: { key: CREDENTIAL_SETTING } });
    if (!row) return none;
    const key = await this.readKey();
    try {
      const sealed = row.value as unknown as Sealed;
      const decipher = createDecipheriv(ALGORITHM, key!, Buffer.from(sealed.iv, 'base64'), { authTagLength: 16 });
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
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, await this.ensureKey(), iv, { authTagLength: 16 });
    cipher.setAAD(AAD);
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const sealed = {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    };
    await this.prisma.serverSetting.upsert({
      where: { key: CREDENTIAL_SETTING },
      create: { key: CREDENTIAL_SETTING, value: sealed },
      update: { value: sealed },
    });
  }

  async remove(): Promise<void> {
    await this.prisma.serverSetting.deleteMany({ where: { key: CREDENTIAL_SETTING } });
  }
}
