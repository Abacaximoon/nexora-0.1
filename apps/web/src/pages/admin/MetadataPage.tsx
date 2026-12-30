import { PageHeader } from '@/components/ui/headers';
import { EngineSettingsPanel } from '@/features/metadata/engine/EngineSettingsPanel';
import { TmdbPanel } from '@/features/tmdb/TmdbPanel';
import { TvmazePanel } from '@/features/tvmaze/TvmazePanel';
import { useDocumentTitle } from '@/lib/hooks';

export default function MetadataPage() {
  useDocumentTitle('Metadados e provedores');
  return (
    <div className="max-w-4xl">
      <PageHeader title="Metadados e provedores" description="Capas, sinopses, episódios e elenco para o seu acervo." />
      <div className="flex flex-col gap-10">
        <EngineSettingsPanel />
        <TvmazePanel />
        <TmdbPanel />
      </div>
    </div>
  );
}
