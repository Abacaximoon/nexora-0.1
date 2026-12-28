import { Switch } from '@/components/ui/form';
import { setDeviceReduceMotion, useDeviceReduceMotion } from './motion';

/** Só no assistente de instalação (ainda não há conta); ao entrar, a escolha vai para o perfil. */
export function ReduceMotionSwitch() {
  const device = useDeviceReduceMotion();
  return (
    <Switch
      label="Reduzir animações"
      description="Fica salvo na sua conta. A preferência de movimento reduzido do sistema também é respeitada."
      checked={device}
      onChange={setDeviceReduceMotion}
    />
  );
}
