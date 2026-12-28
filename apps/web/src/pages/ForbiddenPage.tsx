import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { useDocumentTitle } from '@/lib/hooks';

export function ForbiddenPage() {
  useDocumentTitle('Acesso negado');
  return (
    <EmptyState
      icon={<Lock className="size-10" />}
      title="403 · Acesso negado"
      description="Sua conta não tem permissão para esta área. Se precisar dela, fale com o administrador."
      action={
        <Link to="/" className={buttonClass()}>
          Ir para o início
        </Link>
      }
    />
  );
}
