import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Unlink } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { SectionTitle } from '@/components/ui/headers';
import { Notice } from '@/components/ui/states';
import { invalidateCatalog, mediaKey } from '@/features/media/queries';
import { apiFetch } from '@/lib/api';
import type { MediaDetail, TmdbMatchStatus } from '@/lib/types';
import { getErrorMessage } from '@/lib/utils';

const STATUS: Record<TmdbMatchStatus, (name: string) => string> = {
  NONE: (name) => `Ainda sem dados do ${name}.`,
  PENDING: (name) => `Buscando dados no ${name}…`,
  MATCHED: (name) => `Vinculada ao ${name}.`,
  AMBIGUOUS: () => 'Há mais de um resultado possível. Procure e escolha o certo.',
  NOT_FOUND: () => 'Nada foi encontrado automaticamente. Procure por outro título.',
  UNLINKED: () => 'Desvinculada: não entra na busca automática.',
};

export interface ProviderItemPanelProps {
  mediaId: string;
  name: 'TMDB' | 'TVmaze';
  /** Campo do detalhe que guarda o estado deste fornecedor. */
  field: 'tmdb' | 'tvmaze';
  status: TmdbMatchStatus;
  externalId: number | null;
  failure: string | null;
  /** Por que procurar e atualizar estão indisponíveis; desvincular continua permitido. */
  blocked: string | null;
  searching: boolean;
  onSearchingChange: (searching: boolean) => void;
  dialog: (markPending: () => void) => ReactNode;
}

export function ProviderItemPanel(props: ProviderItemPanelProps) {
  const { mediaId, name, field, status, externalId, failure, blocked, searching, onSearchingChange, dialog } = props;
  const client = useQueryClient();
  const [unlinking, setUnlinking] = useState(false);
  const [pending, setPending] = useState<'refresh' | 'unlink' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const blockedId = useId();
  const previous = useRef(status);

  // Quando o servidor termina, os cartões também precisam das capas e dos títulos novos.
  useEffect(() => {
    if (previous.current === 'PENDING' && status !== 'PENDING') void invalidateCatalog(client);
    previous.current = status;
  }, [client, status]);

  const base = `/api/media/${encodeURIComponent(mediaId)}/${field}`;
  const busy = pending !== null || status === 'PENDING';
  const describedBy = blocked ? blockedId : undefined;

  // O servidor respondeu 202: mostra a espera já e deixa a consulta periódica confirmar o fim.
  const markPending = () =>
    client.setQueryData<MediaDetail>(mediaKey(mediaId), (current) => {
      const state = current?.[field];
      return current && state ? { ...current, [field]: { ...state, status: 'PENDING', error: null } } : current;
    });

  async function run(action: 'refresh' | 'unlink', task: () => Promise<void>) {
    setPending(action);
    setError(null);
    try {
      await task();
    } catch (cause) {
      setError(getErrorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-label={`Dados do ${name}`} className="mt-10 max-w-3xl">
      <SectionTitle>{`Dados do ${name}`}</SectionTitle>
      <p role="status" className="mb-3 text-sm text-muted">
        {STATUS[status](name)}
      </p>
      {(error || failure) && (
        <div className="mb-3">
          <Notice tone="danger">{error || failure}</Notice>
        </div>
      )}
      {blocked && (
        <p id={blockedId} className="mb-3 text-sm text-muted">
          {blocked}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || Boolean(blocked)}
          aria-describedby={describedBy}
          onClick={() => onSearchingChange(true)}
          icon={<Search aria-hidden className="size-4" />}
        >
          Procurar no {name}
        </Button>
        {externalId !== null && (
          <>
            <Button
              loading={pending === 'refresh'}
              disabled={busy || Boolean(blocked)}
              aria-describedby={describedBy}
              icon={<RefreshCw aria-hidden className="size-4" />}
              onClick={() =>
                void run('refresh', async () => {
                  await apiFetch(`${base}/refresh`, { method: 'POST' });
                  markPending();
                })
              }
            >
              Atualizar dados
            </Button>
            <Button
              variant="ghost"
              loading={pending === 'unlink'}
              disabled={busy}
              icon={<Unlink aria-hidden className="size-4" />}
              onClick={() => setUnlinking(true)}
            >
              Desvincular
            </Button>
          </>
        )}
      </div>

      {searching && dialog(markPending)}
      <ConfirmDialog
        open={unlinking}
        onOpenChange={setUnlinking}
        title={`Desvincular do ${name}?`}
        description={`Os dados vindos do ${name} são removidos e os anteriores voltam. Suas edições manuais ficam como estão.`}
        confirmLabel="Desvincular"
        onConfirm={() => {
          setUnlinking(false);
          void run('unlink', async () => {
            await apiFetch(base, { method: 'DELETE' });
            await invalidateCatalog(client);
          });
        }}
      />
    </section>
  );
}
