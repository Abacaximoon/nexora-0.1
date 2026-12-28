import { SkeletonList } from '@/components/ui/display';
import { PageHeader } from '@/components/ui/headers';
import { ErrorState, Notice } from '@/components/ui/states';
import { useSetDefaultUiVariant, useUiSettings } from '@/features/ui/queries';
import { VariantPicker } from '@/features/ui/VariantPicker';
import { useDocumentTitle } from '@/lib/hooks';
import { getErrorMessage } from '@/lib/utils';

export default function AppearancePage() {
  useDocumentTitle('Aparência do servidor');
  const settings = useUiSettings();
  const save = useSetDefaultUiVariant();

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader
        title="Aparência"
        description="Interface padrão para quem não escolheu uma própria em Configurações."
      />
      {settings.isPending ? (
        <SkeletonList rows={2} />
      ) : !settings.data ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <>
          <VariantPicker
            legend="Interface padrão do servidor"
            value={settings.data.defaultUiVariant}
            busy={save.isPending}
            onChange={(value) => value && save.mutate(value)}
          />
          {save.isError && <Notice tone="danger">{getErrorMessage(save.error)}</Notice>}
          <p role="status" className="text-sm text-muted">
            {save.isPending ? 'Salvando…' : save.isSuccess ? 'Padrão do servidor salvo.' : ''}
          </p>
        </>
      )}
    </div>
  );
}
