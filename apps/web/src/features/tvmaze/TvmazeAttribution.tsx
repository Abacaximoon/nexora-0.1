const HOME = 'https://www.tvmaze.com/';
const LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/';

const link = (href: string, text: string) => (
  <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">
    {text}
    <span className="sr-only"> (abre em nova aba)</span>
  </a>
);

/** Atribuição pedida pela licença da API: fonte com link e CC BY-SA. */
export function TvmazeAttribution({ workUrl, licenseUrl }: { workUrl?: string | null; licenseUrl?: string | null }) {
  return (
    <p className="text-xs text-muted">
      Dados e imagens: {link(workUrl?.startsWith(HOME) ? workUrl : HOME, 'TVmaze')}, sob a licença{' '}
      {link(licenseUrl?.startsWith('https://creativecommons.org/') ? licenseUrl : LICENSE, 'CC BY-SA 4.0')}. Sinopses e nomes
      podem vir em inglês.
    </p>
  );
}
