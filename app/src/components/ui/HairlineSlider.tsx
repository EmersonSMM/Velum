import { memo, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

export interface HairlineSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  formatValue?: (value: number) => string;
  showCenterTick?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function defaultFormat(value: number, isBipolar: boolean, step: number): string {
  const decimals = step < 1 ? Math.max(1, String(step).split('.')[1]?.length ?? 1) : 0;
  const fixed = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
  if (isBipolar && value > 0) {
    return `+${fixed}`;
  }
  return fixed;
}

export const HairlineSlider = memo(function HairlineSlider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  onCommit,
  formatValue,
  showCenterTick,
  disabled = false,
  id,
  className = '',
}: HairlineSliderProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const lastTapRef = useRef<number>(0);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const dragValueRef = useRef<number | null>(null);
  const [focusVisible, setFocusVisible] = useState(false);

  const isBipolar = min < 0 && max > 0;
  const resolvedDefault = defaultValue ?? (isBipolar ? 0 : min);
  const resolvedShowCenterTick = showCenterTick ?? isBipolar;

  const span = max - min;
  const effectiveValue = dragValue ?? value;
  const clampedValue = clamp(effectiveValue, min, max);
  const ratio = span > 0 ? (clampedValue - min) / span : 0;
  const zeroRatio = span > 0 ? clamp((0 - min) / span, 0, 1) : 0;
  const anchorRatio = span > 0 ? clamp((resolvedDefault - min) / span, 0, 1) : 0;

  const isModified = Math.abs(clampedValue - resolvedDefault) > step * 0.001;
  const displayValue = formatValue
    ? formatValue(clampedValue)
    : defaultFormat(clampedValue, isBipolar, step);

  const resetToDefault = () => {
    if (disabled) {
      return;
    }
    dragValueRef.current = null;
    setDragValue(null);
    onChange(resolvedDefault);
    onCommit?.(resolvedDefault);
  };

  const handlePointerUp = (event: PointerEvent<HTMLInputElement>) => {
    // Double-tap detection for touch devices (pointerType === 'touch')
    if (event.pointerType === 'touch') {
      const now = Date.now();
      if (now - lastTapRef.current < 320) {
        resetToDefault();
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
    }

    const finalVal = dragValueRef.current ?? clampedValue;
    dragValueRef.current = null;
    setDragValue(null);
    onCommit?.(finalVal);
  };

  const handlePointerCancel = () => {
    const finalVal = dragValueRef.current ?? clampedValue;
    dragValueRef.current = null;
    setDragValue(null);
    onCommit?.(finalVal);
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight' ||
      event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'Home' ||
      event.key === 'End' ||
      event.key === 'PageUp' ||
      event.key === 'PageDown'
    ) {
      const finalVal = dragValueRef.current ?? clampedValue;
      dragValueRef.current = null;
      setDragValue(null);
      onCommit?.(finalVal);
    }
  };

  const thumbLeft = `calc(11px + (100% - 22px) * ${ratio})`;
  const zeroLeft = `calc(11px + (100% - 22px) * ${zeroRatio})`;
  const activeStartRatio = Math.min(anchorRatio, ratio);
  const activeEndRatio = Math.max(anchorRatio, ratio);

  return (
    <div className={`w-full select-none ${disabled ? 'opacity-40' : ''} ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-0.5">
        <label
          htmlFor={inputId}
          onDoubleClick={resetToDefault}
          className="inline-flex items-center gap-1.5 text-xs font-normal tracking-[0.02em] text-[#111111] cursor-pointer"
        >
          <span>{label}</span>
          {isModified ? (
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-[#D8FF1F] border border-[#111111]"
            />
          ) : null}
        </label>
        <span
          onDoubleClick={resetToDefault}
          className={[
            'velum-tabular text-xs tracking-[0.02em] cursor-pointer',
            isModified ? 'text-[#111111] font-medium' : 'text-[#595959]',
          ].join(' ')}
        >
          {displayValue}
        </span>
      </div>

      {/* 44px touch target wrapping crisp 1px hairline track + 22px hollow circular thumb */}
      <div className="relative h-11 w-full flex items-center">
        {/* Base 1px hairline track */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[11px] right-[11px] top-1/2 -translate-y-1/2 h-px bg-[#111111]"
        />

        {/* Active delta emphasis (2px solid #111111 from anchor to current value) */}
        {isModified ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-[2px] bg-[#111111]"
            style={{
              left: `calc(11px + (100% - 22px) * ${activeStartRatio})`,
              width: `calc((100% - 22px) * ${activeEndRatio - activeStartRatio})`,
            }}
          />
        ) : null}

        {/* Optional center tick mark for bipolar sliders */}
        {resolvedShowCenterTick ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px h-[9px] bg-[#111111]"
            style={{ left: zeroLeft }}
          />
        ) : null}

        {/* 22px circular hollow white thumb */}
        <div
          aria-hidden="true"
          className={[
            'pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2',
            'h-[22px] w-[22px] rounded-full bg-[#FFFFFF] border-[1.5px] border-[#111111]',
            'transition-transform duration-75',
            focusVisible ? 'outline-2 outline-[#111111] outline-offset-2' : '',
          ].join(' ')}
          style={{ left: thumbLeft }}
        />

        {/* Native accessible range input filling full 44px height */}
        <input
          id={inputId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={clampedValue}
          disabled={disabled}
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clampedValue}
          aria-valuetext={displayValue}
          onPointerDown={() => {
            dragValueRef.current = clampedValue;
          }}
          onChange={(e) => {
            const next = Number(e.target.value);
            dragValueRef.current = next;
            setDragValue(next);
            onChange(next);
          }}
          onDoubleClick={resetToDefault}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onKeyUp={handleKeyUp}
          onFocus={(e) => {
            try {
              setFocusVisible(e.currentTarget.matches(':focus-visible'));
            } catch {
              setFocusVisible(true);
            }
          }}
          onBlur={() => setFocusVisible(false)}
          className="velum-range-input absolute inset-0 h-full w-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
        />
      </div>
    </div>
  );
});
