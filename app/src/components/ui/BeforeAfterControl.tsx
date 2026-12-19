import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';

export interface BeforeAfterHoldProps {
  mode: 'hold';
  label: string;
  activeLabel?: string;
  active?: boolean;
  onActiveChange: (showingOriginal: boolean) => void;
  className?: string;
}

export interface BeforeAfterSplitProps {
  mode: 'split';
  before: ReactNode;
  after: ReactNode;
  beforeLabel: string;
  afterLabel: string;
  ariaLabel: string;
  position?: number;
  defaultPosition?: number;
  onPositionChange?: (percent: number) => void;
  className?: string;
}

export type BeforeAfterControlProps = BeforeAfterHoldProps | BeforeAfterSplitProps;

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function BeforeAfterControl(props: BeforeAfterControlProps) {
  if (props.mode === 'hold') {
    return <BeforeAfterHoldPill {...props} />;
  }
  return <BeforeAfterSplitCurtain {...props} />;
}

function BeforeAfterHoldPill({
  label,
  activeLabel,
  active,
  onActiveChange,
  className = '',
}: BeforeAfterHoldProps) {
  const [internalActive, setInternalActive] = useState(false);
  const isShowingOriginal = active ?? internalActive;

  const setShowing = useCallback(
    (next: boolean) => {
      if (active === undefined) {
        setInternalActive(next);
      }
      onActiveChange(next);
    },
    [active, onActiveChange],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      setShowing(true);
    }
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setShowing(false);
    }
  };

  return (
    <button
      type="button"
      aria-pressed={isShowingOriginal}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setShowing(true);
      }}
      onPointerUp={() => setShowing(false)}
      onPointerCancel={() => setShowing(false)}
      onBlur={() => setShowing(false)}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      className={[
        'inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full',
        'text-velum-11 font-mono tracking-[0.04em] select-none cursor-pointer',
        'transition-colors duration-150',
        'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2',
        isShowingOriginal
          ? 'bg-[#D8FF1F] text-[#111111] border border-[#111111]'
          : 'bg-[#111111]/85 text-[#FAFAF8] border border-[#111111]',
        className,
      ].join(' ')}
    >
      <span
        aria-hidden="true"
        className={[
          'inline-block h-1.5 w-1.5 rounded-full',
          isShowingOriginal ? 'bg-[#111111]' : 'bg-[#FAFAF8]',
        ].join(' ')}
      />
      <span>{isShowingOriginal ? (activeLabel ?? label) : label}</span>
    </button>
  );
}

function BeforeAfterSplitCurtain({
  before,
  after,
  beforeLabel,
  afterLabel,
  ariaLabel,
  position,
  defaultPosition = 50,
  onPositionChange,
  className = '',
}: BeforeAfterSplitProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [internalPosition, setInternalPosition] = useState(clampPercent(defaultPosition));
  const [isDragging, setIsDragging] = useState(false);

  const currentPosition = clampPercent(position ?? internalPosition);

  const updatePosition = useCallback(
    (next: number) => {
      const clamped = clampPercent(next);
      if (position === undefined) {
        setInternalPosition(clamped);
      }
      onPositionChange?.(clamped);
    },
    [position, onPositionChange],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) {
        return;
      }
      const next = ((clientX - rect.left) / rect.width) * 100;
      updatePosition(Math.round(next * 10) / 10);
    },
    [updatePosition],
  );

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
    updateFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDragging) {
      return;
    }
    updateFromClientX(event.clientX);
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      updatePosition(currentPosition - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      updatePosition(currentPosition + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      updatePosition(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      updatePosition(100);
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={[
        'relative w-full overflow-hidden rounded-none select-none touch-none cursor-ew-resize',
        'border border-[#E4E4E0] bg-[#111111]',
        className,
      ].join(' ')}
    >
      {/* After (edited) base layer */}
      <div className="w-full h-full">{after}</div>

      {/* Before (original) clipped layer */}
      <div
        className="absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - currentPosition}% 0 0)` }}
      >
        {before}
      </div>

      {/* Overlay dark canvas pills */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#111111]/85 text-[#FAFAF8] font-mono text-velum-10 tracking-[0.04em]"
      >
        {beforeLabel}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[#111111]/85 text-[#FAFAF8] font-mono text-velum-10 tracking-[0.04em]"
      >
        {afterLabel}
      </span>

      {/* Vertical 1px hairline divider & accessible circular handle */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(currentPosition)}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => updatePosition(50)}
        className="absolute top-0 bottom-0 -translate-x-1/2 flex items-center justify-center focus-visible:outline-none group"
        style={{ left: `${currentPosition}%` }}
      >
        <div className="w-px h-full bg-[#FAFAF8] shadow-[0_0_0_1px_rgba(17,17,17,0.65)]" />
        <div
          className={[
            'absolute top-1/2 -translate-y-1/2 h-7 w-7 rounded-full',
            'bg-[#111111]/85 text-[#FAFAF8] border border-[#FAFAF8]',
            'inline-flex items-center justify-center',
            'group-focus-visible:outline-2 group-focus-visible:outline-[#111111] group-focus-visible:outline-offset-2',
          ].join(' ')}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            aria-hidden="true"
          >
            <path d="M4 3L1.5 6L4 9" stroke="currentColor" strokeWidth="1.25" />
            <path d="M8 3L10.5 6L8 9" stroke="currentColor" strokeWidth="1.25" />
          </svg>
        </div>
      </div>
    </div>
  );
}
