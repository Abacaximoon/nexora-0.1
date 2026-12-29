// Logo oficial (arquivo `blue_short` de themoviedb.org/assets), sem alterações de cor ou proporção.
import logo from './tmdb-logo.svg';

/** Atribuição exigida pelos termos do TMDB; o aviso fica em inglês, palavra por palavra. */
export function TmdbAttribution() {
  return (
    <div className="flex flex-col items-start gap-2">
      <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="flex min-h-8 items-center">
        {/* Menor que a marca do Nexora, como o TMDB pede. */}
        <img src={logo} alt="The Movie Database (TMDB)" width={108} height={14} className="h-3.5 w-auto" />
      </a>
      <p lang="en" className="text-xs text-muted">
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
      <p className="text-xs text-muted">Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.</p>
    </div>
  );
}
