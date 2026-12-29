import { Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';

export interface SeriesCoverGuideProps {
  /** Envio ao TVmaze autorizado no servidor. */
  enabled: boolean;
  canConfigure: boolean;
  settingsHref: string;
  busy: boolean;
  onSearch: () => void;
}

/** Próximo passo para uma série sem capa; quem chama decide quando mostrar. */
export function SeriesCoverGuide({ enabled, canConfigure, settingsHref, busy, onSearch }: SeriesCoverGuideProps) {
  return (
    <section aria-label="Série sem capa" className="panel flex flex-col items-start gap-3 p-4">
      <p className="text-sm">
        {enabled
          ? 'Esta série está sem capa. Busque no TVmaze e escolha o resultado certo.'
          : canConfigure
            ? 'Esta série está sem capa. O TVmaze pode trazer capa e episódios, sem cadastro nem chave.'
            : 'Esta série está sem capa. Peça a quem administra o servidor para ativar a busca no TVmaze.'}
      </p>
      {enabled ? (
        <Button variant="primary" disabled={busy} onClick={onSearch} icon={<Search aria-hidden className="size-4" />}>
          Buscar capa
        </Button>
      ) : (
        canConfigure && (
          <Link to={settingsHref} className={buttonClass('primary')}>
            Ativar busca no TVmaze
          </Link>
        )
      )}
    </section>
  );
}
