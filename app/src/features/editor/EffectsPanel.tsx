import { memo, useState, type ReactNode } from 'react';
import {
  Button,
  HairlineSlider,
  SegmentedStrip,
  SheetConfirmBar,
} from '../../components/ui';
import {
  LIGHT_LEAK_STYLES,
  TEXTURE_STYLES,
  type TextureGroupId,
} from '../../core/overlays/proceduralOverlays';
import { getTextureThumbUrl } from '../../core/overlays/textureLoader';
import { normalizeRotation90 } from '../../core/pipeline/geometry';
import type { GrainSize, VelumEditDocument } from '../../core/types/edit';
import { cloneEdit, type ModifiedToolKey } from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';

export interface EffectsPanelProps {
  edit: VelumEditDocument;
  modifiedTools: ReadonlySet<ModifiedToolKey>;
  onChange: (nextEdit: VelumEditDocument) => void;
  onCommit: (nextEdit: VelumEditDocument) => void;
}

type EffectToolId =
  | 'grain'
  | 'halation'
  | 'mist'
  | 'fade'
  | 'lightLeak'
  | 'texture'
  | 'blur'
  | 'aberration';

function EffectIcon({ id }: { id: EffectToolId }) {
  switch (id) {
    case 'grain':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" stroke="#111111" strokeWidth="1.25" />
          <circle cx="8.5" cy="9" r="1" fill="#111111" />
          <circle cx="14.5" cy="8.5" r="1" fill="#111111" />
          <circle cx="11.5" cy="12" r="1" fill="#111111" />
          <circle cx="8.5" cy="15.5" r="1" fill="#111111" />
          <circle cx="15" cy="15" r="1" fill="#111111" />
        </svg>
      );
    case 'halation':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="4" stroke="#111111" strokeWidth="1.25" />
          <circle
            cx="12"
            cy="12"
            r="8"
            stroke="#111111"
            strokeWidth="1.25"
            strokeDasharray="2 2"
          />
        </svg>
      );
    case 'mist':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="5" stroke="#111111" strokeWidth="1.25" />
          <path d="M5 17H19M7 19.5H17" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'fade':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" stroke="#111111" strokeWidth="1.25" />
          <path d="M4 17C8 17 10 8 20 5" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'blur':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" stroke="#111111" strokeWidth="1.25" strokeDasharray="1.5 2" />
          <circle cx="12" cy="12" r="3.5" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'aberration':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="10" cy="12" r="5.5" stroke="#111111" strokeWidth="1.25" />
          <circle cx="14" cy="12" r="5.5" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'lightLeak':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" stroke="#111111" strokeWidth="1.25" />
          <path d="M4 13L13 4M4 18L18 4" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'texture':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 7H20M4 12H20M4 17H20" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
  }
}

interface VisualOverlayTileProps {
  label: string;
  thumbUrl: string | null;
  active: boolean;
  onSelect: () => void;
}

function VisualOverlayTile({ label, thumbUrl, active, onSelect }: VisualOverlayTileProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      className="shrink-0 w-[64px] flex flex-col gap-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
    >
      <span
        className={[
          'block aspect-[4/5] w-full overflow-hidden bg-[#111111]',
          active
            ? 'border border-[#111111] outline outline-2 outline-[#C3AEFF] -outline-offset-3'
            : 'border border-[#E4E4E0] hover:border-[#111111]',
        ].join(' ')}
      >
        {thumbUrl ? (
          <img src={thumbUrl} alt={label} className="w-full h-full object-cover block" />
        ) : (
          <span className="w-full h-full flex items-center justify-center bg-[#F7F7F8] text-[#595959] text-xs">
            ×
          </span>
        )}
      </span>
      <span
        className={[
          'text-velum-9 uppercase tracking-[0.04em] truncate text-center',
          active ? 'text-[#111111] font-medium' : 'text-[#595959]',
        ].join(' ')}
        style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
      >
        {label}
      </span>
    </button>
  );
}

export const EffectsPanel = memo(function EffectsPanel({
  edit,
  modifiedTools,
  onChange,
  onCommit,
}: EffectsPanelProps) {
  const { locale, t } = useI18n();
  const [mobileTool, setMobileTool] = useState<EffectToolId | null>(null);
  const [mobileSnapshot, setMobileSnapshot] = useState<VelumEditDocument | null>(null);
  const [textureGroup, setTextureGroup] = useState<TextureGroupId>(() => {
    const activeId = edit.effects.texture.id;
    const match = TEXTURE_STYLES.find((item) => item.id === activeId);
    return match ? match.group : 'dust';
  });

  const tools: ReadonlyArray<{ id: EffectToolId; label: string; modified: boolean }> = [
    { id: 'grain', label: t('effect.grain'), modified: modifiedTools.has('grain') },
    { id: 'halation', label: t('effect.halation'), modified: modifiedTools.has('halation') },
    { id: 'mist', label: t('effect.mist'), modified: modifiedTools.has('mist') },
    { id: 'fade', label: t('effect.fade'), modified: modifiedTools.has('fade') },
    { id: 'lightLeak', label: t('effect.lightLeak'), modified: modifiedTools.has('lightLeak') },
    { id: 'texture', label: t('effect.texture'), modified: modifiedTools.has('texture') },
    { id: 'blur', label: t('effect.blur'), modified: modifiedTools.has('blur') },
    { id: 'aberration', label: t('effect.aberration'), modified: modifiedTools.has('aberration') },
  ];

  const grainSizeOptions: ReadonlyArray<{ value: GrainSize; label: string }> = [
    { value: 'fine', label: t('effect.fine') },
    { value: 'medium', label: t('effect.medium') },
    { value: 'coarse', label: t('effect.coarse') },
  ];

  const grainColorOptions: ReadonlyArray<{ value: 'mono' | 'color'; label: string }> = [
    { value: 'mono', label: t('effect.mono') },
    { value: 'color', label: t('effect.color') },
  ];

  const textureGroupOptions: ReadonlyArray<{ value: TextureGroupId; label: string }> = [
    { value: 'dust', label: t('effect.dust') },
    { value: 'paper', label: t('effect.paper') },
    { value: 'digital', label: t('effect.digital') },
    { value: 'optical', label: t('effect.optical') },
  ];

  const visibleTextures = TEXTURE_STYLES.filter((item) => item.group === textureGroup);

  const renderToolControl = (id: EffectToolId, showDot: boolean): ReactNode => {
    const dot = showDot ? (
      <span
        className="inline-block w-1.5 h-1.5 rounded-full bg-[#C3AEFF] border border-[#111111] shrink-0"
        aria-hidden="true"
      />
    ) : null;

    switch (id) {
      case 'grain':
        return (
          <div key={id} className="space-y-2.5 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('effect.grain')}
              </span>
              {dot}
            </div>
            <HairlineSlider
              label={t('effect.amount')}
              value={edit.effects.grain.amount}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(amount) =>
                onChange({
                  ...edit,
                  effects: { ...edit.effects, grain: { ...edit.effects.grain, amount } },
                })
              }
              onCommit={(amount) =>
                onCommit({
                  ...edit,
                  effects: { ...edit.effects, grain: { ...edit.effects.grain, amount } },
                })
              }
            />
            {edit.effects.grain.amount > 0 ? (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <SegmentedStrip
                  ariaLabel={t('effect.size')}
                  size="sm"
                  value={edit.effects.grain.size}
                  onChange={(size) =>
                    onCommit({
                      ...edit,
                      effects: { ...edit.effects, grain: { ...edit.effects.grain, size } },
                    })
                  }
                  options={grainSizeOptions}
                />
                <SegmentedStrip
                  ariaLabel={t('effect.color')}
                  size="sm"
                  value={edit.effects.grain.color ? 'color' : 'mono'}
                  onChange={(mode) =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        grain: { ...edit.effects.grain, color: mode === 'color' },
                      },
                    })
                  }
                  options={grainColorOptions}
                />
              </div>
            ) : null}
          </div>
        );

      case 'halation':
        return (
          <div key={id} className="space-y-2 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('effect.halation')}
              </span>
              {dot}
            </div>
            <HairlineSlider
              label={t('effect.amount')}
              value={edit.effects.halation.amount}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(amount) =>
                onChange({
                  ...edit,
                  effects: { ...edit.effects, halation: { ...edit.effects.halation, amount } },
                })
              }
              onCommit={(amount) =>
                onCommit({
                  ...edit,
                  effects: { ...edit.effects, halation: { ...edit.effects.halation, amount } },
                })
              }
            />
            {edit.effects.halation.amount > 0 ? (
              <HairlineSlider
                label={t('effect.radius')}
                value={Math.round(edit.effects.halation.radius * 100)}
                min={10}
                max={100}
                defaultValue={40}
                formatValue={(val) => `${Math.round(val)}%`}
                onChange={(val) =>
                  onChange({
                    ...edit,
                    effects: {
                      ...edit.effects,
                      halation: { ...edit.effects.halation, radius: val / 100 },
                    },
                  })
                }
                onCommit={(val) =>
                  onCommit({
                    ...edit,
                    effects: {
                      ...edit.effects,
                      halation: { ...edit.effects.halation, radius: val / 100 },
                    },
                  })
                }
              />
            ) : null}
          </div>
        );

      case 'mist':
        return (
          <div key={id} className="space-y-1 pb-3 border-b border-[#E4E4E0]">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('effect.mist')}
              value={edit.effects.mist ?? 0}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(mist) => onChange({ ...edit, effects: { ...edit.effects, mist } })}
              onCommit={(mist) => onCommit({ ...edit, effects: { ...edit.effects, mist } })}
            />
          </div>
        );

      case 'fade':
        return (
          <div key={id} className="space-y-1 pb-3 border-b border-[#E4E4E0]">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('effect.fade')}
              value={edit.effects.fade ?? 0}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(fade) => onChange({ ...edit, effects: { ...edit.effects, fade } })}
              onCommit={(fade) => onCommit({ ...edit, effects: { ...edit.effects, fade } })}
            />
          </div>
        );

      case 'lightLeak':
        return (
          <div key={id} className="space-y-2.5 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('effect.lightLeak')}
              </span>
              {dot}
            </div>
            <div className="flex items-start gap-2 overflow-x-auto pb-1">
              <VisualOverlayTile
                label={t('effect.none')}
                thumbUrl={null}
                active={edit.effects.lightLeak.id === null}
                onSelect={() =>
                  onCommit({
                    ...edit,
                    effects: {
                      ...edit.effects,
                      lightLeak: { ...edit.effects.lightLeak, id: null, intensity: 0 },
                    },
                  })
                }
              />
              {LIGHT_LEAK_STYLES.map((style) => (
                <VisualOverlayTile
                  key={style.id}
                  label={locale === 'es' ? style.labelEs : style.labelEn}
                  thumbUrl={getTextureThumbUrl(style.id)}
                  active={edit.effects.lightLeak.id === style.id}
                  onSelect={() =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        lightLeak: {
                          ...edit.effects.lightLeak,
                          id: style.id,
                          intensity:
                            edit.effects.lightLeak.intensity > 0
                              ? edit.effects.lightLeak.intensity
                              : 68,
                        },
                      },
                    })
                  }
                />
              ))}
            </div>

            {edit.effects.lightLeak.id ? (
              <div className="space-y-2">
                <HairlineSlider
                  label={t('filter.intensity')}
                  value={edit.effects.lightLeak.intensity}
                  min={0}
                  max={100}
                  defaultValue={68}
                  onChange={(intensity) =>
                    onChange({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        lightLeak: { ...edit.effects.lightLeak, intensity },
                      },
                    })
                  }
                  onCommit={(intensity) =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        lightLeak: { ...edit.effects.lightLeak, intensity },
                      },
                    })
                  }
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="uppercase text-velum-10 tracking-[0.06em]"
                  onClick={() =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        lightLeak: {
                          ...edit.effects.lightLeak,
                          rotation90: normalizeRotation90(edit.effects.lightLeak.rotation90 + 90),
                        },
                      },
                    })
                  }
                >
                  {t('effect.rotate90')}
                </Button>
              </div>
            ) : null}
          </div>
        );

      case 'texture':
        return (
          <div key={id} className="space-y-2.5 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('effect.texture')}
              </span>
              <div className="flex items-center gap-2">
                {dot}
                <SegmentedStrip
                  ariaLabel={t('effect.texture')}
                  size="sm"
                  value={textureGroup}
                  onChange={setTextureGroup}
                  options={textureGroupOptions}
                />
              </div>
            </div>

            <div className="flex items-start gap-2 overflow-x-auto pb-1">
              <VisualOverlayTile
                label={t('effect.none')}
                thumbUrl={null}
                active={edit.effects.texture.id === null}
                onSelect={() =>
                  onCommit({
                    ...edit,
                    effects: {
                      ...edit.effects,
                      texture: { ...edit.effects.texture, id: null, intensity: 0 },
                    },
                  })
                }
              />
              {visibleTextures.map((style) => (
                <VisualOverlayTile
                  key={style.id}
                  label={locale === 'es' ? style.labelEs : style.labelEn}
                  thumbUrl={getTextureThumbUrl(style.id)}
                  active={edit.effects.texture.id === style.id}
                  onSelect={() =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        texture: {
                          ...edit.effects.texture,
                          id: style.id,
                          intensity:
                            edit.effects.texture.intensity > 0
                              ? edit.effects.texture.intensity
                              : 58,
                        },
                      },
                    })
                  }
                />
              ))}
            </div>

            {edit.effects.texture.id ? (
              <div className="space-y-2">
                <HairlineSlider
                  label={t('filter.intensity')}
                  value={edit.effects.texture.intensity}
                  min={0}
                  max={100}
                  defaultValue={58}
                  onChange={(intensity) =>
                    onChange({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        texture: { ...edit.effects.texture, intensity },
                      },
                    })
                  }
                  onCommit={(intensity) =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        texture: { ...edit.effects.texture, intensity },
                      },
                    })
                  }
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="uppercase text-velum-10 tracking-[0.06em]"
                  onClick={() =>
                    onCommit({
                      ...edit,
                      effects: {
                        ...edit.effects,
                        texture: {
                          ...edit.effects.texture,
                          rotation90: normalizeRotation90(edit.effects.texture.rotation90 + 90),
                        },
                      },
                    })
                  }
                >
                  {t('effect.rotate90')}
                </Button>
              </div>
            ) : null}
          </div>
        );

      case 'blur':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('effect.blur')}
              value={edit.effects.blur}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(blur) => onChange({ ...edit, effects: { ...edit.effects, blur } })}
              onCommit={(blur) => onCommit({ ...edit, effects: { ...edit.effects, blur } })}
            />
          </div>
        );

      case 'aberration':
        return (
          <div key={id} className="space-y-1">
            {dot ? <div className="flex justify-end">{dot}</div> : null}
            <HairlineSlider
              label={t('effect.aberration')}
              value={edit.effects.aberration}
              min={0}
              max={100}
              defaultValue={0}
              onChange={(aberration) =>
                onChange({ ...edit, effects: { ...edit.effects, aberration } })
              }
              onCommit={(aberration) =>
                onCommit({ ...edit, effects: { ...edit.effects, aberration } })
              }
            />
          </div>
        );
    }
  };

  const activeMobileMeta = tools.find((tool) => tool.id === mobileTool) ?? null;

  return (
    <>
      <div className="hidden lg:block space-y-4">
        {tools.map((tool) => renderToolControl(tool.id, tool.modified))}
      </div>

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
                className="shrink-0 min-w-[60px] py-1.5 flex flex-col items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
              >
                <EffectIcon id={tool.id} />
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
