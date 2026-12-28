import { describe, expect, it, vi } from 'vitest';
import { createProgressSaver, type ProgressBody } from './progressSaver';
import { resolveShortcut } from './shortcuts';

const target = { playableType: 'EPISODE' as const, playableId: 'e1' };

describe('createProgressSaver', () => {
  it('não salva duração inválida nem os primeiros instantes', async () => {
    const send = vi.fn(() => Promise.resolve());
    const save = createProgressSaver(target, send, vi.fn());
    await save(10, 0);
    await save(10, Number.NaN);
    await save(0.4, 100);
    expect(send).not.toHaveBeenCalled();
  });

  it('serializa chamadas, descarta repetidas e mantém só a mais recente na fila', async () => {
    const sent: ProgressBody[] = [];
    let release = () => {};
    const send = vi.fn((body: ProgressBody) => {
      sent.push(body);
      return sent.length === 1 ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
    });
    const save = createProgressSaver(target, send, vi.fn());
    const first = save(10, 100);
    void save(10, 100);
    void save(20, 100);
    void save(96, 100);
    expect(sent).toHaveLength(1);
    release();
    await first;
    expect(sent.map((body) => [body.positionSeconds, body.completed])).toEqual([
      [10, false],
      [96, true],
    ]);
  });

  it('marca conclusão no fim e permite repetir após falha', async () => {
    const onError = vi.fn();
    const send = vi.fn<(body: ProgressBody) => Promise<void>>().mockRejectedValueOnce(new Error('rede')).mockResolvedValue();
    const save = createProgressSaver(target, send, onError);
    await save(99.2, 100, { ended: true });
    await save(99.2, 100, { ended: true });
    expect(onError).toHaveBeenCalledOnce();
    expect(send).toHaveBeenLastCalledWith({ ...target, positionSeconds: 100, durationSeconds: 100, completed: true });
  });
});

describe('cadeia única de progresso', () => {
  it('o salvamento ao sair espera o anterior, sem PUT fora de ordem', async () => {
    let release = () => {};
    const order: number[] = [];
    const send = vi.fn((body: ProgressBody) => {
      order.push(body.positionSeconds);
      return order.length === 1 ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
    });
    const save = createProgressSaver(target, send, vi.fn());
    const periodic = save(10, 100);
    const leaving = save(30, 100);
    expect(order).toEqual([10]);
    release();
    await Promise.all([periodic, leaving]);
    expect(order).toEqual([10, 30]);
  });
});

describe('resolveShortcut', () => {
  it('mapeia atalhos', () => {
    expect(resolveShortcut('K', 'other')).toEqual({ type: 'toggle' });
    expect(resolveShortcut('7', 'other')).toEqual({ type: 'seekTo', ratio: 0.7 });
    expect(resolveShortcut('l', 'button')).toEqual({ type: 'seekBy', seconds: 10 });
  });

  it('respeita o controle em foco', () => {
    expect(resolveShortcut(' ', 'button')).toBeNull();
    expect(resolveShortcut('ArrowLeft', 'range')).toBeNull();
    expect(resolveShortcut('k', 'text')).toBeNull();
  });
});
