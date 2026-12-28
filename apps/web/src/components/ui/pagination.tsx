import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './button';

export function Pagination({
  page,
  totalPages,
  onChange,
  summary,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  /** Texto extra antes de "página X de Y" (ex.: total de registros). */
  summary?: string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Paginação" className="mt-8 flex flex-wrap items-center justify-center gap-4">
      <Button disabled={page <= 1} onClick={() => onChange(page - 1)} icon={<ChevronLeft aria-hidden className="size-4" />}>
        Anterior
      </Button>
      {/* Anuncia a troca de página para leitores de tela. */}
      <span aria-live="polite" aria-atomic="true" className="text-sm text-muted">
        {summary ? `${summary} · ` : ''}
        <span className="sr-only">Página </span>
        {page} de {totalPages}
      </span>
      <Button disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Próxima
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </nav>
  );
}
