import type { InputHTMLAttributes, ReactNode } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  rightSlot?: ReactNode;
}

export function Input({
  label,
  hint,
  error,
  rightSlot,
  id,
  className = '',
  ...rest
}: InputProps) {
  const inputId = id || `input-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-semibold text-gray-800">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={inputId}
          {...rest}
          className={`min-h-[48px] w-full rounded-lg border bg-white px-3.5 py-2.5 text-base text-gray-900 placeholder:text-gray-400 focus:border-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:bg-gray-100 ${error ? 'border-red-600' : 'border-gray-300'} ${rightSlot ? 'pr-12' : ''} ${className}`}
        />
        {rightSlot ? <div className="absolute right-2">{rightSlot}</div> : null}
      </div>
      {error ? <p className="text-sm font-medium text-red-700">{error}</p> : null}
      {!error && hint ? <p className="text-xs text-gray-500">{hint}</p> : null}
    </div>
  );
}
