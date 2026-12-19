import { memo, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  HairlineSlider,
  SegmentedStrip,
  SheetConfirmBar,
} from '../../components/ui';
import {
  FRAME_STYLES,
  type BuiltInFrameStyleId,
} from '../../core/overlays/proceduralOverlays';
import { normalizeRotation90 } from '../../core/pipeline/geometry';
import type {
  DateStampFormat,
  DateStampSource,
  TextAlign,
  TextColorId,
  TextFontId,
  TextOverlayFinish,
  VelumEditDocument,
} from '../../core/types/edit';
import { cloneEdit, type ModifiedToolKey } from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';

export interface FinishPanelProps {
  edit: VelumEditDocument;
  modifiedTools: ReadonlySet<ModifiedToolKey>;
  onChange: (nextEdit: VelumEditDocument) => void;
  onCommit: (nextEdit: VelumEditDocument) => void;
}

type FinishToolId = 'frame' | 'dateStamp' | 'text';

function FinishIcon({ id }: { id: FinishToolId }) {
  switch (id) {
    case 'frame':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="15" stroke="#111111" strokeWidth="1.25" />
          <rect x="6.5" y="7.5" width="11" height="9" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'dateStamp':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="5.5" width="16" height="14" stroke="#111111" strokeWidth="1.25" />
          <path d="M4 9.5H20M8.5 3.5V7M15.5 3.5V7" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
    case 'text':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 6H19M12 6V18.5" stroke="#111111" strokeWidth="1.25" />
        </svg>
      );
  }
}

function FramePreviewGlyph({ id }: { id: BuiltInFrameStyleId | 'none' }) {
  switch (id) {
    case 'none':
      return <span className="text-xs text-[#595959]">×</span>;
    case 'clean':
      return (
        <span className="w-8 h-10 bg-[#FAFAF8] border border-[#111111]/40 p-1.5 flex items-center justify-center">
          <span className="w-full h-full bg-[#D9D6CE]" />
        </span>
      );
    case 'film':
      return (
        <span className="w-8 h-10 bg-[#121110] p-1 flex flex-col justify-between items-center">
          <span className="w-full flex justify-between px-0.5">
            <span className="w-1 h-1 bg-[#FAFAF8]" />
            <span className="w-1 h-1 bg-[#FAFAF8]" />
            <span className="w-1 h-1 bg-[#FAFAF8]" />
          </span>
          <span className="w-full flex-1 my-0.5 bg-[#D9D6CE]" />
          <span className="w-full flex justify-between px-0.5">
            <span className="w-1 h-1 bg-[#FAFAF8]" />
            <span className="w-1 h-1 bg-[#FAFAF8]" />
            <span className="w-1 h-1 bg-[#FAFAF8]" />
          </span>
        </span>
      );
    case 'film-8mm':
      return (
        <span className="w-8 h-10 bg-[#121110] p-1 flex flex-col justify-between items-center">
          <span className="w-full flex justify-between px-1">
            <span className="w-1.5 h-1 bg-[#FAFAF8]" />
            <span className="w-1.5 h-1 bg-[#FAFAF8]" />
          </span>
          <span className="w-full flex-1 my-0.5 bg-[#D9D6CE] rounded-[3px]" />
          <span className="h-0.5" />
        </span>
      );
    case 'medium-6x7':
      return (
        <span className="w-8 h-10 bg-[#10100F] p-1 flex flex-col justify-between items-center">
          <span className="text-[4px] leading-none text-[#E8E0CE]">120</span>
          <span className="w-full flex-1 my-0.5 bg-[#D9D6CE]" />
          <span className="text-[4px] leading-none text-[#E8E0CE]">6x7</span>
        </span>
      );
    case 'slide':
      return (
        <span className="w-8 h-10 bg-[#EFECE4] border border-[#111111]/40 p-1.5 flex items-center justify-center">
          <span className="w-full h-full bg-[#D9D6CE] rounded-[3px] border border-[#111111]/30" />
        </span>
      );
    case 'overscan':
      return (
        <span className="w-8 h-10 bg-[#FAF9F5] border border-[#111111]/40 p-1 flex items-center justify-center">
          <span className="w-full h-full bg-[#111110] p-1 flex items-center justify-center">
            <span className="w-full h-full bg-[#D9D6CE]" />
          </span>
        </span>
      );
    case 'instant':
      return (
        <span className="w-8 h-10 bg-[#FAF8F3] border border-[#111111]/40 p-1 pb-3 flex items-center justify-center">
          <span className="w-full h-full bg-[#D9D6CE]" />
        </span>
      );
    case 'rounded':
      return (
        <span className="w-8 h-10 bg-[#F5F3EE] border border-[#111111]/40 p-1.5 flex items-center justify-center">
          <span className="w-full h-full bg-[#D9D6CE] rounded-[4px]" />
        </span>
      );
    case 'contact':
      return (
        <span className="w-8 h-10 bg-[#151513] p-1.5 flex items-center justify-center">
          <span className="w-full h-full border border-[#FAFAF8]/80 p-0.5 flex">
            <span className="w-full h-full bg-[#D9D6CE]" />
          </span>
        </span>
      );
  }
}

export const FinishPanel = memo(function FinishPanel({
  edit,
  modifiedTools,
  onChange,
  onCommit,
}: FinishPanelProps) {
  const { locale, t } = useI18n();
  const [mobileTool, setMobileTool] = useState<FinishToolId | null>(null);
  const [mobileSnapshot, setMobileSnapshot] = useState<VelumEditDocument | null>(null);
  const [draftText, setDraftText] = useState<string>(edit.finish.text?.content ?? '');

  useEffect(() => {
    setDraftText(edit.finish.text?.content ?? '');
  }, [edit.finish.text?.content]);

  const tools: ReadonlyArray<{ id: FinishToolId; label: string; modified: boolean }> = [
    { id: 'frame', label: t('finish.frame'), modified: modifiedTools.has('frame') },
    { id: 'dateStamp', label: t('finish.date'), modified: modifiedTools.has('dateStamp') },
    { id: 'text', label: t('finish.text'), modified: modifiedTools.has('text') },
  ];

  const dateToggleOptions: ReadonlyArray<{ value: 'off' | 'on'; label: string }> = [
    { value: 'off', label: t('finish.none') },
    { value: 'on', label: t('finish.date') },
  ];

  const dateSourceOptions: ReadonlyArray<{ value: DateStampSource; label: string }> = [
    { value: 'exif', label: t('finish.sourceExif') },
    { value: 'today', label: t('finish.sourceToday') },
  ];

  const dateFormatOptions: ReadonlyArray<{ value: DateStampFormat; label: string }> = [
    { value: 'yy-mm-dd', label: "'26 12 15" },
    { value: 'yyyy.mm.dd', label: '2026.12.15' },
    { value: 'dd.mm.yy', label: '15.12.26' },
  ];

  const fontOptions: ReadonlyArray<{ value: TextFontId; label: string }> = [
    { value: 'editorial-serif', label: t('finish.fontSerif') },
    { value: 'neutral-sans', label: t('finish.fontSans') },
    { value: 'typewriter-mono', label: t('finish.fontMono') },
    { value: 'condensed', label: t('finish.fontCondensed') },
  ];

  const colorOptions: ReadonlyArray<{ value: TextColorId; label: string }> = [
    { value: 'white', label: t('finish.colorWhite') },
    { value: 'charcoal', label: t('finish.colorCharcoal') },
    { value: 'amber', label: t('finish.colorAmber') },
  ];

  const alignOptions: ReadonlyArray<{ value: TextAlign; label: string }> = [
    { value: 'left', label: t('finish.alignLeft') },
    { value: 'center', label: t('finish.alignCenter') },
    { value: 'right', label: t('finish.alignRight') },
  ];

  const updateText = (patch: Partial<TextOverlayFinish>, commit: boolean) => {
    const base: TextOverlayFinish = edit.finish.text ?? {
      content: '',
      font: 'editorial-serif',
      color: 'white',
      align: 'center',
      size: 0.055,
      x: 0.5,
      y: 0.86,
    };
    const nextText: TextOverlayFinish = { ...base, ...patch };
    const nextEdit: VelumEditDocument = {
      ...edit,
      finish: {
        ...edit.finish,
        text: nextText.content.length === 0 ? null : nextText,
      },
    };
    if (commit) {
      onCommit(nextEdit);
    } else {
      onChange(nextEdit);
    }
  };

  const renderToolControl = (id: FinishToolId, showDot: boolean): ReactNode => {
    const dot = showDot ? (
      <span
        className="inline-block w-1.5 h-1.5 rounded-full bg-[#D8FF1F] border border-[#111111] shrink-0"
        aria-hidden="true"
      />
    ) : null;

    switch (id) {
      case 'frame':
        return (
          <div key={id} className="space-y-3 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('finish.frame')}
              </span>
              {dot}
            </div>

            <div className="flex items-start gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                aria-pressed={edit.finish.frame.id === null}
                onClick={() =>
                  onCommit({
                    ...edit,
                    finish: {
                      ...edit.finish,
                      frame: { ...edit.finish.frame, id: null, margin: 0 },
                    },
                  })
                }
                className="shrink-0 w-[60px] flex flex-col gap-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
              >
                <span
                  className={[
                    'h-[56px] w-full flex items-center justify-center bg-[#FAFAF8]',
                    edit.finish.frame.id === null
                      ? 'border border-[#111111] outline outline-2 outline-[#D8FF1F] -outline-offset-3'
                      : 'border border-[#E4E4E0] hover:border-[#111111]',
                  ].join(' ')}
                >
                  <FramePreviewGlyph id="none" />
                </span>
                <span
                  className="text-velum-9 uppercase tracking-[0.04em] text-[#595959] truncate text-center"
                  style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
                >
                  {t('finish.none')}
                </span>
              </button>

              {FRAME_STYLES.map((style) => {
                const isActive = edit.finish.frame.id === style.id;
                const label = locale === 'es' ? style.labelEs : style.labelEn;
                return (
                  <button
                    key={style.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      onCommit({
                        ...edit,
                        finish: {
                          ...edit.finish,
                          frame: {
                            ...edit.finish.frame,
                            id: style.id,
                            margin:
                              edit.finish.frame.margin > 0 ? edit.finish.frame.margin : 35,
                          },
                        },
                      })
                    }
                    className="shrink-0 w-[60px] flex flex-col gap-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
                  >
                    <span
                      className={[
                        'h-[56px] w-full flex items-center justify-center bg-[#FFFFFF]',
                        isActive
                          ? 'border border-[#111111] outline outline-2 outline-[#D8FF1F] -outline-offset-3'
                          : 'border border-[#E4E4E0] hover:border-[#111111]',
                      ].join(' ')}
                    >
                      <FramePreviewGlyph id={style.id} />
                    </span>
                    <span
                      className={[
                        'text-velum-9 uppercase tracking-[0.04em] truncate text-center',
                        isActive ? 'text-[#111111] font-medium' : 'text-[#595959]',
                      ].join(' ')}
                      style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>

            {edit.finish.frame.id ? (
              <div className="space-y-2">
                <HairlineSlider
                  label={t('finish.margin')}
                  value={edit.finish.frame.margin}
                  min={0}
                  max={100}
                  defaultValue={35}
                  formatValue={(val) => `${Math.round(val)}%`}
                  onChange={(margin) =>
                    onChange({
                      ...edit,
                      finish: { ...edit.finish, frame: { ...edit.finish.frame, margin } },
                    })
                  }
                  onCommit={(margin) =>
                    onCommit({
                      ...edit,
                      finish: { ...edit.finish, frame: { ...edit.finish.frame, margin } },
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
                      finish: {
                        ...edit.finish,
                        frame: {
                          ...edit.finish.frame,
                          rotation90: normalizeRotation90(edit.finish.frame.rotation90 + 90),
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

      case 'dateStamp':
        return (
          <div key={id} className="space-y-3 pb-3 border-b border-[#E4E4E0]">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('finish.date')}
              </span>
              {dot}
            </div>
            <SegmentedStrip
              ariaLabel={t('finish.date')}
              size="sm"
              value={edit.finish.dateStamp.enabled ? 'on' : 'off'}
              onChange={(state) =>
                onCommit({
                  ...edit,
                  finish: {
                    ...edit.finish,
                    dateStamp: {
                      ...edit.finish.dateStamp,
                      enabled: state === 'on',
                    },
                  },
                })
              }
              options={dateToggleOptions}
            />

            {edit.finish.dateStamp.enabled ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-velum-10 uppercase tracking-[0.06em] text-[#595959]"
                    style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
                  >
                    {t('finish.source')}
                  </span>
                  <SegmentedStrip
                    ariaLabel={t('finish.source')}
                    size="sm"
                    value={edit.finish.dateStamp.source === 'today' ? 'today' : 'exif'}
                    onChange={(source) =>
                      onCommit({
                        ...edit,
                        finish: {
                          ...edit.finish,
                          dateStamp: { ...edit.finish.dateStamp, source },
                        },
                      })
                    }
                    options={dateSourceOptions}
                  />
                </div>

                <div className="overflow-x-auto">
                  <SegmentedStrip
                    ariaLabel={t('finish.format')}
                    size="sm"
                    value={edit.finish.dateStamp.format}
                    onChange={(format) =>
                      onCommit({
                        ...edit,
                        finish: {
                          ...edit.finish,
                          dateStamp: { ...edit.finish.dateStamp, format },
                        },
                      })
                    }
                    options={dateFormatOptions}
                  />
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  active={edit.finish.dateStamp.glow}
                  className="uppercase text-velum-10 tracking-[0.06em]"
                  onClick={() =>
                    onCommit({
                      ...edit,
                      finish: {
                        ...edit.finish,
                        dateStamp: {
                          ...edit.finish.dateStamp,
                          glow: !edit.finish.dateStamp.glow,
                        },
                      },
                    })
                  }
                >
                  {t('finish.glow')}
                </Button>
              </div>
            ) : null}
          </div>
        );

      case 'text': {
        const textVal = edit.finish.text;
        return (
          <div key={id} className="space-y-3">
            <div className="flex items-center justify-between">
              <span
                className="text-velum-11 uppercase tracking-[0.06em] text-[#111111]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('finish.text')}
              </span>
              {dot}
            </div>

            <input
              type="text"
              value={draftText}
              maxLength={80}
              placeholder={t('finish.textPlaceholder')}
              onChange={(event) => {
                const nextContent = event.target.value;
                setDraftText(nextContent);
                updateText({ content: nextContent }, false);
              }}
              onBlur={() => updateText({ content: draftText }, true)}
              className="w-full h-9 px-3 text-xs bg-[#FFFFFF] border border-[#111111] text-[#111111] rounded-none focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-1"
            />

            {textVal ? (
              <div className="space-y-3">
                <div className="overflow-x-auto">
                  <SegmentedStrip
                    ariaLabel={t('finish.font')}
                    size="sm"
                    value={textVal.font}
                    onChange={(font) => updateText({ font }, true)}
                    options={fontOptions}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <SegmentedStrip
                    ariaLabel={t('finish.color')}
                    size="sm"
                    value={textVal.color}
                    onChange={(color) => updateText({ color }, true)}
                    options={colorOptions}
                  />
                  <SegmentedStrip
                    ariaLabel={t('finish.align')}
                    size="sm"
                    value={textVal.align}
                    onChange={(align) => updateText({ align }, true)}
                    options={alignOptions}
                  />
                </div>

                <HairlineSlider
                  label={t('finish.size')}
                  value={Math.round(textVal.size * 100)}
                  min={2}
                  max={15}
                  step={1}
                  defaultValue={6}
                  onChange={(val) => updateText({ size: val / 100 }, false)}
                  onCommit={(val) => updateText({ size: val / 100 }, true)}
                />

                <HairlineSlider
                  label={t('finish.positionX')}
                  value={Math.round(textVal.x * 100)}
                  min={5}
                  max={95}
                  step={1}
                  defaultValue={50}
                  onChange={(val) => updateText({ x: val / 100 }, false)}
                  onCommit={(val) => updateText({ x: val / 100 }, true)}
                />

                <HairlineSlider
                  label={t('finish.positionY')}
                  value={Math.round(textVal.y * 100)}
                  min={5}
                  max={95}
                  step={1}
                  defaultValue={86}
                  onChange={(val) => updateText({ y: val / 100 }, false)}
                  onCommit={(val) => updateText({ y: val / 100 }, true)}
                />
              </div>
            ) : null}
          </div>
        );
      }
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
                if (mobileTool === 'text') {
                  updateText({ content: draftText }, true);
                } else {
                  onCommit(edit);
                }
                setMobileTool(null);
                setMobileSnapshot(null);
              }}
            />
          </div>
        ) : (
          <div className="flex items-center justify-around py-1">
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setMobileSnapshot(cloneEdit(edit));
                  setMobileTool(tool.id);
                }}
                className="shrink-0 min-w-[72px] py-1.5 flex flex-col items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2"
              >
                <FinishIcon id={tool.id} />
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
                      ? 'bg-[#D8FF1F] border border-[#111111]'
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
