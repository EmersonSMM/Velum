import { useState } from 'react';
import {
  BeforeAfterControl,
  Button,
  HairlineSlider,
  HeaderBar,
  SegmentedStrip,
  SheetConfirmBar,
  TabBoxBar,
  VelumLogo,
} from '../components/ui';
import { useI18n } from '../i18n/I18nContext';
import type { Locale } from '../i18n/messages';

export interface StyleguidePageProps {
  onNavigateStudio?: () => void;
}

type StudioTabId = 'filters' | 'adjust' | 'effects' | 'finish';
type ExportFormat = 'jpg' | 'png';

const PALETTE_SWATCHES = [
  { hex: '#FAFAF8', token: '--velum-bg-canvas', border: true },
  { hex: '#FFFFFF', token: '--velum-bg-surface', border: true },
  { hex: '#111111', token: '--velum-ink-primary', border: false },
  { hex: '#595959', token: '--velum-ink-secondary', border: false },
  { hex: '#E4E4E0', token: '--velum-border-subtle', border: true },
  { hex: '#D8FF1F', token: '--velum-accent-lime', border: true, strongBorder: true },
] as const;

function EditorialSampleFrame({ variant }: { variant: 'original' | 'edited' }) {
  const isEdited = variant === 'edited';
  return (
    <svg
      viewBox="0 0 640 400"
      className="block w-full h-full object-cover"
      role="img"
      aria-label={isEdited ? 'Edited frame' : 'Original frame'}
    >
      <defs>
        <linearGradient id={`sky-${variant}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={isEdited ? '#D8CEBE' : '#D5D8DC'} />
          <stop offset="100%" stopColor={isEdited ? '#EFE7D8' : '#ECEEEF'} />
        </linearGradient>
      </defs>
      <rect width="640" height="400" fill={`url(#sky-${variant})`} />
      {/* Sun / Light disc */}
      <circle
        cx="460"
        cy="120"
        r="46"
        fill={isEdited ? '#F6E2B3' : '#FFFFFF'}
        fillOpacity={isEdited ? '0.92' : '0.85'}
      />
      {/* Architectural planes */}
      <polygon points="0,400 0,190 250,150 250,400" fill={isEdited ? '#26231F' : '#2C2F33'} />
      <polygon
        points="250,400 250,150 420,210 420,400"
        fill={isEdited ? '#6B5E4E' : '#686D73'}
      />
      <polygon
        points="420,400 420,240 640,215 640,400"
        fill={isEdited ? '#3F372E' : '#43484E'}
      />
      {/* Shadow diagonal */}
      <polygon
        points="0,400 250,275 640,320 640,400"
        fill="#111111"
        fillOpacity={isEdited ? '0.32' : '0.18'}
      />
    </svg>
  );
}

export function StyleguidePage({ onNavigateStudio }: StyleguidePageProps) {
  const { locale, setLocale, t } = useI18n();

  const [activeTab, setActiveTab] = useState<StudioTabId>('adjust');
  const [exposure, setExposure] = useState<number>(18);
  const [warmth, setWarmth] = useState<number>(0);
  const [grain, setGrain] = useState<number>(28);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('jpg');
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string>('');

  const localeOptions: ReadonlyArray<{ value: Locale; label: string }> = [
    { value: 'es', label: t('lang.es') },
    { value: 'en', label: t('lang.en') },
  ];

  const tabs = [
    { id: 'filters' as const, label: t('tab.filters'), modified: false },
    {
      id: 'adjust' as const,
      label: t('tab.adjust'),
      modified: exposure !== 0 || warmth !== 0,
    },
    { id: 'effects' as const, label: t('tab.effects'), modified: grain > 0 },
    { id: 'finish' as const, label: t('tab.finish'), modified: false },
  ];

  return (
    <div className="min-h-screen bg-[#FAFAF8] text-[#111111]">
      <HeaderBar
        sticky
        left={
          onNavigateStudio ? (
            <Button variant="ghost" size="sm" onClick={onNavigateStudio}>
              ← {t('styleguide.openStudio')}
            </Button>
          ) : (
            <span className="font-mono text-velum-11 text-[#595959]">01</span>
          )
        }
        center={<VelumLogo variant="wordmark" size="md" />}
        right={
          <SegmentedStrip
            ariaLabel={t('lang.label')}
            size="sm"
            value={locale}
            onChange={setLocale}
            options={localeOptions}
          />
        }
      />

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-10 space-y-12">
        {/* Title */}
        <section className="pb-6 border-b border-[#E4E4E0] flex items-end justify-between gap-4">
          <h1
            className="font-display not-italic text-4xl sm:text-5xl leading-none tracking-[-0.02em]"
            style={{ fontFamily: "var(--velum-font-display, 'Instrument Serif', Georgia, serif)" }}
          >
            {t('styleguide.title')}
          </h1>
          <span className="velum-tabular text-xs text-[#595959]">v0.1</span>
        </section>

        {/* Brand */}
        <section className="space-y-4">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[#595959]">
            {t('styleguide.brand')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 border border-[#111111] divide-y sm:divide-y-0 sm:divide-x divide-[#111111]">
            <div className="p-8 bg-[#FAFAF8] flex items-center justify-between gap-6">
              <VelumLogo variant="lockup" size="lg" tone="dark" />
              <VelumLogo variant="mark" size="lg" tone="dark" />
            </div>
            <div className="p-8 bg-[#111111] flex items-center justify-between gap-6">
              <VelumLogo variant="lockup" size="lg" tone="light" />
              <VelumLogo variant="mark" size="lg" tone="light" />
            </div>
          </div>
        </section>

        {/* Palette & WCAG AA */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[#595959]">
              {t('styleguide.palette')}
            </h2>
            <span className="text-xs text-[#595959]">{t('styleguide.wcagRule')}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {PALETTE_SWATCHES.map((swatch) => (
              <div key={swatch.hex} className="space-y-1.5">
                <div
                  className={[
                    'h-16 w-full rounded-none',
                    'strongBorder' in swatch && swatch.strongBorder
                      ? 'border border-[#111111]'
                      : swatch.border
                        ? 'border border-[#E4E4E0]'
                        : '',
                  ].join(' ')}
                  style={{ backgroundColor: swatch.hex }}
                />
                <div className="velum-tabular text-velum-11 text-[#111111]">{swatch.hex}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Typography */}
        <section className="space-y-4">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[#595959]">
            {t('styleguide.typography')}
          </h2>
          <div className="bg-[#FFFFFF] border border-[#E4E4E0] divide-y divide-[#E4E4E0]">
            <div className="p-5 flex items-baseline justify-between gap-4">
              <span
                className="font-display not-italic text-3xl leading-none"
                style={{
                  fontFamily: "var(--velum-font-display, 'Instrument Serif', Georgia, serif)",
                }}
              >
                Velum — Instrument Serif
              </span>
              <span className="velum-tabular text-velum-11 text-[#595959]">Display</span>
            </div>
            <div className="p-5 flex items-baseline justify-between gap-4">
              <span className="text-sm text-[#111111]">Inter — {t('app.tagline')}</span>
              <span className="velum-tabular text-velum-11 text-[#595959]">UI Sans</span>
            </div>
            <div className="p-5 flex items-baseline justify-between gap-4">
              <span className="velum-tabular text-sm text-[#111111]">+18 · 400 · 35mm · 00:12</span>
              <span className="velum-tabular text-velum-11 text-[#595959]">DM Mono</span>
            </div>
          </div>
        </section>

        {/* Controls Showcase */}
        <section className="space-y-6">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[#595959]">
            {t('styleguide.controls')}
          </h2>

          {/* TabBoxBar */}
          <div className="p-5 bg-[#FFFFFF] border border-[#E4E4E0] space-y-3">
            <div className="velum-tabular text-velum-11 text-[#595959]">TabBoxBar</div>
            <TabBoxBar
              ariaLabel={t('nav.editor')}
              tabs={tabs}
              activeId={activeTab}
              onChange={setActiveTab}
            />
          </div>

          {/* HairlineSlider */}
          <div className="p-5 bg-[#FFFFFF] border border-[#E4E4E0] space-y-4">
            <div className="flex items-center justify-between">
              <span className="velum-tabular text-velum-11 text-[#595959]">HairlineSlider</span>
              <span className="text-velum-11 text-[#595959]">{t('styleguide.resetHint')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <HairlineSlider
                label={t('adjust.exposure')}
                value={exposure}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={setExposure}
              />
              <HairlineSlider
                label={t('adjust.warmth')}
                value={warmth}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={setWarmth}
              />
              <HairlineSlider
                label={t('effect.grain')}
                value={grain}
                min={0}
                max={100}
                defaultValue={0}
                onChange={setGrain}
              />
            </div>
          </div>

          {/* Buttons & SegmentedStrip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 bg-[#FFFFFF] border border-[#E4E4E0] space-y-4">
              <div className="velum-tabular text-velum-11 text-[#595959]">Button</div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">{t('editor.export')}</Button>
                <Button variant="accent">{t('editor.apply')}</Button>
                <Button variant="secondary" modified>
                  {t('adjust.contrast')}
                </Button>
                <Button variant="ghost">{t('editor.reset')}</Button>
              </div>
            </div>

            <div className="p-5 bg-[#FFFFFF] border border-[#E4E4E0] space-y-4">
              <div className="velum-tabular text-velum-11 text-[#595959]">SegmentedStrip</div>
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedStrip
                  ariaLabel={t('export.format')}
                  value={exportFormat}
                  onChange={setExportFormat}
                  options={[
                    { value: 'jpg', label: 'JPG' },
                    { value: 'png', label: 'PNG' },
                  ]}
                />
                <BeforeAfterControl
                  mode="hold"
                  label={t('editor.original')}
                  active={showingOriginal}
                  onActiveChange={setShowingOriginal}
                />
              </div>
            </div>
          </div>

          {/* BeforeAfterControl Split */}
          <div className="p-5 bg-[#FFFFFF] border border-[#E4E4E0] space-y-4">
            <div className="flex items-center justify-between">
              <span className="velum-tabular text-velum-11 text-[#595959]">BeforeAfterControl</span>
              <span className="velum-tabular text-velum-11 text-[#595959]">
                {showingOriginal ? t('editor.original') : t('editor.edited')}
              </span>
            </div>
            <BeforeAfterControl
              mode="split"
              className="aspect-[16/10]"
              before={<EditorialSampleFrame variant="original" />}
              after={<EditorialSampleFrame variant={showingOriginal ? 'original' : 'edited'} />}
              beforeLabel={t('editor.original')}
              afterLabel={t('editor.edited')}
              ariaLabel={t('editor.compareAria')}
            />
          </div>

          {/* SheetConfirmBar */}
          <div className="bg-[#FFFFFF] border border-[#E4E4E0]">
            <div className="px-5 py-3 flex items-center justify-between">
              <span className="velum-tabular text-velum-11 text-[#595959]">SheetConfirmBar</span>
              {confirmMessage ? (
                <span className="velum-tabular text-velum-11 text-[#111111]">{confirmMessage}</span>
              ) : null}
            </div>
            <SheetConfirmBar
              title={t('adjust.crop')}
              cancelLabel={t('editor.cancel')}
              confirmLabel={t('editor.apply')}
              onCancel={() => setConfirmMessage(t('editor.cancel'))}
              onConfirm={() => setConfirmMessage(t('editor.apply'))}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
