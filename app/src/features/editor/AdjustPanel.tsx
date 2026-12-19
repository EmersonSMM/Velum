import { memo, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  HairlineSlider,
  SegmentedStrip,
  SheetConfirmBar,
} from '../../components/ui';
import { normalizeRotation90 } from '../../core/pipeline/geometry';
import type {
  AspectRatioPreset,
  CropRect,
  VelumEditDocument,
  VelumPhotoRecord,
} from '../../core/types/edit';
import { cloneEdit, type ModifiedToolKey } from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';

export interface AdjustPanelProps {
  photo: VelumPhotoRecord;
  edit: VelumEditDocument;
  modifiedTools: ReadonlySet<ModifiedToolKey>;
  onChange: (nextEdit: VelumEditDocument) => void;
  onCommit: (nextEdit: VelumEditDocument) => void;
  /** Tells the editor to show the full image with a crop frame while the crop tool is in use. */
  onCropEditingChange?: (editing: boolean) => void;
}

type AdjustToolId =
  | 'exposure'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'warmth'
  | 'saturation'
  | 'sharpen'
  | 'vignette'
  | 'crop';

function computeCenteredAspectCrop(
  preset: AspectRatioPreset,
  rotatedWidth: number,
  rotatedHeight: number,
): CropRect {
  if (preset === 'original' || preset === 'free') {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  const ratioMap: Record<Exclude<AspectRatioPreset, 'original' | 'free'>, number> = {
    '1:1': 1,
    '4:5': 4 / 5,
    '3:2': 3 / 2,
    '16:9': 16 / 9,
  };
  const targetRatio = ratioMap[preset];
  const currentRatio = rotatedWidth / Math.max(1, rotatedHeight);

  if (Math.abs(currentRatio - targetRatio) < 1e-3) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  if (currentRatio > targetRatio) {
    const w = targetRatio / currentRatio;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }

  const h = currentRatio / targetRatio;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

function ToolIcon({ id }: { id: AdjustToolId }) {
  switch (id) {
    case 'exposure':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4.5" stroke="#111111" strokeWidth="1.25" />
          <path
            d="M12 2.5V5M12 19V21.5M2.5 12H5M19 12H21.5M5.3 5.3L7.1 7.1M16.9 16.9L18.7 18.7M18.7 5.3L16.9 7.1M7.1 16.9L5.3 18.7"
            stroke="#111111"
            strokeWidth="1.25"
          />
        </svg>
      );
    case 'contrast':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#111111" strokeWidth="1.25" />
          <path d="M12 4A8 8 0 0 1 12 20V4Z" fill="#111111" />
        </svg>
      );
    case 'highlights':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#111111" strokeWidth="1.25" />
          <path d="M6.5 9.5H17.5M8 6.5H16" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'shadows':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#111111" strokeWidth="1.25" />
          <path d="M6.5 14.5H17.5M8 17.5H16" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'warmth':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 4V15.5M12 4C10.9 4 10 4.9 10 6V14.2A3.5 3.5 0 1 0 14 14.2V6C14 4.9 13.1 4 12 4Z"
            stroke="#111111"
            strokeWidth="1.25"
          />
        </svg>
      );
    case 'saturation':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 4.5C12 4.5 6.5 11.2 6.5 14.8A5.5 5.5 0 0 0 17.5 14.8C17.5 11.2 12 4.5 12 4.5Z"
            stroke="#111111"
            strokeWidth="1.25"
          />
        </svg>
      );
    case 'sharpen':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 4.5L19.5 18.5H4.5L12 4.5Z" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'vignette':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="5" width="16" height="14" stroke="#111111" strokeWidth="1.25" />
          <ellipse cx="12" cy="12" rx="5.5" ry="4" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'crop':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M7 3.5V17H20.5M3.5 7H17V20.5"
            stroke="#111111"
            strokeWidth="1.25"
          />
        </svg>
      );
  }
}

export const AdjustPanel = memo(function AdjustPanel({
  photo,
  edit,
  modifiedTools,
  onChange,
  onCommit,
  onCropEditingChange,
}: AdjustPanelProps) {
  const { t } = useI18n();
  const [mobileTool, setMobileTool] = useState<AdjustToolId | null>(null);
  const [desktopCropEditing, setDesktopCropEditing] = useState(false);
  const cropEditing = mobileTool === 'crop' || desktopCropEditing;

  useEffect(() => {
    onCropEditingChange?.(cropEditing);
  }, [cropEditing, onCropEditingChange]);
  useEffect(() => () => onCropEditingChange?.(false), [onCropEditingChange]);
  const [mobileSnapshot, setMobileSnapshot] = useState<VelumEditDocument | null>(null);

  const tools: ReadonlyArray<{ id: AdjustToolId; label: string; modified: boolean }> = [
    { id: 'exposure', label: t('adjust.exposure'), modified: modifiedTools.has('exposure') },
    { id: 'contrast', label: t('adjust.contrast'), modified: modifiedTools.has('contrast') },
    { id: 'highlights', label: t('adjust.highlights'), modified: modifiedTools.has('highlights') },
    { id: 'shadows', label: t('adjust.shadows'), modified: modifiedTools.has('shadows') },
    { id: 'warmth', label: t('adjust.warmth'), modified: modifiedTools.has('warmth') },
    { id: 'saturation', label: t('adjust.saturation'), modified: modifiedTools.has('saturation') },
    { id: 'sharpen', label: t('adjust.sharpness'), modified: modifiedTools.has('sharpen') },
    { id: 'vignette', label: t('adjust.vignette'), modified: modifiedTools.has('vignette') },
    { id: 'crop', label: t('adjust.crop'), modified: modifiedTools.has('crop') },
  ];

  const updateAdjustField = (
    field: keyof Omit<VelumEditDocument['adjust'], 'extensions'>,
    value: number,
    commit: boolean,
  ) => {
    const nextEdit: VelumEditDocument = {
      ...edit,
      adjust: {
        ...edit.adjust,
        [field]: value,
      },
    };
    if (commit) {
      onCommit(nextEdit);
    } else {
      onChange(nextEdit);
    }
  };

  const swapsAxes = edit.geometry.rotation90 === 90 || edit.geometry.rotation90 === 270;
  const rotatedW = swapsAxes ? photo.height : photo.width;
  const rotatedH = swapsAxes ? photo.width : photo.height;

  const aspectOptions: ReadonlyArray<{ value: AspectRatioPreset; label: string }> = [
    { value: 'original', label: t('crop.original') },
    { value: 'free', label: t('crop.free') },
    { value: '1:1', label: '1:1' },
    { value: '4:5', label: '4:5' },
    { value: '3:2', label: '3:2' },
    { value: '16:9', label: '16:9' },
  ];

  const handleAspectChange = (preset: AspectRatioPreset) => {
    // "Free" keeps the current frame and just unlocks its proportions.
    const nextCrop =
      preset === 'free' ? edit.geometry.crop : computeCenteredAspectCrop(preset, rotatedW, rotatedH);
    onCommit({
      ...edit,
      geometry: {
        ...edit.geometry,
        aspectRatio: preset,
        crop: nextCrop,
      },
    });
  };

  const handleRotate90 = () => {
    const nextRot = normalizeRotation90(edit.geometry.rotation90 + 90);
    const nextSwaps = nextRot === 90 || nextRot === 270;
    const nextW = nextSwaps ? photo.height : photo.width;
    const nextH = nextSwaps ? photo.width : photo.height;
    const activeAspect = edit.geometry.aspectRatio ?? 'original';
    onCommit({
      ...edit,
      geometry: {
        ...edit.geometry,
        rotation90: nextRot,
        crop: computeCenteredAspectCrop(activeAspect, nextW, nextH),
      },
    });
  };

  const handleFlipH = () => {
    onCommit({
      ...edit,
      geometry: {
        ...edit.geometry,
        flipH: !edit.geometry.flipH,
      },
    });
  };

  const handleResetGeometry = () => {
    onCommit({
      ...edit,
      geometry: {
        crop: { x: 0, y: 0, w: 1, h: 1 },
        rotation90: 0,
        straighten: 0,
        flipH: false,
        flipV: false,
        aspectRatio: 'original',
      },
    });
  };

  const renderCropControls = (): ReactNode => (
    <div className="space-y-3 pt-1">
      {mobileTool !== 'crop' ? (
        <Button
          variant={desktopCropEditing ? 'primary' : 'secondary'}
          size="sm"
          className="w-full uppercase text-velum-10 tracking-[0.06em]"
          onClick={() => setDesktopCropEditing((v) => !v)}
        >
          {desktopCropEditing ? t('crop.done') : t('crop.edit')}
        </Button>
      ) : null}
      <div className="overflow-x-auto">
        <SegmentedStrip
          ariaLabel={t('adjust.crop')}
          size="sm"
          value={edit.geometry.aspectRatio ?? 'original'}
          onChange={handleAspectChange}
          options={aspectOptions}
        />
      </div>

      <HairlineSlider
        label={t('crop.straighten')}
        value={edit.geometry.straighten}
        min={-45}
        max={45}
        step={1}
        defaultValue={0}
        formatValue={(val) => `${val > 0 ? '+' : ''}${Math.round(val)}°`}
        onChange={(val) =>
          onChange({ ...edit, geometry: { ...edit.geometry, straighten: val } })
        }
        onCommit={(val) =>
          onCommit({ ...edit, geometry: { ...edit.geometry, straighten: val } })
        }
      />

      <div className="flex items-center gap-2 flex-wrap">
        <Button
          variant="secondary"
          size="sm"
          className="uppercase text-velum-10 tracking-[0.06em]"
          onClick={handleRotate90}
        >
          {t('crop.rotate')} 90°
        </Button>
        <Button
          variant="secondary"
          size="sm"
          active={edit.geometry.flipH}
          className="uppercase text-velum-10 tracking-[0.06em]"
          onClick={handleFlipH}
        >
          {t('crop.flip')}
        </Button>
        {modifiedTools.has('crop') ? (
          <Button
            variant="ghost"
            size="sm"
            className="uppercase text-velum-10 tracking-[0.06em]"
            onClick={handleResetGeometry}
          >
            {t('crop.reset')}
          </Button>
        ) : null}
      </div>
    </div>
  );

  const renderToolControl = (id: AdjustToolId, showModifiedDot: boolean): ReactNode => {
    const dot = showModifiedDot ? (
      <span
        className="inline-block w-1.5 h-1.5 rounded-full bg-[#C3AEFF] border border-[#111111] shrink-0"
        aria-hidden="true"
      />
    ) : null;

    switch (id) {
      case 'exposure':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.exposure')}
              value={edit.adjust.exposure}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('exposure', v, false)}
              onCommit={(v) => updateAdjustField('exposure', v, true)}
            />
          </div>
        );
      case 'contrast':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.contrast')}
              value={edit.adjust.contrast}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('contrast', v, false)}
              onCommit={(v) => updateAdjustField('contrast', v, true)}
            />
          </div>
        );
      case 'highlights':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.highlights')}
              value={edit.adjust.highlights}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('highlights', v, false)}
              onCommit={(v) => updateAdjustField('highlights', v, true)}
            />
          </div>
        );
      case 'shadows':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.shadows')}
              value={edit.adjust.shadows}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('shadows', v, false)}
              onCommit={(v) => updateAdjustField('shadows', v, true)}
            />
          </div>
        );
      case 'warmth':
        return (
          <div key={id} className="space-y-3">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.warmth')}
              value={edit.adjust.temperature}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('temperature', v, false)}
              onCommit={(v) => updateAdjustField('temperature', v, true)}
            />
            <HairlineSlider
              label={t('adjust.tint')}
              value={edit.adjust.tint}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('tint', v, false)}
              onCommit={(v) => updateAdjustField('tint', v, true)}
            />
          </div>
        );
      case 'saturation':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.saturation')}
              value={edit.adjust.saturation}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('saturation', v, false)}
              onCommit={(v) => updateAdjustField('saturation', v, true)}
            />
          </div>
        );
      case 'sharpen':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.sharpness')}
              value={edit.adjust.sharpen}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('sharpen', v, false)}
              onCommit={(v) => updateAdjustField('sharpen', v, true)}
            />
          </div>
        );
      case 'vignette':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('adjust.vignette')}
              value={edit.adjust.vignette}
              min={-100}
              max={100}
              defaultValue={0}
              onChange={(v) => updateAdjustField('vignette', v, false)}
              onCommit={(v) => updateAdjustField('vignette', v, true)}
            />
          </div>
        );
      case 'crop':
        return (
          <div key={id} className="space-y-2 pt-2 border-t border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('adjust.crop')}
              </span>
              {dot}
            </div>
            {renderCropControls()}
          </div>
        );
    }
  };

  const activeMobileMeta = tools.find((tool) => tool.id === mobileTool) ?? null;

  return (
    <>
      {/* Desktop direct stacked controls */}
      <div className="hidden lg:block space-y-4">
        {tools.map((tool) => renderToolControl(tool.id, tool.modified))}
      </div>

      {/* Mobile horizontal icon strip OR focused tool sheet */}
      <div className="lg:hidden">
        {mobileTool && activeMobileMeta ? (
          <div className="space-y-3">
            <div className="px-1">{renderToolControl(mobileTool, false)}</div>
            <SheetConfirmBar
              title={activeMobileMeta.label}
              cancelLabel={t('editor.cancel')}
              confirmLabel={t('editor.apply')}
              onCancel={() => {
                if (mobileSnapshot) {
                  onCommit(mobileSnapshot);
                }
                setMobileTool(null);
                setMobileSnapshot(null);
              }}
              onConfirm={() => {
                onCommit(edit);
                setMobileTool(null);
                setMobileSnapshot(null);
              }}
            />
          </div>
        ) : (
          <div className="flex items-center gap-4 overflow-x-auto py-1">
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setMobileSnapshot(cloneEdit(edit));
                  setMobileTool(tool.id);
                }}
                className="shrink-0 min-w-[58px] py-1.5 flex flex-col items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
              >
                <ToolIcon id={tool.id} />
                <span
                  className="text-velum-9 uppercase tracking-[0.06em] text-[#111111]"
                  style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
                >
                  {tool.label}
                </span>
                <span
                  className={[
                    'w-1.5 h-1.5 rounded-full',
                    tool.modified
                      ? 'bg-[#C3AEFF] border border-[#111111]'
                      : 'bg-transparent border border-transparent',
                  ].join(' ')}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
});
