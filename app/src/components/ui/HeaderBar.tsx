import type { ReactNode } from 'react';

export interface HeaderBarProps {
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
  sticky?: boolean;
  className?: string;
}

export function HeaderBar({
  left,
  center,
  right,
  sticky = false,
  className = '',
}: HeaderBarProps) {
  return (
    <header
      className={[
        'w-full h-[calc(3rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] bg-[#F7F7F8] border-b border-[#E4E4E0]',
        'grid grid-cols-[1fr_auto_1fr] items-center gap-2',
        sticky ? 'sticky top-0 z-20' : '',
        className,
      ].join(' ')}
    >
      <div className="flex items-center justify-start gap-2 min-w-0">{left}</div>
      <div className="flex items-center justify-center min-w-0">{center}</div>
      <div className="flex items-center justify-end gap-2 min-w-0">{right}</div>
    </header>
  );
}
