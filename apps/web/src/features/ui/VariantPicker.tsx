import { Check } from 'lucide-react';
import { useId } from 'react';
import type { UiVariant } from '@/lib/types';
import { cn } from '@/lib/utils';

// As duas opções têm o mesmo desenho; o nome é o que as distingue.
const DESCRIPTION = 'Menu lateral, destaque rotativo, brilho suave e cantos amplos.';

export const UI_VARIANT_INFO: Record<UiVariant, { label: string; description: string }> = {
  MINIMAL: { label: 'Minimalista', description: DESCRIPTION },
  BETA: { label: 'Beta', description: DESCRIPTION },
};

/** Miniatura do arranjo da interface, desenhada com os tokens do próprio tema. */
export function VariantPreview() {
  const canvas = 'ui-canvas flex h-28 gap-1.5 overflow-hidden rounded-md border border-line p-1.5';
  return (
    <span aria-hidden data-ui="minimal" className={canvas}>
      <span className="ui-sidebar flex w-1/4 flex-col gap-1 rounded-sm border border-line p-1">
        <span className="brand-gradient h-2 w-2 rounded-sm" />
        <span className="ui-nav-active mt-1 h-2 rounded-sm bg-surface-2" />
        <span className="h-2 rounded-sm bg-line" />
        <span className="h-2 rounded-sm bg-line" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="panel flex h-10 items-end p-1.5">
          <span className="brand-gradient h-2 w-1/3 rounded-full" />
        </span>
        <span className="grid flex-1 grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((item) => (
            <span key={item} className="panel" />
          ))}
        </span>
      </span>
    </span>
  );
}
export interface VariantPickerProps {
  legend: string;
  /** `null` = seguir o padrão do servidor (só quando `serverDefault` é informado). */
  value: UiVariant | null;
  onChange: (value: UiVariant | null) => void;
  serverDefault?: UiVariant;
  busy?: boolean;
}

export function VariantPicker({ legend, value, onChange, serverDefault, busy }: VariantPickerProps) {
  const name = useId();
  const options: { value: UiVariant | null; label: string; description: string }[] = (
    ['MINIMAL', 'BETA'] as const
  ).map((variant) => ({ value: variant, ...UI_VARIANT_INFO[variant] }));
  if (serverDefault) {
    options.unshift({
      value: null,
      label: 'Seguir o padrão do servidor',
      description: `Hoje: ${UI_VARIANT_INFO[serverDefault].label}.`,
    });
  }

  return (
    <fieldset aria-busy={busy || undefined} className="min-w-0">
      <legend className="mb-2 text-sm font-medium">{legend}</legend>
      <div className={cn('grid gap-3', serverDefault ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
        {options.map((option) => {
          const checked = value === option.value;
          const id = `${name}-${option.value ?? 'server'}`;
          return (
            <label
              key={id}
              className={cn(
                'panel flex cursor-pointer flex-col gap-2 p-3 transition-colors hover:border-line-strong has-focus-visible:outline-2 has-focus-visible:outline-[#a9c4ff]',
                checked && 'border-accent! ring-1 ring-accent',
              )}
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={checked}
                aria-labelledby={`${id}-label`}
                aria-describedby={`${id}-description`}
                onChange={() => onChange(option.value)}
              />
              <VariantPreview />
              <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                <span id={`${id}-label`}>{option.label}</span>
                {checked && <Check aria-hidden className="size-4 shrink-0" />}
              </span>
              <span id={`${id}-description`} className="text-xs text-muted">
                {option.description}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
