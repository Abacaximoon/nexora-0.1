import { useRouteError } from 'react-router-dom';
import { ErrorState } from '@/components/ui/states';

export function RouteErrorPage() {
  const error = useRouteError();
  return (
    <div className="mx-auto max-w-lg p-4 pt-16">
      {/* Recarregar também recupera falhas ao baixar partes do app após uma atualização. */}
      <ErrorState title="Algo deu errado nesta tela" error={error} onRetry={() => window.location.reload()} />
    </div>
  );
}
