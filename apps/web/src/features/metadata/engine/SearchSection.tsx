import { Search } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { apiFetch } from '@/lib/api';
import { ENGINE_PROVIDERS, type EngineProviderId, type EngineSearchResponse, type MediaDetail } from '@/lib/types';
import { itemUrl } from './itemShared';
import { engineErrorMessage, GATED, providerName } from './shared';
import { Thumb } from './StatusSection';

export function SearchSection({
  media,
  disabled,
  gated,
  onUse,
}: {
  media: MediaDetail;
  disabled: boolean;
  gated: boolean;
  onUse: (provider: EngineProviderId, externalId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [year, setYear] = useState(media.year ? String(media.year) : '');
  const [ignoreYear, setIgnoreYear] = useState(false);
  const [provider, setProvider] = useState('all');
  const [found, setFound] = useState<EngineSearchResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gate = useId();
  // Filmes só são atendidos pelo Wikidata.
  const providers: EngineProviderId[] = media.type === 'SERIES' ? [...ENGINE_PROVIDERS] : ['wikidata'];
  const yearError = !ignoreYear && year && !/^(18[7-9]\d|19\d\d|2[01]\d\d|2200)$/.test(year) ? 'Use um ano com quatro dígitos.' : null;

  async function search(event: FormEvent) {
    event.preventDefault();
    if (pending || disabled || yearError) return;
    const params = new URLSearchParams();
    if (query.trim()) params.set('query', query.trim());
    if (!ignoreYear && year) params.set('year', year);
    params.set('ignoreYear', String(ignoreYear));
    if (provider !== 'all') params.set('provider', provider);
    setPending(true);
    setError(null);
    setFound(null);
    try {
      setFound(await apiFetch<EngineSearchResponse>(`${itemUrl(media.id)}/search?${params}`));
    } catch (cause) {
      setError(engineErrorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  const groups = ENGINE_PROVIDERS.map((id) => ({ id, results: found?.results.filter((entry) => entry.provider === id) ?? [] })).filter(
    (group) => group.results.length,
  );

  return (
    <section aria-labelledby="engine-search" className="flex flex-col gap-3">
      <h3 id="engine-search" className="text-base font-semibold">
        Procurar manualmente
      </h3>
      <form onSubmit={(event) => void search(event)} noValidate className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Field label="Título" hint="Vazio usa o título da obra.">
            {(control) => <Input {...control} value={query} maxLength={200} onChange={(event) => setQuery(event.target.value)} />}
          </Field>
          <Field label="Ano" error={yearError}>
            {(control) => (
              <Input {...control} inputMode="numeric" maxLength={4} disabled={ignoreYear} value={year} onChange={(event) => setYear(event.target.value)} />
            )}
          </Field>
        </div>
        <Checkbox label="Ignorar ano" checked={ignoreYear} onChange={setIgnoreYear} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Provedor" className="flex-1">
            {(control) => (
              <Select
                {...control}
                value={provider}
                onChange={setProvider}
                options={[{ value: 'all', label: 'Todos' }, ...providers.map((id) => ({ value: id, label: providerName(id) }))]}
              />
            )}
          </Field>
          <Button
            type="submit"
            loading={pending}
            disabled={disabled}
            aria-describedby={gated ? gate : undefined}
            icon={<Search aria-hidden className="size-4" />}
          >
            Pesquisar
          </Button>
        </div>
        {gated && (
          <p id={gate} className="text-sm text-muted">
            {GATED}: Administração → Metadados e provedores.
          </p>
        )}
      </form>
      {error && <Notice tone="danger">{error}</Notice>}
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {found && (
          <p className="text-sm text-muted">
            {found.results.length === 0
              ? 'Nada encontrado. Tente outro título ou marque “Ignorar ano”.'
              : `${found.results.length} ${found.results.length === 1 ? 'resultado' : 'resultados'}`}
          </p>
        )}
        {found && found.failed.length > 0 && (
          <Notice tone="warning">Não foi possível consultar: {found.failed.map(providerName).join(', ')}.</Notice>
        )}
      </div>
      {groups.map((group) => (
        <div key={group.id}>
          <h4 className="text-sm font-semibold">{providerName(group.id)}</h4>
          <ul aria-label={`Resultados de ${providerName(group.id)}`} className="mt-2 flex flex-col gap-2">
            {group.results.map((result) => (
              <li key={result.externalId} className="panel flex gap-3 p-3 text-sm">
                <Thumb src={result.imageUrl} title={result.title} />
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <span className="font-semibold break-words">
                    {result.title}
                    {result.year ? ` (${result.year})` : ''}
                  </span>
                  {result.originalTitle && result.originalTitle !== result.title && (
                    <span className="text-xs break-words text-muted">{result.originalTitle}</span>
                  )}
                  {result.format && <span className="text-xs">{result.format}</span>}
                  {result.overview && <span className="line-clamp-3 text-xs text-muted">{result.overview}</span>}
                  <Button
                    size="sm"
                    disabled={disabled}
                    aria-label={`Usar este resultado: ${result.title} (${providerName(result.provider)})`}
                    onClick={() => onUse(result.provider, result.externalId)}
                  >
                    Usar este resultado
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
