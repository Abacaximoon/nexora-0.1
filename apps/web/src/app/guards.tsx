import { useQueryClient } from '@tanstack/react-query';
import { Suspense } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Splash } from '@/components/layout/Splash';
import { clearDraft } from '@/features/setup/draft';
import { ErrorState } from '@/components/ui/states';
import { signedOutKey, useCan, useSession, useSetupHold, useSetupStatus } from '@/features/auth/session';
import { ForbiddenPage } from '@/pages/ForbiddenPage';

/** Só renderiza as rotas depois de saber se há setup pendente e sessão. */
export function RootGate() {
  const setup = useSetupStatus();
  const session = useSession();

  if (setup.data === undefined || session.data === undefined) {
    const error = setup.error ?? session.error;
    if (error && !setup.isFetching && !session.isFetching) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center p-4">
          <ErrorState
            title="Não foi possível falar com o Nexora"
            error={error}
            onRetry={() => {
              void setup.refetch();
              void session.refetch();
            }}
          />
        </main>
      );
    }
    return <Splash />;
  }
  return (
    <Suspense fallback={<Splash />}>
      <Outlet />
    </Suspense>
  );
}

export function SetupGate() {
  const { data } = useSetupStatus();
  // O status pode ser relido (reconexão, por exemplo) antes de o assistente terminar.
  const holding = useSetupHold();
  if (data?.needsSetup || holding) return <Outlet />;
  // Servidor configurado: o rascunho do assistente não tem mais uso.
  clearDraft();
  return <Navigate to="/" replace />;
}

export function GuestGate() {
  const setup = useSetupStatus();
  const { data: user } = useSession();
  const location = useLocation();
  if (setup.data?.needsSetup) return <Navigate to="/setup" replace />;
  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from?.startsWith('/') && !from.startsWith('//') ? from : '/'} replace />;
  }
  return <Outlet />;
}

export function AuthGate() {
  const setup = useSetupStatus();
  const { data: user } = useSession();
  const location = useLocation();
  const queryClient = useQueryClient();
  if (setup.data?.needsSetup) return <Navigate to="/setup" replace />;
  if (!user) {
    // Depois de "Sair", quem entrar em seguida (talvez outra conta) começa pelo início.
    const from = queryClient.getQueryData(signedOutKey) ? undefined : location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  return <Outlet />;
}

/** Exige ao menos uma das permissões de `anyOf`. */
export function RequirePermission({ anyOf }: { anyOf: string[] }) {
  const can = useCan();
  return anyOf.some(can) ? <Outlet /> : <ForbiddenPage />;
}
