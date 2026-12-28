import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './button';

export function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Paginação" className="mt-8 flex flex-wrap items-center justify-center gap-4">
      <Button disabled={page <= 1} onClick={() => onChange(page - 1)} icon={<ChevronLeft aria-hidden className="size-4" />}>
        Anterior
      </Button>
      <span className="text-sm text-muted">
        {page} de {totalPages}
      </span>
      <Button disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        Próxima
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </nav>
  );
}
