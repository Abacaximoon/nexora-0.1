import { CircleAlert, Compass, FolderOpen, Library as LibraryIcon, Upload, UploadCloud } from 'lucide-react';
import { useState, type DragEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { useLocations } from '@/features/admin/queries';
import { useCan, useCurrentUser, useSetupStatus } from '@/features/auth/session';
import { useInboxList } from '@/features/inbox/queries';
import { resolveDefaultLibrary } from '@/features/libraries/logic';
import { useUploads } from '@/features/uploads/context';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { pendingSetup } from './logic';

function DropArea({ libraryId }: { libraryId?: string }) {
  const { openSend } = useUploads();
  const [over, setOver] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    // O envio em si é tratado pelo UploadProvider (a janela inteira aceita arquivos).
    <button
      type="button"
      onClick={openSend}
      data-upload-library-id={libraryId}
      onDragOver={(event) => hasFiles(event) && setOver(true)}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={() => setOver(false)}
      className={cn('flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed border-line-strong px-4 py-10 text-center hover:border-fg', over && 'border-accent! bg-surface')}
    >
      <UploadCloud aria-hidden className="size-8 text-muted" />
      <span className="text-lg font-semibold">Arraste vídeos ou pastas para cá</span>
      <span className="text-sm text-muted">ou clique para escolher. MP4, MKV, AVI, MOV, WebM e outros</span>
    </button>
  );
}

function InboxPending({ children }: { children: (total: number | undefined) => React.ReactNode }) {
  return children(useInboxList({ page: 1, status: '', libraryId: '' }).data?.total);
}

export function FirstRun({ libraries, children }: { libraries: Library[]; children?: ReactNode }) {
  const can = useCan();
  const user = useCurrentUser();
  const serverName = useSetupStatus().data?.serverName;
  const { openSend } = useUploads();

  const canUpload = can('media.upload');
  const canLibrary = can('library.manage');
  const canStorage = can('storage.manage');
  const locations = useLocations(canStorage);
  const defaultLibrary = resolveDefaultLibrary(libraries, user.preferences?.defaultLibraryId);
  const hasMedia = libraries.some((library) => library.itemCount > 0);

  const guide = [
    canStorage && ['Cadastre um diretório', 'Em Armazenamento, escolha uma pasta que o servidor já enxerga. Os arquivos ficam onde estão.'],
    canLibrary && ['Organize em bibliotecas', 'Crie bibliotecas para separar o acervo e aponte para um diretório. Depois, use "Escanear" para indexar o que já existe.'],
    canUpload && ['Envie vídeos', 'Abra uma biblioteca e envie arquivos ou uma pasta, ou arraste para o cartão dela.'],
    ['Assista', 'O início passa a mostrar o que você está vendo e o que acabou de chegar.'],
  ].filter(Boolean) as [string, string][];

  const pendingList = (inbox: number | undefined) => {
    const pending = pendingSetup({ locations: locations.data?.length, inbox });
    if (!pending.length) return null;
    return (
      <ul aria-label="Pendências" className="flex flex-wrap gap-2">
        {pending.map((item) => (
          <li key={item.id}>
            <Link to={item.to} className={buttonClass('ghost', 'sm')}>
              <CircleAlert aria-hidden className="size-4 shrink-0 text-warning" />
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    );
  };

  const canAct = canUpload || canLibrary || canStorage;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="boas-vindas" className="pt-2 pb-4">
        <div className="min-w-0">
          <h2 id="boas-vindas" className="title-card text-4xl font-bold break-words sm:text-5xl">
            Boas-vindas ao {serverName || 'Nexora'}, {user.name.split(' ')[0]}
          </h2>
          <p className="mt-3 max-w-xl text-muted">
            {canAct
              ? hasMedia
                ? 'Escolha uma biblioteca para ver o acervo ou envie novos vídeos.'
                : 'Envie vídeos ou conecte uma pasta do servidor para começar.'
              : 'Ainda não há mídias disponíveis para você. Assim que o administrador compartilhar conteúdo, ele aparece aqui.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {canUpload && (
              <Button variant="primary" size="lg" onClick={openSend} icon={<Upload aria-hidden className="size-5" />}>
                Enviar arquivos
              </Button>
            )}
            {canLibrary && (
              <Link to="/admin/libraries" className={buttonClass(canUpload ? 'secondary' : 'primary', 'lg')}>
                <LibraryIcon aria-hidden className="size-5" />
                Criar biblioteca
              </Link>
            )}
            {canStorage && (
              <Link to="/admin/storage" className={buttonClass('secondary', 'lg')}>
                <FolderOpen aria-hidden className="size-5" />
                Usar diretório existente
              </Link>
            )}
            {!canAct && (
              <Link to="/explore" className={buttonClass('primary', 'lg')}>
                <Compass aria-hidden className="size-5" />
                Explorar
              </Link>
            )}
          </div>
        </div>
      </section>

      {children}

      {canUpload && <DropArea libraryId={defaultLibrary?.id} />}

      {can('library.view') ? <InboxPending>{pendingList}</InboxPending> : pendingList(undefined)}

      <div>
        <section aria-labelledby="guia" className="border-t border-line pt-6">
          <h2 id="guia" className="text-lg font-semibold">
            Guia rápido
          </h2>
          <ol className="mt-3 flex flex-col gap-3">
            {guide.map(([title, text], index) => (
              <li key={title} className="flex gap-3">
                <span aria-hidden className="w-5 shrink-0 text-sm font-semibold text-muted tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-sm text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
