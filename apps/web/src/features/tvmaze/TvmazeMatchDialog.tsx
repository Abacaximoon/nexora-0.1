import { MatchDialog, type MatchDialogProps, type MatchView } from '@/features/media/MatchDialog';
import type { TvmazeSearchResult } from '@/lib/types';
import { TvmazeAttribution } from './TvmazeAttribution';

export type TvmazeMatchDialogProps = Pick<
  MatchDialogProps<TvmazeSearchResult>,
  'open' | 'onOpenChange' | 'initialTitle' | 'initialYear' | 'search' | 'apply'
>;

const view = ({ tvmazeId, title, year, overview, posterUrl, network, language }: TvmazeSearchResult): MatchView => ({
  id: tvmazeId,
  title,
  year,
  overview,
  posterUrl,
  details: [network, language].filter(Boolean).join(' · '),
});

export function TvmazeMatchDialog(props: TvmazeMatchDialogProps) {
  return (
    <MatchDialog
      {...props}
      view={view}
      heading="Escolher série no TVmaze"
      description="O título abaixo é enviado ao TVmaze quando você busca. Confira o ano e a emissora para não confundir refilmagens."
      emptyMessage="Nenhuma série encontrada. Tente o título original ou retire o ano."
      note={<TvmazeAttribution />}
    />
  );
}
