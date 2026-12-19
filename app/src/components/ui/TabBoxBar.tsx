import { useRef, type KeyboardEvent } from 'react';

export interface TabBoxItem<T extends string = string> {
  id: T;
  label: string;
  modified?: boolean;
  disabled?: boolean;
}

export interface TabBoxBarProps<T extends string = string> {
  tabs: ReadonlyArray<TabBoxItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function TabBoxBar<T extends string = string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
  className = '',
}: TabBoxBarProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = tabs
      .map((tab, idx) => (tab.disabled ? -1 : idx))
      .filter((idx) => idx !== -1);

    if (enabledIndices.length === 0) {
      return;
    }

    const pos = enabledIndices.indexOf(index);
    let targetIdx: number | null = null;

    if (event.key === 'ArrowRight') {
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length] ?? null;
    } else if (event.key === 'ArrowLeft') {
      targetIdx =
        enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length] ?? null;
    } else if (event.key === 'Home') {
      targetIdx = enabledIndices[0] ?? null;
    } else if (event.key === 'End') {
      targetIdx = enabledIndices[enabledIndices.length - 1] ?? null;
    }

    if (targetIdx !== null) {
      event.preventDefault();
      const targetTab = tabs[targetIdx];
      if (targetTab) {
        onChange(targetTab.id);
        tabRefs.current[targetIdx]?.focus();
      }
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={[
        'inline-grid w-full border border-[#111111] divide-x divide-[#111111] rounded-none bg-[#FFFFFF]',
        className,
      ].join(' ')}
      style={{ gridTemplateColumns: `repeat(${Math.max(tabs.length, 1)}, minmax(0, 1fr))` }}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={[
              'relative h-10 px-0.5 sm:px-3 inline-flex items-center justify-center gap-1.5',
              'rounded-none text-xs tracking-normal sm:tracking-[0.02em] transition-colors duration-150 select-none cursor-pointer',
              'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-[-2px] focus-visible:z-10',
              'disabled:opacity-40 disabled:cursor-not-allowed',
              isActive
                ? 'bg-[#D8FF1F] text-[#111111] font-medium'
                : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#FAFAF8]',
            ].join(' ')}
          >
            <span className="truncate">{tab.label}</span>
            {tab.modified ? (
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#D8FF1F] border border-[#111111]"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
