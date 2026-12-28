import { CircleAlert, Compass, FolderOpen, Library as LibraryIcon, Upload, UploadCloud } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '@/components/ui/button';
import { useLocations } from '@/features/admin/queries';
import { useCan, useCurrentUser, useSetupStatus } from '@/features/auth/session';
import { useInboxList } from '@/features/inbox/queries';
import { useUploads } from '@/features/uploads/context';
import type { Library } from '@/lib/types';
import { cn } from '@/lib/utils';
import { pendingSetup } from './logic';

/** Ilustração original: telas em órbita ao redor do "N" de conexão. */
function Orbit() {
  return (
    <svg viewBox="0 0 240 200" aria-hidden focusable="false" className="mx-auto w-full max-w-64">
      <defs>
        <linearGradient id="nx-orbit" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#397BFF" />
          <stop offset="1" stopColor="#895CFF" />
        </linearGradient>
      </defs>
      <ellipse cx="120" cy="100" rx="104" ry="62" fill="none" stroke="url(#nx-orbit)" strokeOpacity="0.45" strokeDasharray="4 8" />
      <circle cx="120" cy="100" r="46" fill="url(#nx-orbit)" fillOpacity="0.16" />
      <path fill="url(#nx-orbit)" transform="translate(88 68) scale(2)" d="M4 4h7.5L21 17.5V4h7v24h-7.5L11 14.5V28H4z" />
      {[
        [20, 62],
        [178, 38],
        [160, 140],
      ].map(([x, y], index) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <g className="ui-float" style={{ animationDelay: `${index * -1.6}s` }}>
            <rect width="46" height="32" rx="7" fill="#151a38" stroke="url(#nx-orbit)" />
            <path d="M19 10l11 6-11 6z" fill="#f4f6ff" />
          </g>
        </g>
      ))}
    </svg>
  );
}

function DropArea() {
  const { openSend } = useUploads();
  const [over, setOver] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    // O envio em si é tratado pelo UploadProvider (a janela inteira aceita arquivos).
    <button
      type="button"
      onClick={openSend}
      aria-haspopup="dialog"
      onDragOver={(event) => hasFiles(event) && setOver(true)}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={() => setOver(false)}
      className={cn('ui-drop flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center', over && 'ui-drop-over')}
    >
      <UploadCloud aria-hidden className="size-10 text-[#9dbdff]" />
      <span className="font-display text-lg font-bold">Arraste vídeos ou pastas para cá</span>
      <span className="text-sm text-muted">ou clique para escolher · MP4, MKV, AVI, MOV, WebM e outros</span>
    </button>
  );
}

function InboxPending({ children }: { children: (total: number | undefined) => React.ReactNode }) {
  return children(useInboxList({ page: 1, status: '', libraryId: '' }).data?.total);
}

export function FirstRun({ libraries }: { libraries: Library[] }) {
  const can = useCan();
  const user = useCurrentUser();
  const serverName = useSetupStatus().data?.serverName;
  const { openSend } = useUploads();

  const canUpload = can('media.upload');
  const canLibrary = can('library.manage');
  const canStorage = can('storage.manage');
  const locations = useLocations(canStorage);

  const guide = [
    canStorage && ['Cadastre um diretório', 'Em Armazenamento, escolha uma pasta que o servidor já enxerga. Os arquivos ficam onde estão.'],
    canLibrary && ['Crie uma biblioteca', 'Dê um nome, escolha o tipo e aponte para o diretório. Depois, use "Escanear" para indexar o que já existe.'],
    canUpload && ['Envie novos vídeos', 'Arraste para esta página. O que precisar de revisão vai para a Caixa de entrada.'],
    ['Assista', 'O início passa a mostrar destaques, o que você está assistindo e as novidades.'],
  ].filter(Boolean) as [string, string][];

  const pendingList = (inbox: number | undefined) => {
    const pending = pendingSetup({
      locations: locations.data?.length,
      libraries: canLibrary ? libraries.length : undefined,
      media: 0,
      inbox,
    });
    return (
      <section aria-labelledby="pendencias" className="panel p-5">
        <h2 id="pendencias" className="text-lg font-semibold">
          Pendências
        </h2>
        <ul className="mt-3 flex flex-col gap-2">
          {pending.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-sm">
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              {item.to ? (
                <Link to={item.to} className="underline underline-offset-2">
                  {item.label}
                </Link>
              ) : (
                <span>{item.label}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const canAct = canUpload || canLibrary || canStorage;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="boas-vindas" className="ui-welcome grid items-center gap-6 rounded-xl border border-line p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          <h2 id="boas-vindas" className="text-2xl font-extrabold break-words sm:text-4xl">
            Boas-vindas ao {serverName || 'Nexora'}, {user.name.split(' ')[0]}
          </h2>
          <p className="mt-3 max-w-xl text-muted">
            {canAct
              ? 'Seu acervo ainda está vazio. Envie vídeos ou conecte uma pasta do servidor para começar.'
              : 'Ainda não há mídias disponíveis para você. Assim que o administrador compartilhar conteúdo, ele aparece aqui.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {canUpload && (
              <Button variant="primary" size="lg" onClick={openSend} aria-haspopup="dialog" icon={<Upload aria-hidden className="size-5" />}>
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
        <div className="hidden sm:block">
          <Orbit />
        </div>
      </section>

      {canUpload && <DropArea />}

      <div className={cn('grid items-start gap-4', canAct && 'lg:grid-cols-2')}>
        {canAct && (can('library.view') ? <InboxPending>{pendingList}</InboxPending> : pendingList(undefined))}
        <section aria-labelledby="guia" className="panel p-5">
          <h2 id="guia" className="text-lg font-semibold">
            Guia rápido
          </h2>
          <ol className="mt-3 flex flex-col gap-3">
            {guide.map(([title, text], index) => (
              <li key={title} className="flex gap-3">
                <span aria-hidden className="brand-gradient flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-bg">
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
