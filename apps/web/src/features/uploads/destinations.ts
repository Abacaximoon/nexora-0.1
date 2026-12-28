/** Para onde um envio vai: cartão > rota da biblioteca > preferência > biblioteca do sistema. */
import { apiFetch, unwrapList } from '@/lib/api';
import type { Library, SessionUser } from '@/lib/types';
import type { Destination } from './manager';

/** `isSystem` e `defaultLibraryId` são opcionais: servidores anteriores não os enviam. */
export type LibraryLike = Library & { isSystem?: boolean };

export const preferredLibraryOf = (user: SessionUser) =>
  (user.preferences as { defaultLibraryId?: string | null } | undefined)?.defaultLibraryId ?? null;

export const fetchLibraries = async () =>
  unwrapList<LibraryLike>(await apiFetch<unknown>('/api/libraries'), 'libraries');

export interface DestinationRequest {
  /** Cartão, item de navegação ou argumento de `openFiles`. */
  explicitId: string | null;
  explicitName?: string | null;
  routeId: string | null;
  preferredId: string | null;
  /** `null`: a lista ainda não chegou ou não pôde ser lida. */
  libraries: LibraryLike[] | null;
}

export type Resolution = { ok: true; destination: Destination; notice?: string } | { ok: false; reason: string };

const into = (libraryId: string, libraryName: string | null): Destination => ({ libraryId, libraryName, mode: 'auto' });
const INBOX: Destination = { libraryId: null, libraryName: null, mode: 'inbox' };

export function resolveDestination(request: DestinationRequest): Resolution {
  const { explicitId, explicitName, routeId, preferredId, libraries } = request;
  const find = (id: string) => libraries?.find((library) => library.id === id);

  // Destino apontado pelo usuário: ou vale ele, ou nada é enviado.
  const asked = explicitId ?? routeId;
  if (asked) {
    const library = find(asked);
    if (library) return { ok: true, destination: into(library.id, library.name) };
    // Sem a lista, quem decide o acesso é o servidor, na criação do envio.
    if (!libraries) return { ok: true, destination: into(asked, explicitId ? (explicitName ?? null) : null) };
    return { ok: false, reason: 'Nenhum arquivo foi enviado: esta biblioteca não existe ou você não tem acesso a ela.' };
  }

  if (preferredId) {
    const library = find(preferredId);
    if (library) return { ok: true, destination: into(library.id, library.name) };
    if (!libraries) return { ok: true, destination: into(preferredId, null) };
  }
  const system = libraries?.find((library) => library.isSystem);
  if (system) {
    return {
      ok: true,
      destination: into(system.id, system.name),
      notice: preferredId ? `Sua biblioteca padrão não está disponível; usando “${system.name}”.` : undefined,
    };
  }
  return {
    ok: true,
    destination: INBOX,
    notice: 'Nenhuma biblioteca padrão disponível; os arquivos vão para a Caixa de entrada.',
  };
}
