import { useQuery } from '@tanstack/react-query';
import { ApiError, apiFetch } from '@/lib/api';
import { ENGINE_PROVIDER_INFO, type EngineDashboard, type EngineProviderId } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

export const dashboardKey = ['admin', 'metadata'] as const;
export const DASHBOARD_URL = '/api/admin/metadata';
export const GATED = 'Ativado após autorização';
export const PRIVACY =
  'Nunca são enviados arquivos de vídeo, trechos, caminhos completos, credenciais, informações pessoais ou dados internos do servidor.';

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
export const isRunning = (job: EngineDashboard['activeJob']) => Boolean(job && !TERMINAL.has(job.status));

export function useEngineDashboard(enabled = true) {
  return useQuery({
    queryKey: dashboardKey,
    queryFn: async ({ signal }) => {
      const data = await apiFetch<EngineDashboard>(DASHBOARD_URL, { signal });
      if (!data?.settings) throw new ApiError(200, 'INVALID_RESPONSE', 'Resposta inesperada do servidor.');
      return data;
    },
    enabled,
    staleTime: 0,
    // O React Query já suspende o intervalo com a aba oculta.
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && (isRunning(data.activeJob) || data.stats.pending > 0) ? 3_000 : false;
    },
  });
}

export const providerName = (id: string | null | undefined) => {
  if (!id) return 'Servidor';
  if (id === 'tmdb') return 'TMDB';
  if (id === 'tvmaze') return 'TVmaze';
  if (id === 'manual') return 'Edição manual';
  return ENGINE_PROVIDER_INFO[id as EngineProviderId]?.name ?? id;
};

export function engineErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'METADATA_CONSENT_REQUIRED') {
      return 'Autorize a identificação em Administração → Metadados e provedores.';
    }
    if (error.status === 403) return 'Seu papel não permite esta ação.';
    if (error.status === 429) return 'Muitas solicitações em pouco tempo. Aguarde um instante e tente de novo.';
    if (error.status === 503) return `O serviço de metadados está indisponível no momento. Tente mais tarde. (${error.message})`;
  }
  return getErrorMessage(error);
}

/** Só http(s): o endereço vem de um provedor externo. */
export const safeUrl = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);

export function jobSummary(result: unknown): string | null {
  const value = result as Partial<Record<'total' | 'matched' | 'ambiguous' | 'notFound' | 'skipped' | 'failed', number>> | null;
  if (typeof value?.total !== 'number') return null;
  const part = (count: number | undefined, one: string, many: string) => `${count ?? 0} ${count === 1 ? one : many}`;
  return [
    part(value.matched, 'identificada', 'identificadas'),
    part(value.ambiguous, 'ambígua', 'ambíguas'),
    `${value.notFound ?? 0} sem correspondência`,
    part(value.skipped, 'ignorada', 'ignoradas'),
    part(value.failed, 'falha', 'falhas'),
  ].join(', ');
}
