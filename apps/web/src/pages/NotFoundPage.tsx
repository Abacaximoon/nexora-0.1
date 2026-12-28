import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
import { useDocumentTitle } from '@/lib/hooks';

export function NotFoundPage() {
  useDocumentTitle('Página não encontrada');
  return (
    <EmptyState
      icon={<Compass className="size-10" />}
      title="Página não encontrada"
      description="Este endereço não existe no Nexora."
      action={
        <Link to="/" className={buttonClass('primary')}>
          Ir para o início
        </Link>
      }
    />
  );
}
