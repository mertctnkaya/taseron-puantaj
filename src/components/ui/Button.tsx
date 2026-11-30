import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'success' | 'ghost';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  fullWidth?: boolean;
  children: ReactNode;
}

const variantClasses: Record<Variant, string> = {
  primary: 'bg-slate-800 text-white hover:bg-slate-900 hover:shadow-sm border border-slate-800',
  secondary:
    'bg-white text-slate-900 hover:bg-gray-100 hover:border-gray-400 border border-gray-300',
  danger: 'bg-red-700 text-white hover:bg-red-800 hover:shadow-sm border border-red-700',
  success: 'bg-green-700 text-white hover:bg-green-800 hover:shadow-sm border border-green-700',
  ghost:
    'bg-transparent text-slate-700 hover:bg-gray-100 hover:text-slate-900 border border-transparent',
};

export function Button({
  variant = 'primary',
  fullWidth = false,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-base font-semibold transition-all duration-150 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 ${variantClasses[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      {children}
    </button>
  );
}
