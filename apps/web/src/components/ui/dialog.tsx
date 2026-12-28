import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useReturnFocus } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Button, IconButton } from './button';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function Dialog({ open, onOpenChange, title, description, children, footer, wide }: DialogProps) {
  const returnFocus = useReturnFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        {/* Acima da central de Transferências (z-50) e abaixo de listas, dicas e avisos (z-60+). */}
        <RadixDialog.Overlay className="fixed inset-0 z-[55] bg-black/70" />
        <div className="pointer-events-none fixed inset-0 z-[55] flex items-end justify-center sm:items-center sm:p-6">
          <RadixDialog.Content
            {...returnFocus}
            {...(description ? {} : { 'aria-describedby': undefined })}
            className="pointer-events-auto flex max-h-[92dvh] w-full flex-col items-center outline-none"
          >
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cn(
                'ui-dialog flex min-h-0 w-full flex-col rounded-t-xl border border-line-strong bg-bg-soft shadow-overlay sm:rounded-xl',
                wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
              )}
            >
              <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3">
                <div className="min-w-0 py-1.5">
                  <RadixDialog.Title className="font-display text-lg font-semibold">{title}</RadixDialog.Title>
                  {description && (
                    <RadixDialog.Description className="mt-1 text-sm text-muted">
                      {description}
                    </RadixDialog.Description>
                  )}
                </div>
                <RadixDialog.Close asChild>
                  <IconButton label="Fechar" tooltip={false}>
                    <X aria-hidden className="size-5" />
                  </IconButton>
                </RadixDialog.Close>
              </div>
              {children && <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>}
              {footer && (
                <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>
              )}
            </motion.div>
          </RadixDialog.Content>
        </div>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  loading,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  loading?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      // Enquanto a ação roda não há como fechar (Esc, fundo, X ou Cancelar).
      onOpenChange={(next) => !loading && onOpenChange(next)}
      title={title}
      description={description}
      footer={
        <>
          <Button disabled={loading} onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="danger" loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
