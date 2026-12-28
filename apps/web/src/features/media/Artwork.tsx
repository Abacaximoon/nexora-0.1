import { useState } from 'react';
import { cn } from '@/lib/utils';

interface ArtworkProps {
  src: string | null;
  title: string;
  /** Vazio quando o título já aparece ao lado. */
  alt?: string;
  showTitle?: boolean;
  className?: string;
}

function ArtworkImage({ src, title, alt = '', showTitle = true, className }: ArtworkProps) {
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        draggable={false}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn('size-full object-cover', className)}
      />
    );
  }
  return (
    <div
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={cn(
        'flex size-full flex-col items-center justify-center gap-1 overflow-hidden bg-linear-to-br from-[#202a48] via-surface to-[#251d40] p-2 text-center',
        className,
      )}
    >
      <span className="font-display text-3xl font-extrabold text-fg/80">{[...title.trim()][0]?.toUpperCase() ?? '?'}</span>
      {showTitle && <span className="line-clamp-3 text-xs text-muted">{title}</span>}
    </div>
  );
}

/** A key reinicia o estado de falha quando a imagem muda. */
export function Artwork(props: ArtworkProps) {
  return <ArtworkImage key={props.src ?? ''} {...props} />;
}
