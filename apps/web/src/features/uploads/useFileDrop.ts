/** Arraste de arquivos do sistema sobre a janela, com destinos marcados por `data-upload-library-id`. */
import { useEffect, useRef, useState } from 'react';

const TARGET = '[data-upload-library-id]';
const MARK = 'data-upload-drag';

export interface DropTarget {
  explicitId: string | null;
  explicitName: string | null;
}

export interface DropHint {
  /** Nome do destino; `null` quando vai para a Caixa de entrada ou o nome é desconhecido. */
  libraryName: string | null;
  inbox: boolean;
  denied: boolean;
  /** Itens arrastados (uma pasta conta como um); 0 quando o navegador não informa. */
  count: number;
}

function targetOf(node: EventTarget | null) {
  const start = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  const element = start?.closest(TARGET) ?? null;
  return {
    element,
    target: {
      explicitId: element?.getAttribute('data-upload-library-id') || null,
      explicitName: element?.getAttribute('data-upload-library-name') || null,
    },
  };
}

function mark(hovered: Element | null) {
  for (const element of document.querySelectorAll(TARGET)) {
    element.setAttribute(MARK, element === hovered ? 'over' : 'target');
  }
}

function unmark() {
  for (const element of document.querySelectorAll(`[${MARK}]`)) element.removeAttribute(MARK);
}

export function useFileDrop(options: {
  enabled: boolean;
  describe: (target: DropTarget) => Omit<DropHint, 'count'>;
  onDrop: (data: DataTransfer, target: DropTarget) => void;
}): DropHint | null {
  const [hint, setHint] = useState<DropHint | null>(null);
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    let internal = false;
    let cancelled = false;
    let depth = 0;
    let watchdog: number | undefined;

    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const isFileDrag = (event: DragEvent) => !internal && hasFiles(event);
    const clear = () => {
      unmark();
      setHint(null);
    };
    const reset = () => {
      depth = 0;
      window.clearTimeout(watchdog);
      clear();
    };
    // Caso o navegador não entregue o último `dragleave`.
    const arm = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(reset, 1500);
    };
    const show = (event: DragEvent) => {
      if (!latest.current.enabled || cancelled) return;
      const { element, target } = targetOf(event.target);
      mark(element);
      const items = Array.from(event.dataTransfer?.items ?? []);
      const next = { ...latest.current.describe(target), count: items.filter((item) => item.kind === 'file').length };
      setHint((current) =>
        current &&
        current.libraryName === next.libraryName &&
        current.inbox === next.inbox &&
        current.denied === next.denied &&
        current.count === next.count
          ? current
          : next,
      );
    };

    // Arraste iniciado dentro da página (cartões, imagens, links) não é envio.
    const dragStart = () => (internal = true);
    // `pointerdown` cobre o elemento arrastado que sumiu antes de entregar o `dragend`.
    const dragEnd = () => (internal = false);
    const dragEnter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (depth === 0) cancelled = false;
      depth += 1;
      show(event);
      arm();
    };
    const dragOver = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      // Sem isto o navegador abriria o arquivo e derrubaria os envios.
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = latest.current.enabled && !cancelled ? 'copy' : 'none';
      show(event);
      arm();
    };
    const dragLeave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) reset();
    };
    const drop = (event: DragEvent) => {
      const wasInternal = internal;
      internal = false;
      if (wasInternal || !hasFiles(event)) return;
      event.preventDefault();
      const ignore = cancelled || !latest.current.enabled;
      const { target } = targetOf(event.target);
      reset();
      if (!ignore && event.dataTransfer) latest.current.onDrop(event.dataTransfer, target);
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || depth === 0) return;
      cancelled = true;
      clear();
    };

    const listeners = {
      dragstart: dragStart,
      dragend: dragEnd,
      pointerdown: dragEnd,
      dragenter: dragEnter,
      dragover: dragOver,
      dragleave: dragLeave,
      drop,
      keydown: keyDown,
    } as unknown as Record<string, EventListener>;
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener);
      reset();
    };
  }, []);

  return options.enabled ? hint : null;
}
