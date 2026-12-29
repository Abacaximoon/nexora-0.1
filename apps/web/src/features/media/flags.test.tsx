import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_PERMISSIONS, visibleAdminPages } from '@/components/layout/navigation';
import { ConfirmDialog } from '@/components/ui/dialog';
import { ToastProvider } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSetFlag } from '@/features/media/queries';
import type { HomeResponse, Paged, MediaCardData } from '@/lib/types';

afterEach(() => vi.unstubAllGlobals());

describe('permissões administrativas', () => {
  it('Content Manager acessa bibliotecas e armazenamento sem admin.access', () => {
    const permissions = ['library.view', 'library.manage', 'storage.manage'];
    const can = (permission: string) => permissions.includes(permission);
    expect(visibleAdminPages(can).map((page) => page.key)).toEqual(['libraries', 'storage']);
    expect(ADMIN_PERMISSIONS.some(can)).toBe(true);
    expect(visibleAdminPages((permission) => permission === 'settings.manage').map((page) => page.key)).toEqual(['appearance', 'metadata']);
    expect(visibleAdminPages(() => false)).toEqual([]);
  });
});

describe('ConfirmDialog', () => {
  it('não fecha enquanto a ação está em andamento', () => {
    const onOpenChange = vi.fn();
    render(
      <TooltipProvider>
        <ConfirmDialog open loading onOpenChange={onOpenChange} title="Excluir?" description="d" confirmLabel="Excluir" onConfirm={vi.fn()} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('favoritos', () => {
  it('atualiza os cards na hora, sem refazer as grades, e desfaz em caso de erro', async () => {
    let fail = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            fail = () => resolve(new Response('{}', { status: 500 }));
          }),
      ),
    );
    const card = { id: 'm', isFavorite: false } as MediaCardData;
    const client = new QueryClient();
    client.setQueryData(['home'], { sections: [{ id: 's', title: 's', layout: 'POSTER', items: [card] }] });
    client.setQueryData(['search', {}], { items: [card], page: 1, limit: 40, total: 1, totalPages: 1 });
    const favorite = () => [
      client.getQueryData<HomeResponse>(['home'])!.sections[0]!.items[0]!.isFavorite,
      client.getQueryData<Paged<MediaCardData>>(['search', {}])!.items[0]!.isFavorite,
    ];
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
    const { result } = renderHook(() => useSetFlag(), { wrapper });
    act(() => result.current.mutate({ id: 'm', flag: 'favorite', on: true }));
    await waitFor(() => expect(favorite()).toEqual([true, true]));
    act(() => fail());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(favorite()).toEqual([false, false]);
  });
});
