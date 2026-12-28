import { useSetupStatus } from '@/features/auth/session';
import { cn } from '@/lib/utils';
import { FALLBACK_VERSION_NAME } from '@/lib/version';

export function useVersionName(): string {
  return useSetupStatus().data?.versionName ?? FALLBACK_VERSION_NAME;
}

/** Nome da versão com selo BETA discreto. */
export function VersionLabel({ className }: { className?: string }) {
  const name = useVersionName();
  return (
    <p className={cn('flex flex-wrap items-center gap-2 text-xs text-muted', className)}>
      <span>{name}</span>
      {/beta/i.test(name) && (
        // O nome já diz "Beta": o selo é só visual.
        <span aria-hidden className="rounded-sm border border-warning/40 px-1.5 text-[0.625rem] font-semibold tracking-wider text-warning">
          BETA
        </span>
      )}
    </p>
  );
}
