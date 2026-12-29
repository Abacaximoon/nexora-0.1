import { PageHeader } from '@/components/ui/headers';
import { TmdbPanel } from '@/features/tmdb/TmdbPanel';
import { TvmazePanel } from '@/features/tvmaze/TvmazePanel';
import { useDocumentTitle } from '@/lib/hooks';

export default function MetadataPage() {
  useDocumentTitle('Metadados');
  return (
    <div className="max-w-3xl">
      <PageHeader title="Metadados" description="Capas, sinopses, episódios e elenco para o seu acervo." />
      <div className="flex flex-col gap-10">
        <TvmazePanel />
        <TmdbPanel />
      </div>
    </div>
  );
}
