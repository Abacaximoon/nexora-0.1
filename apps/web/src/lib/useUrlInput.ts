import { useEffect, useRef, useState } from 'react';

export const SEARCH_MAX_LENGTH = 200;

/**
 * Campo de texto ligado à URL: digita localmente e publica após uma pausa. Quando a URL muda por
 * fora (Voltar/Avançar), o campo acompanha e a publicação pendente é descartada.
 */
export function useUrlInput(
  value: string,
  onCommit: (value: string) => void,
  { delayMs = 300, isValid }: { delayMs?: number; isValid?: (value: string) => boolean } = {},
) {
  const [draft, setDraft] = useState(value);
  const [previous, setPrevious] = useState(value);
  if (value !== previous) {
    setPrevious(value);
    if (draft.trim() !== value) setDraft(value);
  }

  const timer = useRef<number>(undefined);
  const committed = useRef(value);
  const commit = useRef(onCommit);
  commit.current = onCommit;

  useEffect(() => {
    if (value === committed.current) return;
    committed.current = value;
    window.clearTimeout(timer.current);
  }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const publish = (next: string) => {
    if (next === committed.current || (isValid && !isValid(next))) return;
    committed.current = next;
    commit.current(next);
  };

  const change = (next: string) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    // Limpar é uma decisão explícita: vale na hora.
    if (next === '') publish('');
    else timer.current = window.setTimeout(() => publish(next.trim()), delayMs);
  };

  return [draft, change] as const;
}
