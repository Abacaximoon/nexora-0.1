import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSession, useSetupStatus } from '@/features/auth/session';
import { usePreferences } from '@/features/auth/usePreferences';
import { createQueryClient } from './queryClient';

function Preferences({ children }: { children: ReactNode }) {
  const { data: user } = useSession();
  const reduceMotion = usePreferences(user, useSetupStatus().data?.defaultUiVariant);
  return <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>{children}</MotionConfig>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <Preferences>
        <TooltipProvider delayDuration={300}>
          <ToastProvider>{children}</ToastProvider>
        </TooltipProvider>
      </Preferences>
    </QueryClientProvider>
  );
}
