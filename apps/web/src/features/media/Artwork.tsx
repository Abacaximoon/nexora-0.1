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
        'flex size-full items-end overflow-hidden bg-surface-2 p-3',
        className,
      )}
    >
      {showTitle && <span className="title-card line-clamp-4 text-xl leading-tight font-semibold break-words text-muted">{title}</span>}
    </div>
  );
}

/** A key reinicia o estado de falha quando a imagem muda. */
export function Artwork(props: ArtworkProps) {
  return <ArtworkImage key={props.src ?? ''} {...props} />;
}
