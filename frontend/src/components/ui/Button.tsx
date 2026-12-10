import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline-dark' | 'outline-light' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  pill?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#080808] text-[#FFFFFF] border border-[#080808] hover:bg-[#171717] active:bg-[#303030]',
  secondary:
    'bg-[#F2F2EF] text-[#080808] border border-[#D9D9D6] hover:bg-[#FFFFFF] hover:border-[#737373]',
  'outline-dark':
    'bg-transparent text-[#080808] border border-[#303030]/40 hover:border-[#080808] hover:bg-[#080808]/5',
  'outline-light':
    'bg-transparent text-[#FFFFFF] border border-[#FFFFFF]/35 hover:border-[#FFFFFF] hover:bg-[#FFFFFF]/10',
  ghost:
    'bg-transparent text-[#525252] border border-transparent hover:text-[#080808] hover:bg-[#080808]/5',
  danger:
    'bg-[#EF4444]/10 text-[#B91C1C] border border-[#EF4444]/40 hover:bg-[#EF4444] hover:text-[#FFFFFF]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-6 text-sm gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  pill = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const radius = pill ? 'rounded-full' : 'rounded-lg';
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${radius} ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
