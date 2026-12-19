import { useRef, type KeyboardEvent } from 'react';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedStripProps<T extends string = string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SegmentedStripProps['size']>, string> = {
  sm: 'h-7 px-2.5 text-velum-11',
  md: 'h-9 px-3 text-xs',
};

export function SegmentedStrip<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  fullWidth = false,
  className = '',
}: SegmentedStripProps<T>) {
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabled = options
      .map((opt, idx) => (opt.disabled ? -1 : idx))
      .filter((idx) => idx !== -1);
    if (enabled.length === 0) {
      return;
    }

    const pos = enabled.indexOf(index);
    let nextIdx: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = enabled[(pos + 1) % enabled.length] ?? null;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = enabled[(pos - 1 + enabled.length) % enabled.length] ?? null;
    } else if (event.key === 'Home') {
      nextIdx = enabled[0] ?? null;
    } else if (event.key === 'End') {
      nextIdx = enabled[enabled.length - 1] ?? null;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      const target = options[nextIdx];
      if (target) {
        onChange(target.value);
        cellRefs.current[nextIdx]?.focus();
      }
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={[
        fullWidth ? 'grid w-full' : 'inline-flex',
        'border border-[#111111] divide-x divide-[#111111] rounded-none bg-[#FFFFFF]',
        className,
      ].join(' ')}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${Math.max(options.length, 1)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((option, index) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              cellRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={[
              'inline-flex items-center justify-center rounded-none tracking-[0.03em]',
              'transition-colors duration-150 select-none whitespace-nowrap cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-[-2px] focus-visible:z-10',
              'disabled:opacity-40 disabled:cursor-not-allowed',
              SIZE_CLASSES[size],
              isSelected
                ? 'bg-[#C3AEFF] text-[#111111] font-medium'
                : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#F7F7F8]',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
