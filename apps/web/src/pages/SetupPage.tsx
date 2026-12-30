import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Cpu,
  Film,
  FolderCog,
  HardDrive,
  Languages,
  Library,
  ListChecks,
  Palette,
  RotateCcw,
  Server,
  Tags,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { VersionLabel } from '@/components/brand/VersionLabel';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';
import { sessionKey, setupHoldKey, setupStatusKey, useSetupStatus } from '@/features/auth/session';
import { clearDraft, loadDraft, saveDraft } from '@/features/setup/draft';
import {
  buildPayload,
  firstInvalidStep,
  FLOWS,
  progressOf,
  recommendedData,
  restoreStep,
  STEPS,
  validateStep,
  type SetupData,
  type SetupMode,
  type StepId,
} from '@/features/setup/model';
import { AppearanceStep } from '@/features/setup/steps/appearance';
import { takeDeviceReduceMotion } from '@/features/ui/motion';
import { AdminStep, LanguageStep, ServerStep } from '@/features/setup/steps/identity';
import { LibrariesStep, OrganizationStep } from '@/features/setup/steps/libraries';
import { ReviewStep } from '@/features/setup/steps/review';
import { DirectoriesStep } from '@/features/setup/steps/storage';
import { HardwareStep, MetadataStep, TranscodeStep } from '@/features/setup/steps/system';
import type { StepProps } from '@/features/setup/steps/types';
import { SkippedSetup } from '@/features/setup/SkippedSetup';
import { SkipSetup, type SkipResult } from '@/features/setup/SkipSetup';
import { Welcome } from '@/features/setup/Welcome';
import { ApiError, apiFetch } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import type { SessionUser, SetupStatus } from '@/lib/types';
import { cn, getErrorMessage } from '@/lib/utils';

const ICONS: Record<StepId, LucideIcon> = {
  account: UserRound,
  language: Languages,
  server: Server,
  admin: UserRound,
  directories: HardDrive,
  libraries: Library,
  organization: FolderCog,
  metadata: Tags,
  hardware: Cpu,
  transcode: Film,
  appearance: Palette,
  review: ListChecks,
};

export default function SetupPage() {
  const { data: status } = useSetupStatus();
  // O RootGate garante o status carregado.
  return status ? <Wizard status={status} /> : null;
}

/** Etapa a que um erro da API se refere, quando dá para saber pelo código. */
function stepForError(error: unknown, flow: readonly StepId[]): StepId | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const wanted: StepId[] = /PASSWORD|EMAIL/.test(error.code)
    ? ['account', 'admin']
    : /FOLDER|LIBRARY/.test(error.code)
      ? ['libraries']
      : /STORAGE|PATH|DIRECTORY/.test(error.code)
        ? ['directories']
        : [];
  return wanted.find((step) => flow.includes(step));
}

function Wizard({ status }: { status: SetupStatus }) {
  useDocumentTitle('Configuração inicial');
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(() => loadDraft(status));
  const [data, setData] = useState(() => recommendedData(status));
  const [mode, setMode] = useState<SetupMode | null>(null);
  const [index, setIndex] = useState(0);
  const [completed, setCompleted] = useState<StepId[]>([]);
  const [touched, setTouched] = useState<string[]>([]);
  const [attempted, setAttempted] = useState(false);
  const [returnToReview, setReturnToReview] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const flow = FLOWS[mode ?? 'quick'];
  const stepId = flow[index]!;
  const isLast = stepId === 'review';
  const step = STEPS[stepId];

  const finish = useMutation({
    mutationFn: () =>
      apiFetch<{ user: SessionUser }>('/api/setup', {
        method: 'POST',
        body: buildPayload(data, status.hardware?.ffmpeg ?? false, flow),
      }),
    onSuccess: clearDraft,
  });
  const alreadyConfigured = finish.error instanceof ApiError && finish.error.status === 409;

  // Modo de teste: o servidor cria a conta, já abre a sessão e devolve a senha uma única vez.
  const skip = useMutation({
    mutationFn: () => apiFetch<SkipResult>('/api/setup/skip', { method: 'POST' }),
    onMutate: () => void queryClient.setQueryData(setupHoldKey, true),
    onError: (error) => {
      queryClient.setQueryData(setupHoldKey, false);
      // Outra pessoa (ou aba) concluiu antes: relê o status e o gate encaminha.
      if (error instanceof ApiError && error.code === 'SETUP_ALREADY_COMPLETED') {
        void queryClient.invalidateQueries({ queryKey: setupStatusKey });
      }
    },
  });
  // Sair do assistente por outro caminho não pode deixar o gate segurado.
  useEffect(() => () => void queryClient.setQueryData(setupHoldKey, false), [queryClient]);

  useEffect(() => {
    if (mode && !finish.isSuccess) saveDraft({ mode, step: stepId, completed, data });
  }, [mode, stepId, completed, data, finish.isSuccess]);

  useEffect(() => {
    if (!mode) return;
    window.scrollTo?.({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [mode, index]);

  // Após tentativa inválida, leva o foco ao primeiro campo com erro.
  useEffect(() => {
    if (attempt) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  const canvas = { 'data-ui': 'minimal', className: 'ui-canvas min-h-dvh' };

  if (skip.isSuccess) {
    const { user, credentials } = skip.data;
    const enter = () => {
      clearDraft();
      queryClient.setQueryData(sessionKey, user);
      queryClient.setQueryData<SetupStatus>(setupStatusKey, (current) =>
        current ? { ...current, needsSetup: false, serverName: 'Nexora', defaultUiVariant: 'MINIMAL', skipAvailable: false } : current,
      );
      queryClient.setQueryData(setupHoldKey, false);
      // Confere com o servidor os padrões que ele de fato aplicou.
      void queryClient.invalidateQueries({ queryKey: setupStatusKey });
    };
    return (
      <div {...canvas}>
        <SkippedSetup credentials={credentials} onEnter={enter} />
      </div>
    );
  }

  if (finish.isSuccess) {
    const { user } = finish.data;
    const enter = () => {
      // Atualizar os dois faz o SetupGate levar ao início.
      queryClient.setQueryData(sessionKey, user);
      // A escolha do assistente passa para o perfil recém-criado; se falhar, há o ajuste em Configurações.
      if (takeDeviceReduceMotion()) {
        void apiFetch<{ user: SessionUser }>('/api/auth/preferences', { method: 'PATCH', body: { reduceMotion: true } })
          .then((result) => queryClient.setQueryData(sessionKey, result.user))
          .catch(() => undefined);
      }
      queryClient.setQueryData<SetupStatus>(setupStatusKey, (current) =>
        current
          ? { ...current, needsSetup: false, serverName: data.serverName.trim(), language: data.language, defaultUiVariant: data.uiVariant }
          : current,
      );
    };
    return (
      <div {...canvas}>
        <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 p-4 text-center">
          <motion.div initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring' }}>
            <CircleCheck aria-hidden className="size-16 text-success" />
          </motion.div>
          <h1 tabIndex={-1} ref={(element) => element?.focus()} className="text-3xl font-extrabold outline-none">
            Tudo pronto
          </h1>
          <p role="status" className="text-muted">
            O servidor “{data.serverName.trim()}” foi configurado e sua conta de administrador já está conectada.
          </p>
          <div role="progressbar" aria-label="Progresso da configuração" aria-valuemin={0} aria-valuemax={100} aria-valuenow={100} className="h-1.5 w-full rounded-full bg-surface-2">
            <div className="brand-gradient h-full w-full rounded-full" />
          </div>
          <Button variant="primary" size="lg" onClick={enter}>
            Entrar no Nexora
          </Button>
          <VersionLabel className="justify-center" />
        </main>
      </div>
    );
  }

  if (!mode) {
    return (
      <div {...canvas}>
        <Welcome
          busy={skip.isPending}
          testMode={
            status.skipAvailable && status.needsSetup ? (
              <SkipSetup pending={skip.isPending} error={skip.error} onSkip={() => skip.mutate()} />
            ) : undefined
          }
          onStart={(next) => {
            setDraft(null);
            setMode(next);
            setIndex(0);
          }}
          onResume={
            draft
              ? () => {
                  const resumeFlow = FLOWS[draft.mode];
                  const saved = resumeFlow.indexOf(draft.step);
                  // A senha nunca é salva: quem já tinha passado da conta volta a ela.
                  setIndex(firstInvalidStep(draft.data, resumeFlow, saved) ?? saved);
                  setData(draft.data);
                  setCompleted(draft.completed);
                  setMode(draft.mode);
                  setResumed(true);
                  setDraft(null);
                }
              : undefined
          }
          onDiscard={() => {
            clearDraft();
            setDraft(null);
          }}
        />
      </div>
    );
  }

  const allErrors = validateStep(stepId, data);
  const errors = attempted ? allErrors : Object.fromEntries(Object.entries(allErrors).filter(([key]) => touched.includes(key)));
  const { done, percent } = progressOf(flow, completed, data);
  const reached = Math.max(index, ...done.map((id) => flow.indexOf(id) + 1));
  // No modo rápido, escolhas feitas no avançado continuam valendo e precisam ser válidas.
  const hiddenInvalid = mode === 'quick' && isLast && Object.keys(validateStep('libraries', data)).length > 0;
  const errorStep = finish.isError ? stepForError(finish.error, flow) : undefined;
  const Icon = ICONS[stepId];

  const goTo = (target: number) => {
    const invalid = firstInvalidStep(data, flow, target);
    setAttempted(invalid !== null);
    setIndex(invalid ?? target);
    finish.reset();
  };

  const advance = (source: SetupData) => {
    setCompleted((current) => (current.includes(stepId) ? current : [...current, stepId]));
    const target = returnToReview ? flow.length - 1 : index + 1;
    const invalid = firstInvalidStep(source, flow, target);
    setAttempted(invalid !== null);
    setIndex(invalid ?? target);
    if (invalid === null && returnToReview) setReturnToReview(false);
    finish.reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (finish.isPending) return;
    if (Object.keys(allErrors).length > 0) {
      setAttempted(true);
      setAttempt((value) => value + 1);
      return;
    }
    if (!isLast) return advance(data);
    const invalid = firstInvalidStep(data, flow, flow.length);
    if (invalid !== null) return goTo(invalid);
    if (!hiddenInvalid) finish.mutate();
  };

  const edit = (target: StepId) => {
    setReturnToReview(true);
    goTo(flow.indexOf(target));
  };

  const switchToAdvanced = (target: StepId) => {
    setMode('advanced');
    setIndex(FLOWS.advanced.indexOf(target));
    // O que o modo rápido já cobriu continua concluído.
    setCompleted((current) => (current.includes('account') ? [...current, 'language', 'server', 'admin'] : current));
    setReturnToReview(false);
    setAttempted(false);
    finish.reset();
  };

  const props: StepProps = {
    data,
    status,
    errors,
    touch: (key) => setTouched((current) => (current.includes(key) ? current : [...current, key])),
    update: (patch) => {
      setData((current) => ({ ...current, ...patch }));
      finish.reset();
    },
  };

  const content = {
    account: (
      <>
        <ServerStep {...props} />
        <AdminStep {...props} />
      </>
    ),
    language: <LanguageStep {...props} />,
    server: <ServerStep {...props} />,
    admin: <AdminStep {...props} />,
    directories: <DirectoriesStep {...props} />,
    libraries: <LibrariesStep {...props} />,
    organization: <OrganizationStep {...props} />,
    metadata: <MetadataStep {...props} />,
    hardware: <HardwareStep {...props} />,
    transcode: <TranscodeStep {...props} />,
    appearance: <AppearanceStep {...props} />,
    review: (
      <>
        <ReviewStep {...props} steps={flow} onEdit={edit} />
        {mode === 'quick' && (
          <Notice>
            Idioma, bibliotecas, organização e transcodificação usam os valores recomendados. Identificação automática:
            sem compartilhamento.
            <Button size="sm" className="mt-2 block" onClick={() => switchToAdvanced('libraries')}>
              Ajustar no modo avançado
            </Button>
          </Notice>
        )}
      </>
    ),
  }[stepId];

  const restorable = JSON.stringify(restoreStep(stepId, data, status)) !== JSON.stringify(data);
  const canRestore = !['admin', 'metadata', 'review'].includes(stepId);

  return (
    <div {...canvas}>
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 py-6 sm:px-6 lg:py-10">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <NexoraLogo />
          <div className="flex flex-wrap items-center gap-x-3">
            <span className="text-sm text-muted">{mode === 'quick' ? 'Configuração rápida' : 'Configuração avançada'}</span>
            <VersionLabel />
          </div>
        </header>

        <div className="mb-6">
          <p className="mb-2 flex justify-between gap-2 text-sm text-muted">
            <span>
              Etapa {index + 1} de {flow.length}
            </span>
            <span>{percent}% concluído</span>
          </p>
          <div role="progressbar" aria-label="Progresso da configuração" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="brand-gradient h-full rounded-full transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
          <div aria-hidden className="mt-2 flex gap-1 lg:hidden">
            {flow.map((id, position) => (
              <span key={id} className={cn('h-1 flex-1 rounded-full', done.includes(id) ? 'bg-success' : position === index ? 'bg-fg' : 'bg-surface-2')} />
            ))}
          </div>
        </div>

        <div className="flex flex-1 gap-10">
          <nav aria-label="Etapas" className="hidden w-60 shrink-0 lg:block">
            <ol className="flex flex-col gap-0.5">
              {flow.map((id, position) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={position > reached}
                    aria-current={position === index ? 'step' : undefined}
                    onClick={() => goTo(position)}
                    className={cn(
                      'flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1 text-left text-sm disabled:opacity-60',
                      position === index ? 'ui-nav-active bg-surface font-semibold' : 'text-muted enabled:hover:text-fg',
                    )}
                  >
                    <span aria-hidden className={cn('flex size-6 shrink-0 items-center justify-center rounded-sm border text-xs', done.includes(id) ? 'border-success text-success' : 'border-line-strong')}>
                      {done.includes(id) ? <Check className="size-3.5" /> : position + 1}
                    </span>
                    <span className="min-w-0">
                      {STEPS[id].label}
                      <span className="block text-xs font-normal text-muted">{STEPS[id].optional ? 'Opcional' : 'Obrigatória'}</span>
                    </span>
                    {done.includes(id) && <span className="sr-only">(concluída)</span>}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <main className="flex w-full max-w-2xl min-w-0 flex-col">
            <form ref={formRef} onSubmit={submit} noValidate className="flex flex-1 flex-col [&_input]:scroll-mb-24">
              <motion.div key={`${mode}-${stepId}`} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="flex flex-1 flex-col gap-4 pb-6">
                <div className="flex items-center gap-3">
                  <motion.span initial={{ scale: 0.6, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} className="brand-gradient flex size-11 shrink-0 items-center justify-center rounded-md text-white">
                    <Icon aria-hidden className="size-5" />
                  </motion.span>
                  <div className="min-w-0">
                    <p className="text-xs text-muted">{step.optional ? 'Etapa opcional' : 'Etapa obrigatória'}</p>
                    <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold outline-none sm:text-3xl">
                      {step.label}
                    </h1>
                  </div>
                </div>
                {resumed && (stepId === 'account' || stepId === 'admin') && !data.admin.password && (
                  <Notice>Por segurança, a senha não é salva. Informe-a novamente para continuar.</Notice>
                )}
                {content}
                {(canRestore || step.optional) && (
                  <div className="flex flex-wrap gap-2">
                    {canRestore && (
                      <Button variant="ghost" size="sm" disabled={!restorable} onClick={() => setData((current) => restoreStep(stepId, current, status))} icon={<RotateCcw aria-hidden className="size-4" />}>
                        Restaurar recomendado
                      </Button>
                    )}
                    {step.optional && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          // Pular não pode deixar um valor inválido para trás.
                          const next = Object.keys(allErrors).length ? restoreStep(stepId, data, status) : data;
                          setData(next);
                          advance(next);
                        }}
                      >
                        Pular etapa
                      </Button>
                    )}
                  </div>
                )}
                {hiddenInvalid && (
                  <Notice tone="warning">
                    Há bibliotecas do modo avançado que precisam de ajuste.
                    <Button size="sm" className="ml-2" onClick={() => switchToAdvanced('libraries')}>
                      Revisar bibliotecas
                    </Button>
                  </Notice>
                )}
                {finish.isError && (
                  <Notice tone="danger">
                    {alreadyConfigured ? 'Este servidor já foi configurado. ' : getErrorMessage(finish.error)}
                    {alreadyConfigured && (
                      <Button size="sm" className="ml-2" onClick={() => void queryClient.invalidateQueries({ queryKey: setupStatusKey })}>
                        Ir para a entrada
                      </Button>
                    )}
                    {!alreadyConfigured && errorStep && (
                      <Button size="sm" className="ml-2" onClick={() => edit(errorStep)}>
                        Revisar {STEPS[errorStep].label}
                      </Button>
                    )}
                  </Notice>
                )}
              </motion.div>
              <div className="sticky bottom-0 -mx-4 flex justify-between gap-3 border-t border-line bg-bg px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:px-0">
                <Button
                  size="lg"
                  disabled={finish.isPending}
                  onClick={() => {
                    if (index > 0) return goTo(index - 1);
                    setMode(null);
                    setAttempted(false);
                  }}
                  icon={<ArrowLeft aria-hidden className="size-4" />}
                >
                  Voltar
                </Button>
                <Button type="submit" size="lg" variant="primary" loading={finish.isPending} disabled={alreadyConfigured || hiddenInvalid}>
                  {isLast ? 'Concluir' : returnToReview ? 'Voltar ao resumo' : 'Avançar'}
                  {!isLast && <ArrowRight aria-hidden className="size-4" />}
                </Button>
              </div>
            </form>
          </main>
        </div>
      </div>
    </div>
  );
}
