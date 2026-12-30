import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge, SkeletonList } from '@/components/ui/display';
import { SectionTitle } from '@/components/ui/headers';
import { ErrorState, Notice } from '@/components/ui/states';
import { deviceName } from '@/features/auth/deviceName';
import { apiFetch, unwrapList } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { OwnSession } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

export const ownSessionsKey = ['account', 'sessions'] as const;

export function SessionsSection() {
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: ownSessionsKey,
    queryFn: async ({ signal }) => unwrapList<OwnSession>(await apiFetch('/api/auth/sessions', { signal }), 'sessions'),
  });
  /** Sem id, encerra todas as outras. */
  const revoke = useMutation({
    mutationFn: (id: string | null) => apiFetch<void>(`/api/auth/sessions${id ? `/${id}` : ''}`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ownSessionsKey }),
  });
  const others = sessions.data?.some((session) => !session.current) ?? false;

  return (
    <section>
      <SectionTitle
        actions={
          others ? (
            <Button size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(null)}>
              Sair de todos os outros
            </Button>
          ) : undefined
        }
      >
        Aparelhos conectados
      </SectionTitle>
      {revoke.isError && <Notice tone="danger">{getErrorMessage(revoke.error)}</Notice>}
      {sessions.isPending ? (
        <SkeletonList rows={1} />
      ) : !sessions.data ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {sessions.data.map((session) => {
            const name = session.deviceName ?? (session.current ? deviceName() : 'Aparelho sem nome');
            return (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium break-words">
                    {name}
                    {session.current && <Badge>Este aparelho</Badge>}
                  </p>
                  <p className="text-sm text-muted">
                    Visto em {formatDate(session.lastSeenAt)}
                    {session.ipAddress ? `, de ${session.ipAddress}` : ''}
                  </p>
                </div>
                {!session.current && (
                  <Button size="sm" variant="ghost" disabled={revoke.isPending} aria-label={`Desconectar ${name}`} onClick={() => revoke.mutate(session.id)}>
                    Desconectar
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
