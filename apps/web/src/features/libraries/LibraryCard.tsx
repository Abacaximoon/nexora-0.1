import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Library } from '@/lib/types';
import { libraryIcon, libraryTypeLabel } from './meta';

export function LibraryCard({ library }: { library: Library }) {
  const Icon = libraryIcon(library);
  return (
    <Link
      to={`/libraries/${library.id}`}
      className="group panel relative flex min-h-44 flex-col justify-between gap-6 overflow-hidden p-5 transition-colors hover:border-line-strong hover:bg-surface-2"
    >
      <span aria-hidden className="brand-gradient absolute inset-x-0 top-0 h-0.5 opacity-60 group-hover:opacity-100" />
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-11 items-center justify-center rounded-md bg-bg-soft">
          <Icon aria-hidden className="size-6 text-[#9dbdff]" />
        </span>
        <ArrowRight aria-hidden className="size-5 text-muted transition-transform group-hover:translate-x-1" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted">{libraryTypeLabel(library.type)}</p>
        <h3 className="text-xl font-bold break-words">{library.name}</h3>
        {library.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{library.description}</p>}
        <p className="mt-3 text-sm">
          {library.itemCount.toLocaleString('pt-BR')} {library.itemCount === 1 ? 'item' : 'itens'}
        </p>
      </div>
    </Link>
  );
}
