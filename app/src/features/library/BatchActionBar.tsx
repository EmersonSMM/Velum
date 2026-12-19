import { memo } from 'react';
import { Button } from '../../components/ui';
import { useI18n } from '../../i18n/I18nContext';

export interface BatchActionBarProps {
  selectedCount: number;
  hasCopiedEdit: boolean;
  copiedFeedback?: boolean;
  onCopy: () => void;
  onPaste: () => void;
  onExport: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDeselectAll: () => void;
}

export const BatchActionBar = memo(function BatchActionBar({
  selectedCount,
  hasCopiedEdit,
  copiedFeedback = false,
  onCopy,
  onPaste,
  onExport,
  onDuplicate,
  onDelete,
  onDeselectAll,
}: BatchActionBarProps) {
  const { t } = useI18n();

  if (selectedCount <= 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label={t('library.selectedCount', { count: selectedCount })}
      className="fixed inset-x-0 bottom-0 z-30 bg-[#FFFFFF] border-t border-[#111111]"
    >
      {/* Subtle copied feedback pill floating above bar */}
      {copiedFeedback ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C3AEFF] text-[#111111] border border-[#111111] px-3 py-1 text-velum-11 font-medium uppercase tracking-[0.06em]">
            <svg
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M2 6.25L4.75 9L10 3.25"
                stroke="#111111"
                strokeWidth="1.75"
                strokeLinecap="square"
                strokeLinejoin="miter"
              />
            </svg>
            {t('batch.copied')}
          </span>
        </div>
      ) : null}

      <div className="mx-auto w-full max-w-3xl px-3 sm:px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-2">
        {/* Top row: horizontally scrollable uppercase outline actions */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={onCopy}
            className="shrink-0 uppercase tracking-[0.06em]"
          >
            {t('batch.copy')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!hasCopiedEdit}
            onClick={onPaste}
            className="shrink-0 uppercase tracking-[0.06em]"
          >
            {t('batch.paste')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onExport}
            className="shrink-0 uppercase tracking-[0.06em]"
          >
            {t('batch.export')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onDuplicate}
            className="shrink-0 uppercase tracking-[0.06em]"
          >
            {t('batch.duplicate')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onDelete}
            className="shrink-0 uppercase tracking-[0.06em]"
          >
            {t('batch.delete')}
          </Button>
        </div>

        {/* Bottom row: full-width primary deselect action */}
        <Button
          variant="primary"
          size="md"
          onClick={onDeselectAll}
          className="w-full"
        >
          {`${t('batch.deselect')} (${selectedCount})`}
        </Button>
      </div>
    </div>
  );
});
