import { MatchDialog, type MatchDialogProps, type MatchView } from '@/features/media/MatchDialog';
import type { TmdbMediaKind, TmdbSearchResult } from '@/lib/types';

export interface TmdbMatchDialogProps
  extends Pick<MatchDialogProps<TmdbSearchResult>, 'open' | 'onOpenChange' | 'initialTitle' | 'initialYear' | 'search' | 'apply'> {
  kind: TmdbMediaKind;
}

const view = ({ tmdbId, title, originalTitle, year, overview, posterUrl }: TmdbSearchResult): MatchView => ({
  id: tmdbId,
  title,
  originalTitle,
  year,
  overview,
  posterUrl,
});

export function TmdbMatchDialog({ kind, ...props }: TmdbMatchDialogProps) {
  return (
    <MatchDialog
      {...props}
      view={view}
      heading={kind === 'tv' ? 'Corrigir série no TMDB' : 'Corrigir filme no TMDB'}
      description="O título e o ano abaixo são enviados ao TMDB quando você busca."
      emptyMessage={`${kind === 'tv' ? 'Nenhuma série encontrada' : 'Nenhum filme encontrado'}. Tente outro título ou retire o ano.`}
    />
  );
}