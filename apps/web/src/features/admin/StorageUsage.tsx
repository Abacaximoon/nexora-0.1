import { Progress } from '@/components/ui/display';
import { formatBytes } from '@/lib/format';
import type { LibraryUsage } from '@/lib/types';

export function StorageUsage({
  name,
  totalBytes,
  freeBytes,
  libraryUsage,
}: {
  name: string;
  totalBytes: number | null;
  freeBytes: number | null;
  libraryUsage: LibraryUsage[];
}) {
  const known = totalBytes != null && freeBytes != null && totalBytes > 0;
  const percent = known ? ((totalBytes - freeBytes) / totalBytes) * 100 : 0;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {known ? (
        <>
          <Progress
            value={percent}
            label={`Disco de ${name}: ${Math.round(percent)}% ocupado`}
            tone={percent >= 92 ? 'danger' : percent >= 80 ? 'warning' : 'info'}
          />
          <p className="flex flex-wrap justify-between gap-2 text-muted">
            <span>
              {formatBytes(totalBytes - freeBytes)} de {formatBytes(totalBytes)} ocupados no disco
            </span>
            <span>{formatBytes(freeBytes)} livres</span>
          </p>
        </>
      ) : (
        <p className="text-muted">Capacidade do disco indisponível.</p>
      )}
      {libraryUsage.length > 0 && (
        <ul aria-label={`Uso por biblioteca em ${name}`} className="divide-y divide-line border-t border-line">
          {libraryUsage.map((usage) => (
            <li key={usage.libraryId} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 break-words">{usage.name}</span>
              <span className="shrink-0 tabular-nums">{formatBytes(usage.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
