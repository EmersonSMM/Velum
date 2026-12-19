import { useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { isLargeText, saveTextSize } from './textSize';

/** "Aa" switch between the normal and the large text size, remembered on this device. */
export function TextSizeToggle() {
  const { t } = useI18n();
  const [large, setLarge] = useState(isLargeText);

  return (
    <button
      type="button"
      aria-pressed={large}
      aria-label={t('app.largeText')}
      title={t('app.largeText')}
      onClick={() => {
        saveTextSize(!large);
        setLarge(!large);
      }}
      className={[
        'h-8 min-w-10 shrink-0 inline-flex items-center justify-center border text-sm cursor-pointer select-none transition-colors',
        large ? 'border-[#111111] bg-[#D8FF1F]' : 'border-[#111111] bg-[#FFFFFF]',
      ].join(' ')}
    >
      Aa
    </button>
  );
}
