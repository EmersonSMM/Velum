import { memo, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Button, HairlineSlider } from '../../components/ui';
import { triggerBlobDownload } from '../../core/export/exportService';
import {
  BUILTIN_FILTERS,
  resolveFilterLut,
  type FilterCategory,
} from '../../core/filters/catalog';
import {
  CURATED_LOOKS,
  encodeRecipeShareHash,
  type CuratedLookDefinition,
} from '../../core/filters/curatedLooks';
import { parseCubeLut } from '../../core/lut/cubeParser';
import { perfMonitor } from '../../core/perf/perfMonitor';
import { Canvas2DPipelineRenderer } from '../../core/pipeline/canvas2dRenderer';
import type { LutPayload } from '../../core/pipeline/types';
import {
  type VelumCustomLutRecord,
  type VelumEditDocument,
  type VelumPhotoRecord,
  type VelumPresetRecord,
} from '../../core/types/edit';
import {
  cloneEdit,
  createDefaultEdit,
  parseVelumRecipe,
  serializeVelumRecipe,
} from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';

export interface FiltersPanelProps {
  photo: VelumPhotoRecord;
  edit: VelumEditDocument;
  customLuts: readonly VelumCustomLutRecord[];
  presets: readonly VelumPresetRecord[];
  favoriteFilterIds: readonly string[];
  onChange: (nextEdit: VelumEditDocument) => void;
  onCommit: (nextEdit: VelumEditDocument) => void;
  onToggleFavorite: (filterId: string) => void;
  onImportCubeFile: (parsed: {
    title: string;
    size: number;
    domainMin: [number, number, number];
    domainMax: [number, number, number];
    data: Float32Array;
  }) => Promise<VelumCustomLutRecord>;
  onImportRecipeFile: (name: string, recipeEdit: VelumEditDocument) => Promise<void>;
  onSavePreset: (name: string, edit: VelumEditDocument) => Promise<void>;
  onApplyPreset: (preset: VelumPresetRecord) => void;
  onDuplicatePreset: (preset: VelumPresetRecord) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
  onDeleteCustomLut: (id: string) => Promise<void>;
}

const THUMB_MAX_DIM = 112;

export const FiltersPanel = memo(function FiltersPanel({
  photo,
  edit,
  customLuts,
  presets,
  favoriteFilterIds,
  onChange,
  onCommit,
  onToggleFavorite,
  onImportCubeFile,
  onImportRecipeFile,
  onSavePreset,
  onApplyPreset,
  onDuplicatePreset,
  onDeletePreset,
  onDeleteCustomLut,
}: FiltersPanelProps) {
  const { locale, t } = useI18n();
  const [category, setCategory] = useState<FilterCategory>('all');
  const [activeLookId, setActiveLookId] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [presetDraftName, setPresetDraftName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedPresetId, setCopiedPresetId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const favoriteSet = useMemo(() => new Set(favoriteFilterIds), [favoriteFilterIds]);

  const categories: ReadonlyArray<{ id: FilterCategory; label: string }> = [
    { id: 'all', label: t('filter.all') },
    { id: 'looks', label: t('filter.looks') },
    { id: 'favorites', label: t('filter.favorites') },
    { id: 'film', label: t('filter.film') },
    { id: 'bw', label: t('filter.bw') },
    { id: 'vintage', label: t('filter.vintage') },
    { id: 'moody', label: t('filter.moody') },
    { id: 'warm', label: t('filter.warm') },
    { id: 'cool', label: t('filter.cool') },
    { id: 'custom', label: t('filter.custom') },
  ];

  // Generate crisp live thumbnails from the current photo's preview image.
  useEffect(() => {
    let cancelled = false;
    setThumbnails({});
    perfMonitor.recordThumbRebuild();

    const generateThumbnails = async () => {
      if (typeof document === 'undefined') {
        return;
      }

      let bitmap: ImageBitmap | null = null;
      let fallbackImg: HTMLImageElement | null = null;
      let fallbackUrl: string | null = null;

      try {
        let source: ImageBitmap | HTMLImageElement;
        let width: number;
        let height: number;

        if (typeof createImageBitmap === 'function') {
          bitmap = await createImageBitmap(photo.previewBlob);
          source = bitmap;
          width = bitmap.width;
          height = bitmap.height;
        } else {
          fallbackUrl = URL.createObjectURL(photo.previewBlob);
          fallbackImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Thumbnail decode failed'));
            img.src = fallbackUrl!;
          });
          source = fallbackImg;
          width = fallbackImg.naturalWidth || fallbackImg.width;
          height = fallbackImg.naturalHeight || fallbackImg.height;
        }

        const scale = Math.min(1, THUMB_MAX_DIM / Math.max(width, height));
        const thumbW = Math.max(1, Math.round(width * scale));
        const thumbH = Math.max(1, Math.round(height * scale));
        const scratch = document.createElement('canvas');
        scratch.width = thumbW;
        scratch.height = thumbH;
        const sCtx = scratch.getContext('2d');
        if (!sCtx) {
          return;
        }
        sCtx.drawImage(source, 0, 0, thumbW, thumbH);

        const renderer = new Canvas2DPipelineRenderer();
        const baseline = createDefaultEdit();
        const resultCanvas = document.createElement('canvas');

        try {
          const items: Array<{
            key: string;
            lut: LutPayload | null;
            thumbEdit: VelumEditDocument;
            bypass?: boolean;
          }> = [
            { key: '__original__', lut: null, thumbEdit: baseline, bypass: true },
            ...BUILTIN_FILTERS.map((f) => {
              const e = createDefaultEdit();
              e.filter = { id: f.id, intensity: 1 };
              return { key: f.id, lut: f.getLut(), thumbEdit: e };
            }),
            ...CURATED_LOOKS.map((look) => ({
              key: look.id,
              lut: resolveFilterLut(look.edit.filter.id, customLuts),
              thumbEdit: {
                ...look.edit,
                // Keep thumbnails clean & readable without frame border shrinking them.
                finish: { ...look.edit.finish, frame: { id: null, margin: 0, rotation90: 0 as const } },
              },
            })),
            ...customLuts.map((lut) => {
              const e = createDefaultEdit();
              e.filter = { id: lut.id, intensity: 1 };
              return {
                key: lut.id,
                lut: resolveFilterLut(lut.id, customLuts),
                thumbEdit: e,
              };
            }),
          ];

          const nextMap: Record<string, string> = {};
          perfMonitor.recordThumbQueue(items.length);
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (cancelled) {
              perfMonitor.recordThumbQueue(0);
              return;
            }
            perfMonitor.recordThumbCacheAccess(false);
            const output = await renderer.render({
              source: scratch,
              sourceWidth: thumbW,
              sourceHeight: thumbH,
              edit: item.thumbEdit,
              mode: 'thumbnail',
              maxDimension: THUMB_MAX_DIM,
              lut: item.lut,
              grainSeed: photo.id,
              bypassEdits: item.bypass,
            });

            if (output.bitmap) {
              resultCanvas.width = output.width;
              resultCanvas.height = output.height;
              const rCtx = resultCanvas.getContext('2d');
              if (rCtx) {
                rCtx.clearRect(0, 0, output.width, output.height);
                rCtx.drawImage(output.bitmap, 0, 0);
                nextMap[item.key] = resultCanvas.toDataURL('image/jpeg', 0.82);
              }
              output.bitmap.close();
            }

            perfMonitor.recordThumbQueue(items.length - i - 1);

            // Publish progressively in small batches so mobile UI renders thumbnails immediately.
            if ((i + 1) % 10 === 0 && !cancelled) {
              setThumbnails({ ...nextMap });
            }
          }

          if (!cancelled) {
            perfMonitor.recordThumbQueue(0);
            setThumbnails(nextMap);
          }
        } finally {
          renderer.dispose();
        }
      } catch {
        // Ignore thumbnail generation error in headless/unsupported environments.
      } finally {
        bitmap?.close();
        if (fallbackUrl) {
          URL.revokeObjectURL(fallbackUrl);
        }
      }
    };

    void generateThumbnails();
    return () => {
      cancelled = true;
      perfMonitor.recordThumbQueue(0);
    };
  }, [photo.id, photo.previewBlob, customLuts]);

  const handleSelectFilter = (filterId: string | null) => {
    setActiveLookId(null);
    const nextEdit: VelumEditDocument = {
      ...edit,
      filter: {
        id: filterId,
        intensity: filterId === null ? 1 : edit.filter.id === filterId ? edit.filter.intensity : 1,
      },
    };
    onCommit(nextEdit);
  };

  const handleSelectLook = (look: CuratedLookDefinition) => {
    setActiveLookId(look.id);
    const nextEdit = cloneEdit(look.edit);
    // Preserve non-destructive user crop/rotation when trying a 1-tap Look!
    nextEdit.geometry = { ...edit.geometry };
    onCommit(nextEdit);
  };

  const handleIntensityChange = (pct: number) => {
    onChange({
      ...edit,
      filter: {
        ...edit.filter,
        intensity: pct / 100,
      },
    });
  };

  const handleIntensityCommit = (pct: number) => {
    onCommit({
      ...edit,
      filter: {
        ...edit.filter,
        intensity: pct / 100,
      },
    });
  };

  const handleFileImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setImportError(null);
    const lowerName = file.name.toLowerCase();

    try {
      const text = await file.text();
      if (lowerName.endsWith('.cube')) {
        const stem = file.name.replace(/\.cube$/i, '').trim() || 'LUT';
        const parsed = parseCubeLut(text, stem);
        const created = await onImportCubeFile({
          title: parsed.title,
          size: parsed.size,
          domainMin: parsed.domainMin,
          domainMax: parsed.domainMax,
          data: parsed.data,
        });
        setActiveLookId(null);
        onCommit({
          ...edit,
          filter: { id: created.id, intensity: 1 },
        });
        setCategory('custom');
        return;
      }

      if (lowerName.endsWith('.json')) {
        const parsed = parseVelumRecipe(text);
        if (!parsed.ok) {
          setImportError(`${t('filter.importError')}: ${parsed.error.message}`);
          return;
        }
        await onImportRecipeFile(parsed.recipe.name, parsed.recipe.edit);
        setActiveLookId(null);
        onCommit(parsed.recipe.edit);
        setCategory('custom');
        return;
      }

      setImportError(t('filter.importError'));
    } catch (error) {
      setImportError(
        error instanceof Error ? `${t('filter.importError')}: ${error.message}` : t('filter.importError'),
      );
    }
  };

  const handleSavePresetSubmit = async () => {
    const trimmed = presetDraftName.trim();
    if (!trimmed) {
      return;
    }
    await onSavePreset(trimmed, edit);
    setPresetDraftName('');
    setShowSaveInput(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const handleCopyShareLink = async (preset: VelumPresetRecord) => {
    const hash = encodeRecipeShareHash(preset.name, preset.edit);
    const url =
      typeof window !== 'undefined' ? `${window.location.origin}/${hash}` : hash;
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedPresetId(preset.id);
      window.setTimeout(() => {
        setCopiedPresetId((curr) => (curr === preset.id ? null : curr));
      }, 1800);
    } catch {
      // Fallback if clipboard unavailable in insecure HTTP context on mobile
      window.location.hash = hash;
      setCopiedPresetId(preset.id);
      window.setTimeout(() => {
        setCopiedPresetId((curr) => (curr === preset.id ? null : curr));
      }, 1800);
    }
  };

  const visibleBuiltinFilters = useMemo(() => {
    if (category === 'looks' || category === 'custom') {
      return [];
    }
    if (category === 'all') {
      return BUILTIN_FILTERS;
    }
    if (category === 'favorites') {
      return BUILTIN_FILTERS.filter((item) => favoriteSet.has(item.id));
    }
    return BUILTIN_FILTERS.filter((item) => item.category === category);
  }, [category, favoriteSet]);

  const visibleCustomLuts = useMemo(() => {
    if (category === 'all' || category === 'custom') {
      return customLuts;
    }
    if (category === 'favorites') {
      return customLuts.filter((lut) => favoriteSet.has(lut.id));
    }
    return [];
  }, [category, customLuts, favoriteSet]);

  const visibleLooks = useMemo(() => {
    if (category === 'looks') {
      return CURATED_LOOKS;
    }
    return [];
  }, [category]);

  const showOriginalTile =
    category === 'all' || category === 'looks' || (category !== 'custom' && category !== 'favorites');

  return (
    <div className="space-y-4">
      {/* Category filter strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {categories.map((cat) => {
          const isActive = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={[
                'h-7 px-2.5 shrink-0 border border-[#111111] text-[10px] uppercase tracking-[0.06em] transition-colors cursor-pointer rounded-none select-none',
                'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2',
                isActive
                  ? 'bg-[#D8FF1F] text-[#111111] font-medium'
                  : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#FAFAF8]',
              ].join(' ')}
              style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Filter & 1-Tap Look thumbnails */}
      {(showOriginalTile ||
        visibleLooks.length > 0 ||
        visibleBuiltinFilters.length > 0 ||
        visibleCustomLuts.length > 0) && (
        <div
          data-velum-preset-strip="true"
          className="flex lg:grid lg:grid-cols-3 gap-2.5 overflow-x-auto lg:overflow-visible pb-1"
        >
          {showOriginalTile ? (
            <FilterTile
              label={t('filter.none')}
              thumbUrl={thumbnails['__original__']}
              active={edit.filter.id === null && activeLookId === null}
              favorite={false}
              canFavorite={false}
              onSelect={() => {
                setActiveLookId(null);
                onCommit(createDefaultEdit());
              }}
            />
          ) : null}

          {visibleLooks.map((look) => (
            <FilterTile
              key={look.id}
              label={locale === 'es' ? look.labelEs : look.labelEn}
              tag={locale === 'es' ? look.tagEs : look.tagEn}
              thumbUrl={thumbnails[look.id]}
              active={activeLookId === look.id}
              favorite={false}
              canFavorite={false}
              onSelect={() => handleSelectLook(look)}
            />
          ))}

          {visibleBuiltinFilters.map((item) => (
            <FilterTile
              key={item.id}
              label={locale === 'es' ? item.labelEs : item.labelEn}
              thumbUrl={thumbnails[item.id]}
              active={activeLookId === null && edit.filter.id === item.id}
              favorite={favoriteSet.has(item.id)}
              canFavorite
              favoriteAriaLabel={t('filter.favorite')}
              onSelect={() => handleSelectFilter(item.id)}
              onToggleFavorite={() => onToggleFavorite(item.id)}
            />
          ))}

          {visibleCustomLuts.map((lut) => (
            <FilterTile
              key={lut.id}
              label={lut.title}
              thumbUrl={thumbnails[lut.id]}
              active={activeLookId === null && edit.filter.id === lut.id}
              favorite={favoriteSet.has(lut.id)}
              canFavorite
              favoriteAriaLabel={t('filter.favorite')}
              onSelect={() => handleSelectFilter(lut.id)}
              onToggleFavorite={() => onToggleFavorite(lut.id)}
            />
          ))}
        </div>
      )}

      {/* Active filter intensity */}
      {edit.filter.id !== null ? (
        <div className="pt-1 border-t border-[#E4E4E0]">
          <HairlineSlider
            label={t('filter.intensity')}
            value={Math.round(edit.filter.intensity * 100)}
            min={0}
            max={100}
            defaultValue={100}
            formatValue={(val) => `${Math.round(val)}%`}
            onChange={handleIntensityChange}
            onCommit={handleIntensityCommit}
          />
        </div>
      ) : null}

      {/* Custom LUTs & Saved Presets management */}
      {category === 'custom' ? (
        <div className="space-y-4 pt-2 border-t border-[#E4E4E0]">
          {customLuts.length > 0 ? (
            <div className="space-y-1.5">
              <p
                className="text-[10px] uppercase tracking-[0.06em] text-[#595959]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('filter.customLuts')}
              </p>
              <div className="divide-y divide-[#E4E4E0] border border-[#E4E4E0] bg-[#FFFFFF]">
                {customLuts.map((lut) => (
                  <div key={lut.id} className="flex items-center justify-between px-2.5 py-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectFilter(lut.id)}
                      className="text-xs text-left text-[#111111] truncate flex-1 cursor-pointer hover:underline"
                    >
                      {lut.title} ({lut.size}³)
                    </button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[10px] uppercase"
                      onClick={() => void onDeleteCustomLut(lut.id)}
                    >
                      {t('filter.delete')}
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <p
              className="text-[10px] uppercase tracking-[0.06em] text-[#595959]"
              style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
            >
              {t('filter.presets')}
            </p>
            {presets.length === 0 && customLuts.length === 0 ? (
              <p className="text-xs text-[#595959] py-2">{t('filter.emptyCustom')}</p>
            ) : (
              <div className="divide-y divide-[#E4E4E0] border border-[#E4E4E0] bg-[#FFFFFF]">
                {presets.map((preset) => (
                  <div key={preset.id} className="px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveLookId(null);
                          onApplyPreset(preset);
                        }}
                        className="text-xs font-medium text-left text-[#111111] truncate flex-1 cursor-pointer hover:underline"
                      >
                        {preset.name}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-6 px-2 text-[10px] uppercase"
                        onClick={() => void handleCopyShareLink(preset)}
                      >
                        {copiedPresetId === preset.id ? t('filter.linkCopied') : t('filter.copyLink')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-6 px-2 text-[10px] uppercase"
                        onClick={() => void onDuplicatePreset(preset)}
                      >
                        {t('filter.duplicate')}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-6 px-2 text-[10px] uppercase"
                        onClick={() => {
                          const json = serializeVelumRecipe(preset.edit, {
                            name: preset.name,
                            createdAt: preset.createdAt,
                          });
                          const slug =
                            preset.name
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/gi, '-')
                              .replace(/^-|-$/g, '') || 'velum-style';
                          triggerBlobDownload(
                            new Blob([json], { type: 'application/json' }),
                            `${slug}.velum.json`,
                          );
                        }}
                      >
                        {t('filter.exportJson')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[10px] uppercase"
                        onClick={() => void onDeletePreset(preset.id)}
                      >
                        {t('filter.delete')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Minimalist Save & Import toolbar */}
      <div className="pt-2 border-t border-[#E4E4E0] space-y-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".cube,.json,.velum.json,application/json"
          className="sr-only"
          onChange={(event) => void handleFileImport(event)}
        />

        {showSaveInput ? (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={presetDraftName}
              onChange={(event) => setPresetDraftName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSavePresetSubmit();
                } else if (event.key === 'Escape') {
                  setShowSaveInput(false);
                }
              }}
              placeholder={t('filter.presetName')}
              className="flex-1 h-8 px-2.5 text-xs bg-[#FFFFFF] border border-[#111111] text-[#111111] rounded-none focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-1"
              autoFocus
            />
            <Button
              variant="accent"
              size="sm"
              onClick={() => void handleSavePresetSubmit()}
              disabled={presetDraftName.trim().length === 0}
            >
              {t('editor.save')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setShowSaveInput(false)}>
              ×
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              className="uppercase text-[10px] tracking-[0.06em]"
              onClick={() => setShowSaveInput(true)}
            >
              {savedNotice ? t('filter.saved') : t('filter.savePreset')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="uppercase text-[10px] tracking-[0.06em]"
              onClick={() => fileInputRef.current?.click()}
            >
              {t('filter.importFile')}
            </Button>
          </div>
        )}

        {importError ? (
          <p className="text-[11px] text-[#111111] border border-[#111111] bg-[#FAFAF8] px-2.5 py-1.5">
            {importError}
          </p>
        ) : null}
      </div>
    </div>
  );
});

interface FilterTileProps {
  label: string;
  tag?: string;
  thumbUrl?: string;
  active: boolean;
  favorite: boolean;
  canFavorite: boolean;
  favoriteAriaLabel?: string;
  onSelect: () => void;
  onToggleFavorite?: () => void;
}

function FilterTile({
  label,
  tag,
  thumbUrl,
  active,
  favorite,
  canFavorite,
  favoriteAriaLabel,
  onSelect,
  onToggleFavorite,
}: FilterTileProps) {
  return (
    <div className="relative shrink-0 w-[78px] lg:w-auto flex flex-col gap-1">
      <div
        className={[
          'relative aspect-[4/5] w-full bg-[#E4E4E0]/40 overflow-hidden',
          active
            ? 'border border-[#111111] outline outline-2 outline-[#D8FF1F] -outline-offset-3'
            : 'border border-[#E4E4E0] hover:border-[#111111]',
        ].join(' ')}
      >
        <button
          type="button"
          onClick={onSelect}
          className="block w-full h-full cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-1"
          aria-pressed={active}
        >
          {thumbUrl ? (
            <img src={thumbUrl} alt={label} className="w-full h-full object-cover block" />
          ) : (
            <span className="block w-full h-full bg-[#F2F1EC]" />
          )}
        </button>

        {tag ? (
          <span
            className="pointer-events-none absolute bottom-1 left-1 px-1 py-0.5 text-[8px] uppercase tracking-[0.05em] bg-[#FFFFFF]/90 text-[#111111] border border-[#111111]"
            style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
          >
            {tag}
          </span>
        ) : null}

        {canFavorite && onToggleFavorite ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite();
            }}
            aria-label={favoriteAriaLabel}
            aria-pressed={favorite}
            className={[
              'absolute top-1 right-1 w-5 h-5 flex items-center justify-center border cursor-pointer transition-colors',
              favorite
                ? 'bg-[#D8FF1F] text-[#111111] border-[#111111]'
                : 'bg-[#FFFFFF]/85 text-[#111111] border-[#111111]/40 hover:border-[#111111]',
            ].join(' ')}
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M6 1.2L7.45 4.15L10.7 4.62L8.35 6.91L8.9 10.15L6 8.62L3.1 10.15L3.65 6.91L1.3 4.62L4.55 4.15L6 1.2Z"
                fill={favorite ? '#111111' : 'none'}
                stroke="#111111"
                strokeWidth="1.1"
              />
            </svg>
          </button>
        ) : null}
      </div>

      <span
        className={[
          'text-[10px] uppercase tracking-[0.04em] truncate text-center',
          active ? 'text-[#111111] font-medium' : 'text-[#595959]',
        ].join(' ')}
        style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
      >
        {label}
      </span>
    </div>
  );
}
