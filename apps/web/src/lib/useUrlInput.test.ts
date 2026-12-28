import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUrlInput } from './useUrlInput';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const setup = () => {
  const commit = vi.fn();
  const hook = renderHook(({ value }) => useUrlInput(value, commit), { initialProps: { value: '' } });
  const type = (text: string) => act(() => hook.result.current[1](text));
  const wait = () => act(() => void vi.advanceTimersByTime(400));
  return { commit, hook, type, wait };
};

describe('useUrlInput', () => {
  it('publica só depois da pausa e limpa na hora', () => {
    const { commit, type, wait } = setup();
    type('a');
    type('ab ');
    expect(commit).not.toHaveBeenCalled();
    wait();
    expect(commit.mock.calls).toEqual([['ab']]);
    type('');
    expect(commit).toHaveBeenLastCalledWith('');
  });

  it('o Voltar do navegador atualiza o campo sem republicar o texto antigo', () => {
    const { commit, hook, type, wait } = setup();
    type('duna');
    wait();
    hook.rerender({ value: 'duna' });
    hook.rerender({ value: '' });
    wait();
    expect(hook.result.current[0]).toBe('');
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('descarta a publicação pendente quando a URL muda por fora', () => {
    const { commit, hook, type, wait } = setup();
    type('novo');
    hook.rerender({ value: 'anterior' });
    wait();
    expect(commit).not.toHaveBeenCalled();
    expect(hook.result.current[0]).toBe('anterior');
  });
});
