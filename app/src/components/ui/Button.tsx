import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  modified?: boolean;
  children?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#111111] text-[#F7F7F8] border border-[#111111] hover:bg-[#262626] active:bg-[#000000]',
  secondary:
    'bg-[#FFFFFF] text-[#111111] border border-[#111111] hover:bg-[#F7F7F8] active:bg-[#E4E4E0]/40',
  accent:
    'bg-[#C3AEFF] text-[#111111] border border-[#111111] hover:brightness-[0.96] active:brightness-[0.92]',
  ghost:
    'bg-transparent text-[#111111] border border-transparent hover:border-[#E4E4E0] hover:bg-[#FFFFFF]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-2.5 text-velum-11 tracking-[0.04em]',
  md: 'h-9 px-3.5 text-xs tracking-[0.03em]',
  lg: 'h-11 px-5 text-xs tracking-[0.04em]',
  icon: 'h-9 w-9 p-0',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  active = false,
  modified = false,
  type = 'button',
  className = '',
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const resolvedVariant: ButtonVariant = active ? 'accent' : variant;

  return (
    <button
      type={type}
      disabled={disabled}
      aria-pressed={active ? true : rest['aria-pressed']}
      className={[
        'relative inline-flex items-center justify-center gap-1.5 rounded-none font-medium',
        'transition-colors duration-150 select-none whitespace-nowrap cursor-pointer',
        'disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none',
        'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2',
        VARIANT_CLASSES[resolvedVariant],
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
      {...rest}
    >
      {children}
      {modified ? (
        <span
          aria-hidden="true"
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C3AEFF] border border-[#111111]"
        />
      ) : null}
    </button>
  );
}
