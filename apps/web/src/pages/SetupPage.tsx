import { useMutation, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NexoraLogo } from '@/components/brand/NexoraLogo';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/states';
import { sessionKey, setupStatusKey, useSetupStatus } from '@/features/auth/session';
import { buildPayload, firstInvalidStep, STEPS, validateStep, type Errors, type SetupData } from '@/features/setup/model';
import { AdminStep, LanguageStep, ServerStep } from '@/features/setup/steps/identity';
import { LibrariesStep, OrganizationStep } from '@/features/setup/steps/libraries';
import { ReviewStep } from '@/features/setup/steps/review';
import { DirectoriesStep, StorageSummaryStep } from '@/features/setup/steps/storage';
import { AppearanceStep, HardwareStep, MetadataStep, TranscodeStep } from '@/features/setup/steps/system';
import type { StepProps } from '@/features/setup/steps/types';
import { ApiError, apiFetch } from '@/lib/api';
import { useDocumentTitle } from '@/lib/hooks';
import type { SessionUser, SetupStatus } from '@/lib/types';
import { cn, getErrorMessage } from '@/lib/utils';

const LANGUAGE_KEY = 'nexora.language';

function initialData(status: SetupStatus): SetupData {
  let language: SetupData['language'] = 'pt-BR';
  try {
    if (window.localStorage.getItem(LANGUAGE_KEY) === 'en-US') language = 'en-US';
  } catch {
    // armazenamento bloqueado
  }
  return {
    language,
    serverName: status.serverName || 'Nexora',
    admin: { name: '', email: '', password: '', confirm: '' },
    storage: [],
    libraries: [],
    defaults: { autoOrganize: false, watchEnabled: true },
    transcode: { enabled: status.hardware?.ffmpeg ?? false, hardwareAcceleration: 'auto', maxConcurrent: '2' },
    accentColor: '#397BFF',
  };
}

export default function SetupPage() {
  const { data: status } = useSetupStatus();
  // O RootGate garante o status carregado.
  return status ? <Wizard status={status} /> : null;
}

function Wizard({ status }: { status: SetupStatus }) {
  useDocumentTitle('Configuração inicial');
  const queryClient = useQueryClient();
  const [data, setData] = useState(() => initialData(status));
  const [index, setIndex] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousIndex = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const step = STEPS[index]!;
  const isLast = index === STEPS.length - 1;

  const finish = useMutation({
    mutationFn: () =>
      apiFetch<{ user: SessionUser }>('/api/setup', {
        method: 'POST',
        body: buildPayload(data, status.hardware?.ffmpeg ?? false),
      }),
    onSuccess: ({ user }) => {
      // Atualizar os dois faz o SetupGate levar ao início.
      queryClient.setQueryData(sessionKey, user);
      queryClient.setQueryData<SetupStatus>(setupStatusKey, (current) =>
        current ? { ...current, needsSetup: false, serverName: data.serverName.trim(), language: data.language } : current,
      );
    },
  });
  const alreadyConfigured = finish.error instanceof ApiError && finish.error.status === 409;

  useEffect(() => {
    try {
      window.localStorage.setItem(LANGUAGE_KEY, data.language);
    } catch {
      // armazenamento bloqueado
    }
  }, [data.language]);

  useEffect(() => {
    if (previousIndex.current === index) return;
    previousIndex.current = index;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  }, [index]);

  // Após tentativa inválida, leva o foco ao primeiro campo com erro.
  useEffect(() => {
    if (attempt) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  const goTo = (target: number) => {
    const invalid = firstInvalidStep(data, target);
    const next = invalid ?? target;
    setErrors(invalid === null ? {} : validateStep(STEPS[invalid]!.id, data));
    setIndex(next);
    finish.reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (finish.isPending) return;
    const current = validateStep(step.id, data);
    if (Object.keys(current).length > 0) {
      setErrors(current);
      setAttempt((value) => value + 1);
      return;
    }
    if (!isLast) return goTo(index + 1);
    const invalid = firstInvalidStep(data, STEPS.length);
    if (invalid !== null) return goTo(STEPS.length - 1);
    finish.mutate();
  };

  const props: StepProps = {
    data,
    status,
    errors,
    update: (patch) => {
      setData((current) => ({ ...current, ...patch }));
      setErrors({});
    },
  };

  const content = {
    language: <LanguageStep {...props} />,
    server: <ServerStep {...props} />,
    admin: <AdminStep {...props} />,
    directories: <DirectoriesStep {...props} />,
    storage: <StorageSummaryStep {...props} />,
    libraries: <LibrariesStep {...props} />,
    organization: <OrganizationStep {...props} />,
    metadata: <MetadataStep />,
    hardware: <HardwareStep {...props} />,
    transcode: <TranscodeStep {...props} />,
    appearance: <AppearanceStep {...props} />,
    review: <ReviewStep {...props} onEdit={goTo} />,
  }[step.id];

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4 py-6 sm:px-6 lg:py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <NexoraLogo />
        <span className="text-sm text-muted">Configuração inicial</span>
      </div>

      <div className="mb-5 lg:hidden">
        <p className="mb-2 text-sm text-muted">
          Etapa {index + 1} de {STEPS.length}
        </p>
        <div role="progressbar" aria-label="Progresso da configuração" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={index + 1} className="h-1 rounded-full bg-surface-2">
          <div className="brand-gradient h-full rounded-full" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>

      <div className="flex flex-1 gap-10">
        <nav aria-label="Etapas" className="hidden w-52 shrink-0 lg:block">
          <ol className="flex flex-col gap-0.5">
            {STEPS.map((item, position) => (
              <li key={item.id}>
                <button
                  type="button"
                  // Avançar só pelo botão, que valida a etapa atual.
                  disabled={position > index}
                  aria-current={position === index ? 'step' : undefined}
                  onClick={() => goTo(position)}
                  className={cn(
                    'flex min-h-10 w-full items-center gap-3 rounded-md px-2 text-left text-sm',
                    position === index ? 'bg-surface font-semibold' : 'text-muted enabled:hover:text-fg',
                  )}
                >
                  <span aria-hidden className={cn('flex size-6 items-center justify-center rounded-sm border text-xs', position < index ? 'border-brand bg-brand/20' : 'border-line-strong')}>
                    {position < index ? <Check className="size-3.5" /> : position + 1}
                  </span>
                  {item.label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form ref={formRef} onSubmit={submit} noValidate className="flex w-full max-w-2xl min-w-0 flex-col">
          <motion.div key={step.id} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="flex flex-1 flex-col gap-4 pb-6">
            <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold outline-none sm:text-3xl">
              {step.label}
            </h1>
            {content}
            {finish.isError && (
              <Notice tone="danger">
                {alreadyConfigured ? 'Este servidor já foi configurado. ' : getErrorMessage(finish.error)}
                {alreadyConfigured && (
                  <Button size="sm" className="ml-2" onClick={() => void queryClient.invalidateQueries({ queryKey: setupStatusKey })}>
                    Ir para a entrada
                  </Button>
                )}
              </Notice>
            )}
          </motion.div>
          <div className="sticky bottom-0 -mx-4 flex justify-between gap-3 border-t border-line bg-bg px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:px-0">
            <Button size="lg" disabled={index === 0 || finish.isPending} onClick={() => goTo(index - 1)} icon={<ArrowLeft aria-hidden className="size-4" />}>
              Voltar
            </Button>
            <Button type="submit" size="lg" variant="primary" loading={finish.isPending} disabled={alreadyConfigured}>
              {isLast ? 'Concluir' : 'Avançar'}
              {!isLast && <ArrowRight aria-hidden className="size-4" />}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
