import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  HeaderBar,
  TabBoxBar,
  VelumLogo,
  type TabBoxItem,
} from '../../components/ui';
import { resolveFilterLut } from '../../core/filters/catalog';
import { getPerfSnapshot, isPerfDebugEnabled, perfMonitor } from '../../core/perf/perfMonitor';
import {
  executePresetSwitchBench,
  executeSliderDragBench,
  executeStripScrollBench,
  STRESS_EDIT_DOCUMENT,
} from '../../core/perf/stressBenchmark';
import type {
  CropRect,
  EditorTab,
  VelumCustomLutRecord,
  VelumEditDocument,
  VelumPhotoRecord,
  VelumPresetRecord,
} from '../../core/types/edit';
import {
  cloneEdit,
  createDefaultEdit,
  getModifiedKeys,
  HistoryStack,
  type ModifiedToolKey,
} from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';
import { AdjustPanel } from './AdjustPanel';
import type { CropOverlayConfig } from './CropOverlay';
import { EditorCanvas, type EditorCanvasHandle } from './EditorCanvas';
import { EffectsPanel } from './EffectsPanel';
import { FiltersPanel } from './FiltersPanel';
import { FinishPanel } from './FinishPanel';

export interface EditorViewProps {
  photo: VelumPhotoRecord;
  customLuts: readonly VelumCustomLutRecord[];
  presets: readonly VelumPresetRecord[];
  favoriteFilterIds: readonly string[];
  onSaveEdit: (photoId: string, edit: VelumEditDocument) => Promise<void>;
  onClose: () => void;
  onExportPhoto: (photo: VelumPhotoRecord) => void;
  onToggleFavoriteFilter: (filterId: string) => void;
  onImportCubeFile: (parsed: {
    title: string;
    size: number;
    domainMin: [number, number, number];
    domainMax: [number, number, number];
    data: Float32Array;
  }) => Promise<VelumCustomLutRecord>;
  onImportRecipeFile: (name: string, recipeEdit: VelumEditDocument) => Promise<void>;
  onSavePreset: (name: string, edit: VelumEditDocument) => Promise<void>;
  onDuplicatePreset: (preset: VelumPresetRecord) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
  onDeleteCustomLut: (id: string) => Promise<void>;
}

const SAVE_DEBOUNCE_MS = 300;

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function EditorView({
  photo,
  customLuts,
  presets,
  favoriteFilterIds,
  onSaveEdit,
  onClose,
  onExportPhoto,
  onToggleFavoriteFilter,
  onImportCubeFile,
  onImportRecipeFile,
  onSavePreset,
  onDuplicatePreset,
  onDeletePreset,
  onDeleteCustomLut,
}: EditorViewProps) {
  const { locale, toggleLocale, t } = useI18n();
  perfMonitor.recordEditorReactRender();
  const [activeTab, setActiveTab] = useState<EditorTab>('filters');
  const [edit, setEdit] = useState<VelumEditDocument>(() => cloneEdit(photo.edit));
  const editRef = useRef(edit);
  editRef.current = edit;
  const deferredEdit = useDeferredValue(edit);
  const canvasHandleRef = useRef<EditorCanvasHandle | null>(null);
  const customLutsRef = useRef(customLuts);
  customLutsRef.current = customLuts;
  const idleSyncTimerRef = useRef<number | null>(null);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [cropEditing, setCropEditing] = useState(false);

  const historyRef = useRef<HistoryStack<VelumEditDocument>>(
    new HistoryStack<VelumEditDocument>(cloneEdit(photo.edit), {
      maxDepth: 50,
      clone: cloneEdit,
      equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    }),
  );
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ photoId: string; edit: VelumEditDocument } | null>(null);
  const onSaveEditRef = useRef(onSaveEdit);
  onSaveEditRef.current = onSaveEdit;

  const flushPendingSave = useCallback(() => {
    if (idleSyncTimerRef.current !== null) {
      window.clearTimeout(idleSyncTimerRef.current);
      idleSyncTimerRef.current = null;
    }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (pending) {
      pendingSaveRef.current = null;
      void onSaveEditRef.current(pending.photoId, pending.edit);
    }
  }, []);

  // Re-initialize edit state & history when opening a different photo.
  useEffect(() => {
    const initial = cloneEdit(photo.edit);
    editRef.current = initial;
    setEdit(initial);
    setShowingOriginal(false);
    historyRef.current.reset(initial);
    setHistoryMeta({ canUndo: false, canRedo: false });
    return () => {
      flushPendingSave();
    };
    // Only reset on photo switch, not on every saved updatedAt refresh of the same photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, flushPendingSave]);

  const schedulePersist = useCallback(
    (nextEdit: VelumEditDocument) => {
      pendingSaveRef.current = { photoId: photo.id, edit: cloneEdit(nextEdit) };
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        const pending = pendingSaveRef.current;
        if (pending) {
          pendingSaveRef.current = null;
          void onSaveEditRef.current(pending.photoId, pending.edit);
        }
      }, SAVE_DEBOUNCE_MS);
    },
    [photo.id],
  );

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: historyRef.current.canUndo,
      canRedo: historyRef.current.canRedo,
    });
  }, []);

  const handleChange = useCallback(
    (nextEdit: VelumEditDocument) => {
      editRef.current = nextEdit;
      const lut = resolveFilterLut(nextEdit.filter.id, customLutsRef.current);
      canvasHandleRef.current?.renderInteractive(nextEdit, lut);

      if (idleSyncTimerRef.current !== null) {
        window.clearTimeout(idleSyncTimerRef.current);
      }
      idleSyncTimerRef.current = window.setTimeout(() => {
        idleSyncTimerRef.current = null;
        const latest = cloneEdit(editRef.current);
        setEdit(latest);
        schedulePersist(latest);
      }, 200);
    },
    [schedulePersist],
  );

  const handleCommit = useCallback(
    (nextEdit: VelumEditDocument) => {
      if (idleSyncTimerRef.current !== null) {
        window.clearTimeout(idleSyncTimerRef.current);
        idleSyncTimerRef.current = null;
      }
      const t0 = performance.now();
      const prevEdit = editRef.current;
      const cloned = cloneEdit(nextEdit);
      editRef.current = cloned;
      setEdit(cloned);

      const lut = resolveFilterLut(cloned.filter.id, customLutsRef.current);
      const isPresetSwitch =
        cloned.filter.id !== prevEdit.filter.id ||
        cloned.effects.lightLeak.id !== prevEdit.effects.lightLeak.id ||
        cloned.effects.texture.id !== prevEdit.effects.texture.id;
      if (isPresetSwitch) {
        canvasHandleRef.current?.renderFastTransition(cloned, lut);
      } else {
        canvasHandleRef.current?.renderFull(cloned, lut);
      }

      historyRef.current.push(cloned);
      syncHistoryMeta();
      schedulePersist(cloned);
      requestAnimationFrame(() => {
        perfMonitor.recordPresetSwitchMs(performance.now() - t0);
      });
    },
    [schedulePersist, syncHistoryMeta],
  );

  const handleApplyPreset = useCallback(
    (preset: VelumPresetRecord) => handleCommit(preset.edit),
    [handleCommit],
  );

  // Register ?debug=1 benchmark hooks on window when enabled.
  useEffect(() => {
    if (!isPerfDebugEnabled() || typeof window === 'undefined') {
      return;
    }
    window.__VELUM_PERF__ = {
      applyStressEdit: () => {
        handleCommit(cloneEdit(STRESS_EDIT_DOCUMENT));
      },
      runSliderDragBench: (ticks?: number) =>
        executeSliderDragBench(() => editRef.current, handleChange, handleCommit, ticks),
      runPresetSwitchBench: (intervalMs?: number) =>
        executePresetSwitchBench(() => editRef.current, handleCommit, intervalMs),
      runStripScrollBench: (steps?: number) => executeStripScrollBench(steps),
      getSnapshot: getPerfSnapshot,
    };
    return () => {
      delete window.__VELUM_PERF__;
    };
  }, [handleChange, handleCommit]);

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.undo();
    if (!prev) {
      return;
    }
    setEdit(prev);
    syncHistoryMeta();
    schedulePersist(prev);
  }, [schedulePersist, syncHistoryMeta]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.redo();
    if (!next) {
      return;
    }
    setEdit(next);
    syncHistoryMeta();
    schedulePersist(next);
  }, [schedulePersist, syncHistoryMeta]);

  const handleResetAll = useCallback(() => {
    const clean = createDefaultEdit();
    handleCommit(clean);
  }, [handleCommit]);

  const handleClose = useCallback(() => {
    flushPendingSave();
    onClose();
  }, [flushPendingSave, onClose]);

  const handleExportCurrent = useCallback(() => {
    flushPendingSave();
    onExportPhoto({ ...photo, edit: cloneEdit(editRef.current) });
  }, [flushPendingSave, onExportPhoto, photo]);

  // Keyboard Undo / Redo shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Cmd/Ctrl+Y).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTextInputTarget(event.target)) {
        return;
      }
      if (!(event.metaKey || event.ctrlKey)) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
      } else if ((key === 'z' && event.shiftKey) || key === 'y') {
        event.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo]);

  const cropRatio = useMemo(() => {
    const aspect = edit.geometry.aspectRatio ?? 'original';
    const swaps = edit.geometry.rotation90 === 90 || edit.geometry.rotation90 === 270;
    const w = swaps ? photo.height : photo.width;
    const h = swaps ? photo.width : photo.height;
    switch (aspect) {
      case 'free':
        return null;
      case '1:1':
        return 1;
      case '4:5':
        return 4 / 5;
      case '3:2':
        return 3 / 2;
      case '16:9':
        return 16 / 9;
      default:
        return w / Math.max(1, h);
    }
  }, [edit.geometry.aspectRatio, edit.geometry.rotation90, photo.width, photo.height]);

  const cropOverlay = useMemo<CropOverlayConfig | null>(() => {
    if (!cropEditing) {
      return null;
    }
    const withCrop = (crop: CropRect): VelumEditDocument => ({
      ...editRef.current,
      geometry: { ...editRef.current.geometry, crop },
    });
    return {
      crop: edit.geometry.crop,
      ratio: cropRatio,
      onChange: (crop) => handleChange(withCrop(crop)),
      onCommit: (crop) => handleCommit(withCrop(crop)),
    };
  }, [cropEditing, edit.geometry.crop, cropRatio, handleChange, handleCommit]);

  const modified = useMemo(() => getModifiedKeys(deferredEdit), [deferredEdit]);
  const modifiedSet = useMemo<ReadonlySet<ModifiedToolKey>>(
    () => new Set(modified.tools),
    [modified.tools],
  );
  const modifiedTabSet = useMemo(() => new Set(modified.tabs), [modified.tabs]);
  const hasAnyEdits = modified.tools.length > 0;

  const activeLut = useMemo(
    () => resolveFilterLut(edit.filter.id, customLuts),
    [edit.filter.id, customLuts],
  );

  const tabs: ReadonlyArray<TabBoxItem<EditorTab>> = useMemo(
    () => [
      { id: 'filters', label: t('tab.filters'), modified: modifiedTabSet.has('filters') },
      { id: 'adjust', label: t('tab.adjust'), modified: modifiedTabSet.has('adjust') },
      { id: 'effects', label: t('tab.effects'), modified: modifiedTabSet.has('effects') },
      { id: 'finish', label: t('tab.finish'), modified: modifiedTabSet.has('finish') },
    ],
    [t, modifiedTabSet],
  );

  const renderPanelContent = () => {
    switch (activeTab) {
      case 'filters':
        return (
          <FiltersPanel
            photo={photo}
            edit={edit}
            customLuts={customLuts}
            presets={presets}
            favoriteFilterIds={favoriteFilterIds}
            onChange={handleChange}
            onCommit={handleCommit}
            onToggleFavorite={onToggleFavoriteFilter}
            onImportCubeFile={onImportCubeFile}
            onImportRecipeFile={onImportRecipeFile}
            onSavePreset={onSavePreset}
            onApplyPreset={handleApplyPreset}
            onDuplicatePreset={onDuplicatePreset}
            onDeletePreset={onDeletePreset}
            onDeleteCustomLut={onDeleteCustomLut}
          />
        );
      case 'adjust':
        return (
          <AdjustPanel
            photo={photo}
            edit={edit}
            modifiedTools={modifiedSet}
            onChange={handleChange}
            onCommit={handleCommit}
            onCropEditingChange={setCropEditing}
          />
        );
      case 'effects':
        return (
          <EffectsPanel
            edit={edit}
            modifiedTools={modifiedSet}
            onChange={handleChange}
            onCommit={handleCommit}
          />
        );
      case 'finish':
        return (
          <FinishPanel
            edit={edit}
            modifiedTools={modifiedSet}
            onChange={handleChange}
            onCommit={handleCommit}
          />
        );
    }
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-[#FAFAF8] text-[#111111] overflow-hidden">
      {/* Mobile Header (< lg) */}
      <HeaderBar
        className="lg:hidden shrink-0"
        left={
          <button
            type="button"
            onClick={handleClose}
            className="text-velum-11 uppercase tracking-[0.06em] underline underline-offset-4 text-[#111111] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
            style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
          >
            {t('editor.close')}
          </button>
        }
        center={<VelumLogo variant="wordmark" size="sm" />}
        right={
          <button
            type="button"
            onClick={handleExportCurrent}
            className="text-velum-11 uppercase tracking-[0.06em] underline underline-offset-4 text-[#111111] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
            style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
          >
            {t('editor.export')}
          </button>
        }
      />

      {/* Desktop Header (>= lg) */}
      <HeaderBar
        className="hidden lg:grid shrink-0"
        left={
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={handleClose}>
              ← {t('nav.library')}
            </Button>
            <VelumLogo variant="wordmark" size="sm" />
          </div>
        }
        center={
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleUndo}
              disabled={!historyMeta.canUndo}
              aria-label={t('editor.undo')}
            >
              {t('editor.undo')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRedo}
              disabled={!historyMeta.canRedo}
              aria-label={t('editor.redo')}
            >
              {t('editor.redo')}
            </Button>
            {hasAnyEdits ? (
              <Button variant="ghost" size="sm" onClick={handleResetAll}>
                {t('editor.reset')}
              </Button>
            ) : null}
          </div>
        }
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              aria-label={t('lang.label')}
              className="h-8 px-2 text-velum-11 uppercase tracking-[0.06em] border border-transparent hover:border-[#111111] text-[#111111] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
              style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
            >
              {locale === 'es' ? 'ES' : 'EN'}
            </button>
            <Button
              variant="primary"
              size="sm"
              className="uppercase tracking-[0.06em] text-velum-10"
              onClick={handleExportCurrent}
            >
              {t('editor.export')}
            </Button>
          </div>
        }
      />

      {/* Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[1fr_340px]">
        <EditorCanvas
          ref={canvasHandleRef}
          photo={photo}
          edit={edit}
          lut={activeLut}
          showingOriginal={showingOriginal}
          onShowingOriginalChange={setShowingOriginal}
          cropOverlay={cropOverlay}
        />

        {/* Controls Panel (Bottom dock on mobile, fixed 340px right sidebar on desktop) */}
        <aside className="shrink-0 lg:h-full lg:min-h-0 bg-[#FFFFFF] border-t lg:border-t-0 lg:border-l border-[#E4E4E0] flex flex-col pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:p-0">
          <div className="px-4 pt-3 pb-2.5 border-b border-[#E4E4E0] flex items-center justify-between gap-2">
            <TabBoxBar
              ariaLabel={t('nav.editor')}
              tabs={tabs}
              activeId={activeTab}
              onChange={setActiveTab}
              className="flex-1"
            />
          </div>

          <div className="px-4 py-3 overflow-y-auto h-[32dvh] lg:h-auto lg:flex-1">
            {renderPanelContent()}
          </div>
        </aside>
      </div>
    </div>
  );
}
