import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, HairlineSlider, SegmentedStrip } from '../../components/ui';
import {
  exportBatchPhotos,
  exportSinglePhoto,
  triggerBlobDownload,
} from '../../core/export/exportService';
import {
  canShareFiles,
  isIosDevice,
  prefersShareSheet,
  shareFiles,
  type ExportedFile,
} from '../../core/export/shareFiles';
import { resolveFilterLut } from '../../core/filters/catalog';
import {
  DEFAULT_EXPORT_OPTIONS,
  type ExportFormat,
  type ExportOptions,
  type ExportResolution,
  type VelumCustomLutRecord,
  type VelumPhotoRecord,
} from '../../core/types/edit';
import { useI18n } from '../../i18n/I18nContext';

function isDebugMode(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');
}

export interface ExportDialogProps {
  open: boolean;
  photos: readonly VelumPhotoRecord[];
  customLuts: readonly VelumCustomLutRecord[];
  onClose: () => void;
}

export function ExportDialog({ open, photos, customLuts, onClose }: ExportDialogProps) {
  const { t } = useI18n();
  const [options, setOptions] = useState<ExportOptions>({ ...DEFAULT_EXPORT_OPTIONS });
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Finished images waiting for a tap on "Save to Photos" (phones and tablets only). */
  const [readyFiles, setReadyFiles] = useState<ExportedFile[] | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrorMessage(null);
    setErrorDetail(null);
    setProgress(0);
    setReadyFiles(null);
  }, [open, photos]);

  const handleClose = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setExporting(false);
    setProgress(0);
    onClose();
  }, [onClose]);

  const handleCancelExport = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setExporting(false);
    setProgress(0);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, handleClose]);

  const handleExport = useCallback(async () => {
    if (photos.length === 0 || exporting) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);
    setProgress(0.02);
    setErrorMessage(null);

    try {
      // Phones: keep photos separate and offer the system share sheet ("Save Image" -> Photos).
      const useShareSheet = prefersShareSheet();
      let files: ExportedFile[];
      let download: { blob: Blob; filename: string };
      if (photos.length === 1) {
        const photo = photos[0];
        const lut = resolveFilterLut(photo.edit.filter.id, customLuts);
        const result = await exportSinglePhoto(
          photo,
          options,
          lut,
          (event) => setProgress(event.overallProgress),
          controller.signal,
        );
        files = [{ blob: result.blob, filename: result.filename }];
        download = files[0];
      } else {
        const result = await exportBatchPhotos(
          photos,
          options,
          (filterId) => resolveFilterLut(filterId, customLuts),
          (event) => setProgress(event.overallProgress),
          controller.signal,
          useShareSheet ? 'files' : 'zip',
        );
        files = result.files ?? [{ blob: result.blob, filename: result.filename }];
        download = { blob: result.blob, filename: result.filename };
      }
      setProgress(1);
      if (useShareSheet && canShareFiles(files)) {
        // Sharing needs a fresh tap, so wait here instead of opening the sheet automatically.
        setReadyFiles(files);
        return;
      }
      triggerBlobDownload(download.blob, download.filename);
      onClose();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      // Keep the real cause for diagnosis (shown only with ?debug=1), never to regular users.
      console.error('Velum export failed', error);
      setErrorDetail(error instanceof Error ? `${error.name}: ${error.message}` : String(error));
      setErrorMessage(t('export.error'));
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  }, [photos, exporting, customLuts, options, onClose, t]);

  const handleShare = useCallback(async () => {
    if (!readyFiles) {
      return;
    }
    try {
      await shareFiles(readyFiles);
      onClose();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return; // The person closed the sheet; keep the button available.
      }
      for (const file of readyFiles) {
        triggerBlobDownload(file.blob, file.filename);
      }
      onClose();
    }
  }, [readyFiles, onClose]);

  const handleDownloadReady = useCallback(() => {
    if (!readyFiles) {
      return;
    }
    for (const file of readyFiles) {
      triggerBlobDownload(file.blob, file.filename);
    }
    onClose();
  }, [readyFiles, onClose]);

  if (!open || photos.length === 0) {
    return null;
  }

  const isBatch = photos.length > 1;
  const formatOptions: ReadonlyArray<{ value: ExportFormat; label: string }> = [
    { value: 'image/jpeg', label: 'JPG' },
    { value: 'image/png', label: 'PNG' },
  ];
  const resolutionOptions: ReadonlyArray<{ value: ExportResolution; label: string }> = [
    { value: 'original', label: t('export.sizeOriginal') },
    { value: 'web-2048', label: t('export.sizeWeb') },
  ];

  const primaryLabel = exporting
    ? `${t('export.processing')} ${Math.round(progress * 100)}%`
    : errorMessage
      ? t('export.retry')
      : isBatch
        ? `${t('export.downloadZip')} (${photos.length})`
        : t('export.download');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111111]/40 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('export.title')}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="w-full sm:max-w-sm bg-[#FFFFFF] border border-[#111111] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-5 rounded-none">
        <div className="flex items-center justify-between border-b border-[#E4E4E0] pb-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-medium tracking-[0.02em] text-[#111111]">
              {t('export.title')}
            </h2>
            {isBatch ? (
              <span
                className="text-velum-10 uppercase tracking-[0.06em] text-[#595959] velum-tabular"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('export.count', { count: photos.length })}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('editor.close')}
            className="h-8 w-8 inline-flex items-center justify-center border border-transparent hover:border-[#111111] text-[#111111] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M2 2L12 12M12 2L2 12" stroke="#111111" strokeWidth="1.25" />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span
              className="text-velum-11 uppercase tracking-[0.06em] text-[#595959]"
              style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
            >
              {t('export.format')}
            </span>
            <SegmentedStrip
              ariaLabel={t('export.format')}
              size="sm"
              value={options.format}
              onChange={(format) => setOptions((prev) => ({ ...prev, format }))}
              options={formatOptions}
            />
          </div>

          {options.format === 'image/jpeg' ? (
            <HairlineSlider
              label={t('export.quality')}
              value={Math.round(options.quality * 100)}
              min={80}
              max={100}
              step={1}
              defaultValue={92}
              formatValue={(val) => `${Math.round(val)}%`}
              onChange={(val) => setOptions((prev) => ({ ...prev, quality: val / 100 }))}
              disabled={exporting}
            />
          ) : null}

          <div className="flex items-center justify-between gap-3">
            <span
              className="text-velum-11 uppercase tracking-[0.06em] text-[#595959]"
              style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
            >
              {t('export.size')}
            </span>
            <SegmentedStrip
              ariaLabel={t('export.size')}
              size="sm"
              value={options.resolution}
              onChange={(resolution) => setOptions((prev) => ({ ...prev, resolution }))}
              options={resolutionOptions}
            />
          </div>
        </div>

        {exporting ? (
          <div
            className="w-full h-2.5 bg-[#FFFFFF] border border-[#111111] overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full bg-[#C3AEFF] border-r border-[#111111] transition-[width] duration-100"
              style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
            />
          </div>
        ) : null}

        {errorMessage ? (
          <div className="space-y-2">
            <p className="text-xs text-[#111111] border border-[#111111] bg-[#F7F7F8] px-3 py-2">
              {errorMessage}
              {errorDetail && isDebugMode() ? ` — ${errorDetail}` : null}
            </p>
            {options.resolution === 'original' ? (
              <Button
                variant="secondary"
                size="md"
                className="w-full uppercase tracking-[0.06em] text-velum-11"
                onClick={() => {
                  setOptions((prev) => ({ ...prev, resolution: 'web-2048' }));
                  setErrorMessage(null);
                  setErrorDetail(null);
                }}
              >
                {t('export.tryLight')}
              </Button>
            ) : null}
          </div>
        ) : null}

        {readyFiles ? (
          <div className="space-y-2 pt-1">
            <p className="text-xs text-[#595959]">
              {isIosDevice() ? t('export.readyHintIos') : t('export.readyHint')}
            </p>
            <Button
              variant="primary"
              size="lg"
              className="w-full uppercase tracking-[0.06em] text-velum-11"
              onClick={() => void handleShare()}
            >
              {isIosDevice() ? t('export.saveToPhotos') : t('export.saveOrShare')}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="w-full uppercase tracking-[0.06em] text-velum-11"
              onClick={handleDownloadReady}
            >
              {t('export.download')}
            </Button>
          </div>
        ) : (
        <div className="flex items-center gap-2 pt-1">
          {exporting ? (
            <Button
              variant="secondary"
              size="lg"
              className="uppercase tracking-[0.06em] text-velum-11"
              onClick={handleCancelExport}
            >
              {t('editor.cancel')}
            </Button>
          ) : null}
          <Button
            variant="primary"
            size="lg"
            className="w-full uppercase tracking-[0.06em] text-velum-11"
            onClick={() => void handleExport()}
            disabled={exporting}
          >
            {primaryLabel}
          </Button>
        </div>
        )}
      </div>
    </div>
  );
}
