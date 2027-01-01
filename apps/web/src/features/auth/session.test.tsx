import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { sessionKey, useCurrentUser } from './session';

describe('useCurrentUser', () => {
  it('mantém o último usuário quando a sessão cai antes de o AuthGate redirecionar', () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(sessionKey, { id: 'u1' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useCurrentUser(), { wrapper });
    client.setQueryData(sessionKey, null);
    rerender();
    expect(result.current.id).toBe('u1');
  });
});
