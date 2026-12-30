import * as Menu from '@radix-ui/react-dropdown-menu';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function DropdownMenu({
  trigger,
  children,
  side = 'bottom',
  align = 'end',
  open,
  onOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger: ReactElement;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
}) {
  return (
    <Menu.Root open={open} onOpenChange={onOpenChange}>
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="z-60 min-w-56 max-w-[calc(100vw-1rem)] rounded-md border border-line-strong bg-surface-2 p-1 shadow-overlay"
        >
          {children}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function DropdownLabel({ children }: { children: ReactNode }) {
  return <Menu.Label className="px-2.5 py-2 text-sm">{children}</Menu.Label>;
}

export function DropdownSeparator() {
  return <Menu.Separator className="my-1 h-px bg-line-strong" />;
}

export function DropdownItem({ className, onPointerUp, ...props }: ComponentProps<typeof Menu.Item>) {
  return (
    <Menu.Item
      // O Radix "clica" no item ao soltar qualquer botão sem `pointerdown` nele. No Linux/macOS o menu
      // de contexto abre com o botão ainda pressionado, sob o ponteiro: só o esquerdo simples ativa.
      onPointerUp={(event) => {
        onPointerUp?.(event);
        if (event.button !== 0 || event.ctrlKey) event.preventDefault();
      }}
      className={cn(
        'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-sm outline-none data-[highlighted]:bg-accent/25',
        className,
      )}
      {...props}
    />
  );
}
