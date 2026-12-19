import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { isIosDevice } from '../../core/export/shareFiles';
import { useI18n } from '../../i18n/I18nContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isInstalled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || window.matchMedia('(display-mode: standalone)').matches;
}

/** Phones and tablets only: on a computer the browser already offers its own install icon. */
function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Small, quiet button that turns Velum into an app on the home screen.
 * Chrome (Android and desktop) shows its own install dialog; iPhone and iPad have no such
 * dialog, so we explain the two taps instead.
 */
export function InstallAppButton({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isInstalled);
  const [helpOpen, setHelpOpen] = useState(false);
  const ios = isIosDevice();

  useEffect(() => {
    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  useEffect(() => {
    if (!helpOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [helpOpen]);

  const handleClick = useCallback(async () => {
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setInstalled(true);
        }
      } catch {
        setHelpOpen(true);
      }
      setInstallPrompt(null);
      return;
    }
    setHelpOpen(true);
  }, [installPrompt]);

  // Nothing to offer once installed, or on a computer whose browser has no install option.
  if (installed || (!installPrompt && !isTouchDevice())) {
    return null;
  }

  const steps = ios
    ? [t('install.iosStep1'), t('install.iosStep2'), t('install.iosStep3')]
    : [t('install.androidStep1'), t('install.androidStep2')];

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={[
          'inline-flex h-8 items-center gap-2 border border-[#111111] px-3 text-velum-11 uppercase tracking-[0.06em] text-[#111111] bg-[#FFFFFF] hover:bg-[#D8FF1F] transition-colors cursor-pointer select-none',
          className,
        ].join(' ')}
        style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
      >
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M7 1.5V9M3.5 6L7 9.5L10.5 6M2 12.5H12" stroke="#111111" strokeWidth="1.25" />
        </svg>
        {t('install.button')}
      </button>

      {helpOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111111]/40"
          role="dialog"
          aria-modal="true"
          aria-label={t('install.title')}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setHelpOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-sm text-left bg-[#FFFFFF] border border-[#111111] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E4E4E0] pb-3">
              <div>
                <h2 className="text-sm font-medium tracking-[0.02em] text-[#111111]">
                  {t('install.title')}
                </h2>
                <p className="mt-1 text-xs text-[#595959]">{t('install.subtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label={t('editor.close')}
                className="h-8 w-8 shrink-0 inline-flex items-center justify-center border border-transparent hover:border-[#111111] cursor-pointer"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2 2L12 12M12 2L2 12" stroke="#111111" strokeWidth="1.25" />
                </svg>
              </button>
            </div>

            <ol className="space-y-3">
              {steps.map((step, index) => (
                <li key={step} className="flex items-start gap-3 text-sm text-[#111111]">
                  <span
                    className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center border border-[#111111] bg-[#D8FF1F] text-velum-11"
                    style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
                  >
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <Button
              variant="primary"
              size="lg"
              className="w-full uppercase tracking-[0.06em] text-velum-11"
              onClick={() => setHelpOpen(false)}
            >
              {t('install.gotIt')}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
