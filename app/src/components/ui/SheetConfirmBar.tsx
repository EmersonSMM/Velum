import { Button } from './Button';

export interface SheetConfirmBarProps {
  title?: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  confirmVariant?: 'primary' | 'accent';
  className?: string;
}

export function SheetConfirmBar({
  title,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
  confirmDisabled = false,
  confirmVariant = 'accent',
  className = '',
}: SheetConfirmBarProps) {
  return (
    <div
      className={[
        'w-full px-4 py-3 bg-[#FAFAF8] border-t border-[#E4E4E0]',
        'grid grid-cols-[1fr_auto_1fr] items-center gap-2',
        className,
      ].join(' ')}
    >
      <div className="flex items-center justify-start">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
      <div className="flex items-center justify-center min-w-0">
        {title ? (
          <span className="text-xs font-medium tracking-[0.03em] text-[#111111] truncate">
            {title}
          </span>
        ) : null}
      </div>
      <div className="flex items-center justify-end">
        <Button
          variant={confirmVariant}
          size="sm"
          onClick={onConfirm}
          disabled={confirmDisabled}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
