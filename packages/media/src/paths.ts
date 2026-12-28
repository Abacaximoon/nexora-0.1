import { lstat, realpath } from 'node:fs/promises';
import nodePath from 'node:path';
import { MediaError } from './errors';

export interface PathFs {
  realpath(path: string): Promise<string>;
  lstat(path: string): Promise<{ isSymbolicLink(): boolean }>;
}

type PathModule = typeof nodePath.posix;

export function isWithin(root: string, target: string, path: PathModule = nodePath): boolean {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

const notAllowed = () =>
  new MediaError('PATH_NOT_ALLOWED', 'O caminho está fora das raízes de mídia permitidas.');

export class PathGuard {
  readonly roots: string[];

  constructor(
    roots: string[],
    private readonly fs: PathFs = { realpath: (p) => realpath(p), lstat },
    private readonly path: PathModule = nodePath,
  ) {
    this.roots = [...new Set(roots.map((root) => path.resolve(root)))];
  }

  /** Aceita somente caminhos absolutos dentro das raízes, inclusive após resolver symlinks. */
  async resolve(input: string): Promise<string> {
    if (input.includes('\0') || !this.path.isAbsolute(input)) throw notAllowed();
    const target = this.path.resolve(input);
    const lexical = this.roots.filter((root) => isWithin(root, target, this.path));
    if (!lexical.length) throw notAllowed();
    const real = await this.realTarget(target);
    for (const root of lexical) {
      if (isWithin(await this.realTarget(root), real, this.path)) return target;
    }
    throw notAllowed();
  }

  /** Resolve um caminho (relativo ou absoluto) que precisa permanecer dentro de `base`. */
  async resolveInside(base: string, input = ''): Promise<string> {
    if (input.includes('\0')) throw notAllowed();
    const safeBase = await this.resolve(base);
    const target = this.path.resolve(safeBase, input || '.');
    if (!isWithin(safeBase, target, this.path)) throw notAllowed();
    await this.resolve(target);
    if (!isWithin(await this.realTarget(safeBase), await this.realTarget(target), this.path)) {
      throw notAllowed();
    }
    return target;
  }

  /** realpath do ancestral existente mais próximo, seguido do restante ainda não criado. */
  private async realTarget(target: string): Promise<string> {
    const missing: string[] = [];
    let current = target;
    for (;;) {
      try {
        return this.path.join(await this.fs.realpath(current), ...missing);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'ENOENT') {
          throw new MediaError('PATH_UNAVAILABLE', 'Não foi possível acessar o caminho.');
        }
        // Symlink quebrado poderia apontar para fora das raízes.
        const link = await this.fs.lstat(current).catch(() => null);
        if (link?.isSymbolicLink()) throw notAllowed();
        const parent = this.path.dirname(current);
        if (parent === current) return target;
        missing.unshift(this.path.basename(current));
        current = parent;
      }
    }
  }
}
