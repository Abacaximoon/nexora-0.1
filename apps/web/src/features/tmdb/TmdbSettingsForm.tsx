import { ExternalLink, RefreshCw } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { Card, Progress } from '@/components/ui/display';
import { Checkbox, Field, Input, Switch } from '@/components/ui/form';
import { SectionTitle } from '@/components/ui/headers';
import { Notice } from '@/components/ui/states';
import type { TmdbSettings } from '@/lib/types';

export type TmdbPending = 'credential' | 'remove' | 'test' | 'consent' | 'auto' | 'refresh' | null;

export interface TmdbSettingsFormProps {
  settings: TmdbSettings;
  pending: TmdbPending;
  message?: { tone: 'info' | 'warning' | 'danger'; text: string } | null;
  /** Resolve `true` quando o servidor aceitou; só então o campo é limpo. */
  onSaveCredential: (credential: string) => Promise<boolean>;
  onRemove: () => void;
  onTest: () => void;
  onConsent: (consent: boolean) => void;
  onAutoEnrich: (autoEnrich: boolean) => void;
  onReprocess: (refresh: boolean) => void;
}

/** Texto do contrato: o que sai do servidor. */
const DISCLOSURE =
  'Para buscar informações, o Nexora envia ao TMDB somente o título, o ano e identificadores das obras. Caminhos, nomes de usuários e os vídeos não são enviados. O título pode ter sido obtido do nome do arquivo.';

const CREDENTIAL_NAMES = { token: 'token de leitura', key: 'chave da API' };

function counts({ counts: c }: TmdbSettings) {
  return [
    `${c.total} no acervo`,
    `${c.matched} vinculadas`,
    `${c.ambiguous} com mais de um resultado`,
    `${c.notFound} não encontradas`,
    `${c.unlinked} desvinculadas`,
    `${c.pending} na fila`,
  ];
}

export function TmdbSettingsForm(props: TmdbSettingsFormProps) {
  const { settings, pending, message, onSaveCredential, onRemove, onTest, onConsent, onAutoEnrich, onReprocess } = props;
  // A credencial digitada vive só aqui: nunca vai para armazenamento, URL ou cache de consultas.
  const [credential, setCredential] = useState('');
  const [confirming, setConfirming] = useState<'remove' | 'refresh' | null>(null);
  const [refreshMatched, setRefreshMatched] = useState(false);
  const readyHint = useId();
  const busy = pending !== null;
  const fromEnv = settings.source === 'env';
  const job = settings.activeJob;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = credential.trim();
    if (value && !busy && (await onSaveCredential(value))) setCredential('');
  }

  return (
    <div className="flex flex-col gap-8">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {settings.lastError && <Notice tone="warning">Último erro: {settings.lastError}</Notice>}

      <section>
        <SectionTitle>Credencial</SectionTitle>
        <Card>
          <form onSubmit={(event) => void submit(event)} className="flex flex-col items-start gap-4">
            {fromEnv ? (
              <p className="text-sm">A credencial foi definida no servidor (variável de ambiente) e só pode ser alterada lá.</p>
            ) : (
              <>
                {settings.credentialUnreadable && (
                  <Notice tone="warning">A credencial guardada não pôde ser lida. Salve a credencial novamente.</Notice>
                )}
                <Field
                  className="w-full"
                  label="Token de leitura ou chave da API"
                  hint={
                    settings.configured
                      ? `Há um${settings.credentialType === 'key' ? 'a' : ''} ${CREDENTIAL_NAMES[settings.credentialType ?? 'token']} salv${settings.credentialType === 'key' ? 'a' : 'o'} no servidor. O valor não é exibido; digite outro apenas para substituir.`
                      : 'Use o "API Read Access Token" ou a chave da sua conta. O valor não volta para o navegador.'
                  }
                >
                  {(control) => (
                    <Input
                      {...control}
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={settings.configured ? '••••••••' : undefined}
                      value={credential}
                      onChange={(event) => setCredential(event.target.value)}
                    />
                  )}
                </Field>
                <a
                  href="https://www.themoviedb.org/settings/api"
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center gap-1.5 text-sm underline underline-offset-4"
                >
                  Obter credencial no TMDB
                  <ExternalLink aria-hidden className="size-4" />
                  <span className="sr-only">(abre em nova aba)</span>
                </a>
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {!fromEnv && (
                <Button type="submit" variant="primary" loading={pending === 'credential'} disabled={busy || !credential.trim()}>
                  Salvar credencial
                </Button>
              )}
              <Button
                aria-describedby={settings.ready ? undefined : readyHint}
                loading={pending === 'test'}
                disabled={busy || !settings.ready}
                onClick={onTest}
              >
                Testar conexão
              </Button>
              {!fromEnv && settings.configured && (
                <Button variant="danger" loading={pending === 'remove'} disabled={busy} onClick={() => setConfirming('remove')}>
                  Remover credencial
                </Button>
              )}
            </div>
            {!settings.ready && (
              <p id={readyHint} className="text-xs text-muted">
                Salve uma credencial e autorize o envio para testar e buscar.
              </p>
            )}
          </form>
        </Card>
      </section>

      <section>
        <SectionTitle>Privacidade e busca automática</SectionTitle>
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-muted">{DISCLOSURE}</p>
          <Checkbox label="Autorizo o envio de dados ao TMDB" checked={settings.consent} disabled={busy} onChange={onConsent} />
          <Switch
            label="Buscar automaticamente"
            description={
              settings.consent ? 'Obras novas recebem capas e informações sem você pedir.' : 'Disponível depois da autorização.'
            }
            checked={settings.autoEnrich}
            disabled={busy || !settings.consent}
            onChange={onAutoEnrich}
          />
        </Card>
      </section>

      <section>
        <SectionTitle>Acervo existente</SectionTitle>
        <Card className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted">
            Procura capas e informações para o que já está nas bibliotecas, inclusive Não classificados. Para corrigir uma obra,
            abra a tela dela ou vá a <Link to="/explore" className="underline">Explorar</Link>.
          </p>
          <div role="group" aria-label="Situação do acervo">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {counts(settings).map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          </div>
          {job && (
            <div role="status" className="w-full">
              <p className="mb-1.5 text-sm">{job.status === 'QUEUED' ? 'Busca na fila' : `Buscando dados: ${job.progress}%`}</p>
              <Progress value={job.progress} label="Busca no TMDB" />
            </div>
          )}
          <Button
            loading={pending === 'refresh'}
            disabled={busy || !settings.ready || job !== null}
            icon={<RefreshCw aria-hidden className="size-4" />}
            onClick={() => {
              setRefreshMatched(false);
              setConfirming('refresh');
            }}
          >
            Buscar dados do acervo
          </Button>
        </Card>
      </section>

      <ConfirmDialog
        open={confirming === 'remove'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Remover a credencial?"
        description="A busca no TMDB para de funcionar. Os vídeos continuam no acervo."
        confirmLabel="Remover"
        onConfirm={() => {
          setConfirming(null);
          onRemove();
        }}
      />
      <Dialog
        open={confirming === 'refresh'}
        onOpenChange={(open) => !open && setConfirming(null)}
        title="Buscar dados do acervo?"
        description="Títulos, anos e identificadores das obras de todas as bibliotecas, inclusive Não classificados, serão enviados ao TMDB."
        footer={
          <>
            <Button onClick={() => setConfirming(null)}>Cancelar</Button>
            <Button
              variant="primary"
              onClick={() => {
                setConfirming(null);
                onReprocess(refreshMatched);
              }}
            >
              Enviar e buscar
            </Button>
          </>
        }
      >
        <Checkbox label="Atualizar também as já vinculadas" checked={refreshMatched} onChange={setRefreshMatched} />
      </Dialog>
    </div>
  );
}
