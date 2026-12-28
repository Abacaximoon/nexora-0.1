import type { SetupStatus } from '@/lib/types';
import type { Errors, SetupData } from '../model';

export interface StepProps {
  data: SetupData;
  update: (patch: Partial<SetupData>) => void;
  /** Só os erros que já devem aparecer (campo visitado ou tentativa de avançar). */
  errors: Errors;
  /** Marca um campo como visitado, ligando a validação em tempo real dele. */
  touch: (key: string) => void;
  status: SetupStatus;
}
