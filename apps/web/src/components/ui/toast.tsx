import * as RadixToast from '@radix-ui/react-toast';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

type ToastTone = 'success' | 'error';
interface ToastData {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastApi {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const nextId = useRef(0);

  const push = useCallback((tone: ToastTone, title: string, description?: string) => {
    const id = ++nextId.current;
    setToasts((current) => [...current.slice(-1), { id, tone, title, description }]);
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (title, description) => push('success', title, description),
      error: (title, description) => push('error', title, description),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      <RadixToast.Provider label="Notificação" duration={6000}>
        {children}
        {toasts.map((toast) => (
          <RadixToast.Root
            key={toast.id}
            type={toast.tone === 'error' ? 'foreground' : 'background'}
            duration={toast.tone === 'error' ? 8000 : 3500}
            onOpenChange={(open) => {
              if (!open) setToasts((current) => current.filter((item) => item.id !== toast.id));
            }}
            className="ui-toast flex items-start gap-3 rounded-md border border-line-strong bg-surface-2 py-1 pr-1 pl-4 shadow-overlay"
          >
            {toast.tone === 'success' ? (
              <CircleCheck aria-hidden className="mt-2.5 size-5 shrink-0 text-success" />
            ) : (
              <CircleAlert aria-hidden className="mt-2.5 size-5 shrink-0 text-danger" />
            )}
            <div className="min-w-0 flex-1 py-2.5">
              <RadixToast.Title className="text-sm font-semibold">{toast.title}</RadixToast.Title>
              {toast.description && (
                <RadixToast.Description className="text-sm break-words text-muted">
                  {toast.description}
                </RadixToast.Description>
              )}
            </div>
            <RadixToast.Close aria-label="Fechar notificação" className="flex size-10 items-center justify-center rounded-md text-muted hover:text-fg">
              <X aria-hidden className="size-4" />
            </RadixToast.Close>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="fixed inset-x-0 bottom-20 z-70 mx-auto flex w-full flex-col gap-2 p-3 outline-none sm:max-w-sm md:bottom-2" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast requer ToastProvider');
  return context;
}
