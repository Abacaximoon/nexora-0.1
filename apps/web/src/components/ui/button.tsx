import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Spinner } from './spinner';
import { Tooltip } from './tooltip';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  // Gradiente escurecido para manter contraste AA com texto branco.
  primary: 'ui-primary bg-linear-to-r from-[#2560d8] to-[#6c42d9] text-white hover:brightness-112',
  secondary: 'border border-line-strong bg-surface text-fg hover:bg-surface-2',
  ghost: 'text-muted hover:bg-surface-2 hover:text-fg',
  danger: 'border border-danger/60 bg-danger/12 text-[#ff8a98] hover:bg-danger/22',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-3 text-sm md:min-h-8',
  md: 'min-h-11 px-4 text-sm md:min-h-10',
  lg: 'min-h-12 px-6 text-base',
};

const base =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-[background-color,filter,color] disabled:pointer-events-none disabled:opacity-50';

export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md') {
  return cn(
    base,
    variants[variant],
    sizes[size],
  );
}

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonClass(variant, size), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label'> {
  label: string;
  variant?: ButtonVariant;
  tooltip?: boolean;
}

export function IconButton({
  label,
  variant = 'ghost',
  tooltip = true,
  className,
  children,
  type = 'button',
  ...props
}: IconButtonProps) {
  const button = (
    <button
      type={type}
      aria-label={label}
      // Sem o padding de `buttonClass`: ele espremeria o ícone.
      className={cn(base, variants[variant], 'size-11 shrink-0 md:size-10', className)}
      {...props}
    >
      {children}
    </button>
  );
  return tooltip ? <Tooltip content={label}>{button}</Tooltip> : button;
}
