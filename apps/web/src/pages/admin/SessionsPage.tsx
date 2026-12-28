import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Badge, SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { adminKeys } from '@/features/admin/queries';
import { apiFetch, unwrapList } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useDocumentTitle } from '@/lib/hooks';
import type { AdminSession } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

export default function SessionsPage() {
  useDocumentTitle('Sessões');
  const toast = useToast();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<AdminSession | null>(null);
  const sessions = useQuery({
    queryKey: adminKeys.sessions,
    queryFn: async ({ signal }) => unwrapList<AdminSession>(await apiFetch<unknown>('/api/admin/sessions', { signal }), 'sessions'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/api/admin/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminKeys.sessions });
      setTarget(null);
      toast.success('Sessão encerrada');
    },
    onError: (error) => toast.error('Não foi possível encerrar', getErrorMessage(error)),
  });

  return (
    <>
      <PageHeader title="Sessões" description="Aparelhos conectados ao servidor." />
      {sessions.isPending ? (
        <SkeletonList />
      ) : sessions.isError ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : sessions.data.length === 0 ? (
        <EmptyState title="Nenhuma sessão ativa" />
      ) : (
        <ul className="ui-rows panel divide-y divide-line">
          {sessions.data.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center gap-3 p-4">
              <MonitorSmartphone aria-hidden className="size-5 text-muted" />
              <div className="min-w-0 flex-1 basis-56">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold break-words">
                  {session.userName}
                  {session.current && <Badge tone="info">Esta sessão</Badge>}
                </p>
                <p className="text-sm break-words">
                  {session.deviceName || 'Dispositivo sem nome'} · {session.ipAddress || 'IP desconhecido'}
                </p>
                {session.userAgent && <p className="line-clamp-2 text-xs break-all text-muted">{session.userAgent}</p>}
                <p className="text-xs text-muted">
                  Criada em {formatDate(session.createdAt)} · último acesso {formatDate(session.lastSeenAt)}
                </p>
              </div>
              {!session.current && (
                <Button variant="danger" size="sm" onClick={() => setTarget(session)} aria-label={`Encerrar sessão de ${session.userName} em ${session.deviceName || 'dispositivo sem nome'}`}>
                  Encerrar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Encerrar sessão?"
        description={`${target?.userName ?? ''} precisará entrar novamente neste aparelho.`}
        confirmLabel="Encerrar sessão"
        loading={revoke.isPending}
        onConfirm={() => target && revoke.mutate(target.id)}
      />
    </>
  );
}
