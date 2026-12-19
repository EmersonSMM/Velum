import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { Button, HeaderBar, VelumLogo } from '../../components/ui';
import { ACCEPT_IMAGE_ATTRIBUTE } from '../../core/import/photoImport';
import type { VelumPhotoRecord } from '../../core/types/edit';
import { useI18n } from '../../i18n/I18nContext';
import { InstallAppButton } from '../install/InstallAppButton';
import { TextSizeToggle } from '../textsize/TextSizeToggle';
import { BatchActionBar } from './BatchActionBar';
import { MasonryGrid } from './MasonryGrid';

export interface LibraryViewProps {
  photos: readonly VelumPhotoRecord[];
  loading?: boolean;
  renderedThumbnails?: Readonly<Record<string, string>>;
  filterLabelById?: Readonly<Record<string, string>>;
  hasCopiedEdit: boolean;
  onImportFiles: (files: FileList | File[]) => void | Promise<void>;
  onOpenPhoto: (photoId: string) => void;
  onCopyEdit: (photoId: string) => void;
  onPasteEdit: (photoIds: string[]) => void | Promise<void>;
  onDuplicatePhotos: (photoIds: string[]) => void | Promise<void>;
  onDeletePhotos: (photoIds: string[]) => void | Promise<void>;
  onExportPhotos: (photoIds: string[]) => void | Promise<void>;
  onOpenStyleguide?: () => void;
}

const COPIED_TOAST_DURATION_MS = 1800;

function hasDraggedFiles(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) {
    return false;
  }
  return Array.from(dataTransfer.types).includes('Files');
}

export function LibraryView({
  photos,
  loading = false,
  renderedThumbnails,
  filterLabelById,
  hasCopiedEdit,
  onImportFiles,
  onOpenPhoto,
  onCopyEdit,
  onPasteEdit,
  onDuplicatePhotos,
  onDeletePhotos,
  onExportPhotos,
  onOpenStyleguide,
}: LibraryViewProps) {
  const { locale, toggleLocale, t } = useI18n();
  const [explicitSelectionMode, setExplicitSelectionMode] = useState(false);
  const [rawSelectedIds, setRawSelectedIds] = useState<Set<string>>(() => new Set());
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);

  const photoIdSet = useMemo(() => new Set(photos.map((photo) => photo.id)), [photos]);

  const selectedIds = useMemo(() => {
    if (rawSelectedIds.size === 0) {
      return rawSelectedIds;
    }
    const next = new Set<string>();
    for (const id of rawSelectedIds) {
      if (photoIdSet.has(id)) {
        next.add(id);
      }
    }
    return next;
  }, [rawSelectedIds, photoIdSet]);

  const selectedCount = selectedIds.size;
  const selectionMode = photos.length > 0 && (explicitSelectionMode || selectedCount > 0);

  const clearSelection = useCallback(() => {
    setRawSelectedIds(new Set());
    setExplicitSelectionMode(false);
  }, []);

  // Escape exits selection mode cleanly.
  useEffect(() => {
    if (!selectionMode) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        clearSelection();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectionMode, clearSelection]);

  // Safety net to clear drag overlay if drag leaves the window or focus blurs.
  useEffect(() => {
    const resetDrag = () => {
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('blur', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('blur', resetDrag);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const triggerFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (files && files.length > 0) {
        void onImportFiles(files);
      }
      event.target.value = '';
    },
    [onImportFiles],
  );

  const handleToggleSelect = useCallback((photoId: string) => {
    setRawSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) {
        next.delete(photoId);
      } else {
        next.add(photoId);
      }
      return next;
    });
  }, []);

  const handleToggleSelectionMode = useCallback(() => {
    if (selectionMode) {
      clearSelection();
    } else {
      setExplicitSelectionMode(true);
    }
  }, [selectionMode, clearSelection]);

  const handleDragEnter = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  }, []);

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!hasDraggedFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFiles(false);

      const files = event.dataTransfer.files;
      if (files && files.length > 0) {
        void onImportFiles(files);
      }
    },
    [onImportFiles],
  );

  const orderedSelectedIds = useMemo(
    () => Array.from(selectedIds),
    [selectedIds],
  );

  const handleCopy = useCallback(() => {
    const sourceId = orderedSelectedIds[0];
    if (!sourceId) {
      return;
    }
    onCopyEdit(sourceId);
    setCopiedFeedback(true);
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      setCopiedFeedback(false);
      copiedTimerRef.current = null;
    }, COPIED_TOAST_DURATION_MS);
  }, [orderedSelectedIds, onCopyEdit]);

  const handlePaste = useCallback(() => {
    if (!hasCopiedEdit || orderedSelectedIds.length === 0) {
      return;
    }
    void onPasteEdit(orderedSelectedIds);
  }, [hasCopiedEdit, orderedSelectedIds, onPasteEdit]);

  const handleExport = useCallback(() => {
    if (orderedSelectedIds.length === 0) {
      return;
    }
    void onExportPhotos(orderedSelectedIds);
  }, [orderedSelectedIds, onExportPhotos]);

  const handleDuplicate = useCallback(() => {
    if (orderedSelectedIds.length === 0) {
      return;
    }
    void onDuplicatePhotos(orderedSelectedIds);
    clearSelection();
  }, [orderedSelectedIds, onDuplicatePhotos, clearSelection]);

  const handleDelete = useCallback(() => {
    if (orderedSelectedIds.length === 0) {
      return;
    }
    void onDeletePhotos(orderedSelectedIds);
    clearSelection();
  }, [orderedSelectedIds, onDeletePhotos, clearSelection]);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="min-h-[100dvh] flex flex-col bg-[#FAFAF8] text-[#111111]"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_IMAGE_ATTRIBUTE}
        onChange={handleFileInputChange}
        aria-hidden="true"
        tabIndex={-1}
        className="sr-only"
      />

      <HeaderBar
        sticky
        className="grid-cols-[auto_1fr_auto]!"
        left={
          // With photos, the "Select" button needs the room: narrow phones show only the mark.
          photos.length > 0 ? (
            <>
              <span className="flex min-[420px]:hidden">
                <VelumLogo variant="mark" size="sm" />
              </span>
              <span className="hidden min-[420px]:flex">
                <VelumLogo variant="lockup" size="sm" />
              </span>
            </>
          ) : (
            <VelumLogo variant="lockup" size="sm" />
          )
        }
        right={
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Minimal ES/EN toggle */}
            <button
              type="button"
              onClick={toggleLocale}
              aria-label={t('lang.label')}
              className="inline-flex h-8 items-center gap-1 px-1.5 text-velum-11 font-mono tracking-[0.06em] select-none cursor-pointer text-[#595959] hover:text-[#111111] transition-colors"
            >
              <span className={locale === 'es' ? 'text-[#111111] font-medium' : undefined}>
                {t('lang.es')}
              </span>
              <span aria-hidden="true" className="text-[#E4E4E0]">
                /
              </span>
              <span className={locale === 'en' ? 'text-[#111111] font-medium' : undefined}>
                {t('lang.en')}
              </span>
            </button>

            {photos.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                active={selectionMode}
                onClick={handleToggleSelectionMode}
              >
                {selectionMode ? t('library.done') : t('library.select')}
              </Button>
            ) : null}

            <Button variant="primary" size="sm" onClick={triggerFilePicker}>
              {`+ ${t('library.import')}`}
            </Button>

            {onOpenStyleguide ? (
              <button
                type="button"
                onClick={onOpenStyleguide}
                className="inline-flex h-8 items-center px-1.5 text-velum-11 tracking-[0.04em] select-none text-[#595959] hover:text-[#111111] transition-colors cursor-pointer"
              >
                {t('nav.styleguide')}
              </button>
            ) : null}
          </div>
        }
      />

      <main className={['flex-1 flex flex-col', selectedCount > 0 ? 'pb-32' : ''].join(' ')}>
        {loading && photos.length === 0 ? (
          <div
            aria-busy="true"
            className="w-full px-3 sm:px-5 pt-4 sm:pt-5 columns-2 sm:columns-3 lg:columns-4 xl:columns-5 gap-3 sm:gap-4"
          >
            {(['4 / 5', '3 / 4', '4 / 3', '1 / 1'] as const).map((ratio, idx) => (
              <div
                key={idx}
                className="break-inside-avoid mb-3 sm:mb-4 w-full bg-[#E4E4E0]/45 border border-[#E4E4E0]"
                style={{ aspectRatio: ratio }}
              />
            ))}
          </div>
        ) : photos.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-6 py-20 text-center">
            <div className="flex flex-col items-center gap-6 max-w-xs">
              <h1
                className="text-[28px] sm:text-[32px] leading-tight font-normal tracking-[-0.015em] text-[#111111]"
                style={{
                  fontFamily: "var(--velum-font-display, 'Instrument Serif', Georgia, serif)",
                }}
              >
                {t('library.emptyTitle')}
              </h1>

              <Button variant="primary" size="lg" onClick={triggerFilePicker}>
                {t('library.emptyAction')}
              </Button>

              <p className="text-velum-11 font-mono uppercase tracking-[0.08em] text-[#595959]">
                {t('app.localBadge')}
              </p>

              <div className="flex items-center justify-center gap-2">
                <InstallAppButton />
                <TextSizeToggle />
              </div>
            </div>
          </div>
        ) : (
          <MasonryGrid
            photos={photos}
            selectedIds={selectedIds}
            selectionMode={selectionMode}
            renderedThumbnails={renderedThumbnails}
            filterLabelById={filterLabelById}
            onOpenPhoto={onOpenPhoto}
            onToggleSelect={handleToggleSelect}
          />
        )}
        {photos.length > 0 && selectedCount === 0 ? (
          <div className="flex items-center justify-center gap-2 px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <InstallAppButton />
            <TextSizeToggle />
          </div>
        ) : null}
      </main>

      <BatchActionBar
        selectedCount={selectedCount}
        hasCopiedEdit={hasCopiedEdit}
        copiedFeedback={copiedFeedback}
        onCopy={handleCopy}
        onPaste={handlePaste}
        onExport={handleExport}
        onDuplicate={handleDuplicate}
        onDelete={handleDelete}
        onDeselectAll={clearSelection}
      />

      {/* Full-window drag & drop editorial overlay */}
      {isDraggingFiles ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-0 z-50 bg-[#FAFAF8]/95 p-5 sm:p-10 flex items-center justify-center"
        >
          <div className="w-full h-full border border-dashed border-[#111111] flex items-center justify-center">
            <p
              className="text-[28px] sm:text-[36px] leading-none font-normal tracking-[-0.015em] text-[#111111]"
              style={{
                fontFamily: "var(--velum-font-display, 'Instrument Serif', Georgia, serif)",
              }}
            >
              {t('library.dropHint')}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
