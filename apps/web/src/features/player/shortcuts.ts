export type PlayerAction =
  | { type: 'toggle' }
  | { type: 'seekBy'; seconds: number }
  | { type: 'seekTo'; ratio: number }
  | { type: 'volumeBy'; delta: number }
  | { type: 'mute' }
  | { type: 'fullscreen' }
  | { type: 'pip' }
  | { type: 'captions' }
  | { type: 'help' };

/** O que está focado decide quais teclas continuam com o próprio controle. */
export type FocusKind = 'text' | 'range' | 'button' | 'other';

export function focusKind(element: EventTarget | null): FocusKind {
  if (!(element instanceof HTMLElement)) return 'other';
  if (element instanceof HTMLInputElement) {
    if (element.type === 'range' || element.type === 'radio' || element.type === 'checkbox') return 'range';
    return 'text';
  }
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || element.isContentEditable) return 'text';
  return element.closest('button, a') ? 'button' : 'other';
}

export function resolveShortcut(key: string, focus: FocusKind): PlayerAction | null {
  if (focus === 'text') return null;
  if (focus === 'range' && (key.startsWith('Arrow') || key === ' ')) return null;
  if (focus === 'button' && key === ' ') return null;
  if (/^[0-9]$/.test(key)) return { type: 'seekTo', ratio: Number(key) / 10 };
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case ' ':
    case 'k':
      return { type: 'toggle' };
    case 'ArrowLeft':
      return { type: 'seekBy', seconds: -5 };
    case 'ArrowRight':
      return { type: 'seekBy', seconds: 5 };
    case 'j':
      return { type: 'seekBy', seconds: -10 };
    case 'l':
      return { type: 'seekBy', seconds: 10 };
    case 'ArrowUp':
      return { type: 'volumeBy', delta: 0.05 };
    case 'ArrowDown':
      return { type: 'volumeBy', delta: -0.05 };
    case 'm':
      return { type: 'mute' };
    case 'f':
      return { type: 'fullscreen' };
    case 'p':
      return { type: 'pip' };
    case 'c':
      return { type: 'captions' };
    case '?':
      return { type: 'help' };
    default:
      return null;
  }
}

export interface ShortcutSupport {
  fullscreen: boolean;
  pip: boolean;
  captions: boolean;
}

/** A ajuda só lista o que funciona neste navegador e neste arquivo. */
export const availableShortcuts = (support: ShortcutSupport) =>
  SHORTCUT_HELP.filter(
    ([keys]) => (keys !== 'F' || support.fullscreen) && (keys !== 'P' || support.pip) && (keys !== 'C' || support.captions),
  );

export const SHORTCUT_HELP: [string, string][] = [
  ['Espaço ou K', 'Reproduzir ou pausar'],
  ['← / →', 'Voltar ou avançar 5 segundos'],
  ['J / L', 'Voltar ou avançar 10 segundos'],
  ['↑ / ↓', 'Aumentar ou diminuir volume'],
  ['0 – 9', 'Ir para 0% – 90%'],
  ['M', 'Mudo'],
  ['F', 'Tela cheia'],
  ['P', 'Picture-in-Picture'],
  ['C', 'Alternar legenda'],
  ['?', 'Esta ajuda'],
  ['Esc', 'Fechar menus e avisos'],
];
