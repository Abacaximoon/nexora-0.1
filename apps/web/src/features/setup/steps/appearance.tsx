import { Check } from 'lucide-react';
import { ReduceMotionSwitch } from '@/features/ui/ReduceMotionSwitch';
import { cn } from '@/lib/utils';
import { ACCENTS } from '../model';
import type { StepProps } from './types';

export function AppearanceStep({ data, update }: StepProps) {
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Cor de destaque da sua conta</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {ACCENTS.map((accent) => (
            <label
              key={accent.value}
              className={cn(
                'flex min-h-12 cursor-pointer items-center gap-2.5 rounded-md border px-3 text-sm has-focus-visible:outline-2 has-focus-visible:outline-fg',
                data.accentColor === accent.value ? 'border-fg' : 'border-line-strong',
              )}
            >
              <input
                type="radio"
                name="accent"
                className="sr-only"
                checked={data.accentColor === accent.value}
                onChange={() => update({ accentColor: accent.value })}
              />
              <span aria-hidden className="size-5 shrink-0 rounded-sm" style={{ background: accent.value }} />
              <span className="flex-1">{accent.label}</span>
              {data.accentColor === accent.value && <Check aria-hidden className="size-4" />}
            </label>
          ))}
        </div>
      </fieldset>
      <ReduceMotionSwitch />
    </>
  );
}
