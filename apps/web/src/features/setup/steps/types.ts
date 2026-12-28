import type { SetupStatus } from '@/lib/types';
import type { Errors, SetupData } from '../model';

export interface StepProps {
  data: SetupData;
  update: (patch: Partial<SetupData>) => void;
  errors: Errors;
  status: SetupStatus;
}
