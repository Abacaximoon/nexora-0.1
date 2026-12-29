import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/display';
import { Field, Switch } from '@/components/ui/form';
import { PageHeader, SectionTitle } from '@/components/ui/headers';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/ui/states';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { useCan, useCurrentUser, useSetupStatus } from '@/features/auth/session';
import { useLibraries } from '@/features/libraries/queries';
import { TmdbAttribution } from '@/features/tmdb/TmdbAttribution';
import { TvmazeAttribution } from '@/features/tvmaze/TvmazeAttribution';
import { useUpdatePreferences } from '@/features/ui/queries';
import { VariantPicker } from '@/features/ui/VariantPicker';
import { useDocumentTitle } from '@/lib/hooks';
import { ACCENT_COLORS, type AccentColor, type DuplicatePolicy } from '@/lib/types';
import { cn, getErrorMessage } from '@/lib/utils';
import { DEV_NOTICE } from '@/lib/version';

const ACCENT_NAMES: Record<AccentColor, string> = {
  '#397BFF': 'Azul',
  '#895CFF': 'Violeta',
  '#5F6CFF': 'Índigo',
  '#32D296': 'Verde',
};

const SYSTEM_VALUE = 'system';

function LibraryPreferences({ save }: { save: ReturnType<typeof useUpdatePreferences> }) {
  const { defaultLibraryId, hideEmptySystemLibrary, duplicatePolicy } = useCurrentUser().preferences;
  const libraries = useLibraries();
  const systemName = libraries.data?.find((library) => library.isSystem)?.name ?? 'Não classificados';
  const others = libraries.data?.filter((library) => !library.isSystem) ?? [];

  return (
    <section>
      <SectionTitle>Bibliotecas</SectionTitle>
      <Card className="flex flex-col gap-4">
        {libraries.isError && <Notice tone="danger">{getErrorMessage(libraries.error)}</Notice>}
        <Field label="Biblioteca padrão" hint="Destino usado quando nenhuma biblioteca é escolhida.">
          {(control) => (
            <Select
              {...control}
              aria-label="Biblioteca padrão"
              disabled={!libraries.data || save.isPending}
              value={others.some((library) => library.id === defaultLibraryId) ? defaultLibraryId! : SYSTEM_VALUE}
              onChange={(value) => save.mutate({ defaultLibraryId: value === SYSTEM_VALUE ? null : value })}
              options={[
                { value: SYSTEM_VALUE, label: `${systemName} (sistema)` },
                ...others.map((library) => ({ value: library.id, label: library.name })),
              ]}
            />
          )}
        </Field>
        <Field label="Arquivos duplicados" hint="O que fazer quando um envio repete um arquivo que já existe.">
          {(control) => (
            <Select
              {...control}
              aria-label="Arquivos duplicados"
              disabled={save.isPending}
              value={duplicatePolicy ?? 'REVIEW'}
              onChange={(value) => save.mutate({ duplicatePolicy: value as DuplicatePolicy })}
              options={[
                { value: 'REVIEW', label: 'Enviar para revisão' },
                { value: 'SKIP', label: 'Ignorar duplicados' },
              ]}
            />
          )}
        </Field>
        <Switch
          label={`Ocultar ${systemName} na Home quando vazia`}
          description="A biblioteca continua disponível no menu."
          checked={hideEmptySystemLibrary ?? false}
          onChange={(value) => save.mutate({ hideEmptySystemLibrary: value })}
        />
      </Card>
    </section>
  );
}

export function SettingsPage() {
  useDocumentTitle('Configurações');
  const user = useCurrentUser();
  const setup = useSetupStatus().data;
  const can = useCan();
  const save = useUpdatePreferences();
  const { uiVariantOverride, uiVariant, reduceMotion, accentColor } = user.preferences;
  const accent = accentColor?.toUpperCase();
  // Sem escolha própria, a interface efetiva é o padrão do servidor.
  const serverDefault = uiVariantOverride === null ? uiVariant : (setup?.defaultUiVariant ?? 'MINIMAL');

  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <PageHeader title="Configurações" description="Preferências da sua conta." />
      <section>
        <SectionTitle>Aparência</SectionTitle>
        <div className="flex flex-col gap-4">
          <VariantPicker
            legend="Interface"
            value={uiVariantOverride}
            serverDefault={serverDefault}
            busy={save.isPending}
            onChange={(value) => save.mutate({ uiVariant: value })}
          />
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-medium">Cor de destaque</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ACCENT_COLORS.map((value) => (
                <label
                  key={value}
                  className={cn(
                    'panel flex min-h-12 cursor-pointer items-center gap-2.5 px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                    accent === value && 'border-accent! ring-1 ring-accent',
                  )}
                >
                  <input
                    type="radio"
                    name="accent"
                    className="sr-only"
                    checked={accent === value}
                    onChange={() => save.mutate({ accentColor: value })}
                  />
                  <span aria-hidden className="size-5 shrink-0 rounded-full" style={{ background: value }} />
                  <span className="flex-1">{ACCENT_NAMES[value]}</span>
                  {accent === value && <Check aria-hidden className="size-4" />}
                </label>
              ))}
            </div>
          </fieldset>
          <Switch
            label="Reduzir animações"
            description="Salvo na sua conta. A preferência de movimento reduzido do sistema também é respeitada."
            checked={reduceMotion}
            onChange={(value) => save.mutate({ reduceMotion: value })}
          />
          {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
          <p role="status" className="text-sm text-muted">
            {save.isPending ? 'Salvando…' : save.isSuccess ? 'Preferência salva.' : ''}
          </p>
          {can('settings.manage') && (
            <Link to="/admin/appearance" className={cn(buttonClass(), 'self-start')}>
              Aparência padrão do servidor
            </Link>
          )}
        </div>
      </section>
      {can('library.view') && <LibraryPreferences save={save} />}
      <section>
        <SectionTitle>Sobre</SectionTitle>
        <Card className="flex flex-col gap-3">
          <VersionLabel className="text-base font-semibold text-fg" />
          <Notice tone="warning">{DEV_NOTICE}</Notice>
          {setup?.version && <p className="text-xs text-muted">Versão técnica: {setup.version}</p>}
          <section aria-labelledby="creditos" className="flex flex-col gap-2 border-t border-line pt-3">
            <h3 id="creditos" className="text-sm font-semibold">
              Créditos
            </h3>
            <TmdbAttribution />
            <TvmazeAttribution />
          </section>
        </Card>
      </section>
    </div>
  );
}
