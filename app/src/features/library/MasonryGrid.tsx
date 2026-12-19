import { memo, useEffect, useRef, useState, type PointerEvent } from 'react';
import { selectLibraryBaseBlob } from '../../core/thumbnails/libraryThumbPolicy';
import type { VelumPhotoRecord } from '../../core/types/edit';
import { isEditModified } from '../../core/utils/editDiff';
import { useI18n } from '../../i18n/I18nContext';

export interface MasonryGridProps {
  photos: readonly VelumPhotoRecord[];
  selectedIds: ReadonlySet<string>;
  selectionMode: boolean;
  renderedThumbnails?: Readonly<Record<string, string>>;
  filterLabelById?: Readonly<Record<string, string>>;
  onOpenPhoto: (photoId: string) => void;
  onToggleSelect: (photoId: string) => void;
}

const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_TOLERANCE_PX = 10;
const LIBRARY_WINDOW_STEP = 36;

interface MasonryTileProps {
  photo: VelumPhotoRecord;
  selected: boolean;
  selectionMode: boolean;
  renderedUrl?: string;
  filterLabel?: string | null;
  onOpenPhoto: (photoId: string) => void;
  onToggleSelect: (photoId: string) => void;
}

const MasonryTile = memo(function MasonryTile({
  photo,
  selected,
  selectionMode,
  renderedUrl,
  filterLabel,
  onOpenPhoto,
  onToggleSelect,
}: MasonryTileProps) {
  const { t } = useI18n();
  const baseThumbBlob = selectLibraryBaseBlob(photo);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    if (renderedUrl) {
      setFallbackUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(baseThumbBlob);
    setFallbackUrl(objectUrl);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [baseThumbBlob, renderedUrl]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (selectionMode || event.pointerType === 'mouse') {
      return;
    }
    clearLongPress();
    pressOriginRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      longPressTimerRef.current = null;
      pressOriginRef.current = null;
      onToggleSelect(photo.id);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const origin = pressOriginRef.current;
    if (!origin) {
      return;
    }
    const dx = Math.abs(event.clientX - origin.x);
    const dy = Math.abs(event.clientY - origin.y);
    if (dx > LONG_PRESS_MOVE_TOLERANCE_PX || dy > LONG_PRESS_MOVE_TOLERANCE_PX) {
      clearLongPress();
    }
  };

  const handlePrimaryClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (selectionMode) {
      onToggleSelect(photo.id);
    } else {
      onOpenPhoto(photo.id);
    }
  };

  const modified = isEditModified(photo.edit);
  const imageSrc = renderedUrl ?? fallbackUrl ?? undefined;
  const aspectRatio =
    photo.width > 0 && photo.height > 0 ? `${photo.width} / ${photo.height}` : '4 / 5';
  const intrinsicW = 200;
  const intrinsicH =
    photo.width > 0 && photo.height > 0
      ? Math.max(80, Math.round((intrinsicW * photo.height) / photo.width))
      : 250;

  const showTopLeftPill = Boolean(filterLabel) || modified;

  return (
    <article
      className="break-inside-avoid mb-3 sm:mb-4 group relative bg-[#FFFFFF]"
      data-selected={selected ? 'true' : undefined}
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: `${intrinsicW}px ${intrinsicH}px`,
        contain: 'layout style',
      }}
    >
      <div
        className="relative w-full overflow-hidden bg-[#E4E4E0]/40"
        style={{ aspectRatio }}
      >
        <button
          type="button"
          onClick={handlePrimaryClick}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={clearLongPress}
          onPointerCancel={clearLongPress}
          aria-label={photo.name}
          className={[
            'block w-full h-full p-0 m-0 border-0 bg-transparent cursor-pointer',
            'focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-[-2px]',
          ].join(' ')}
        >
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={photo.name}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="block w-full h-full object-cover select-none"
            />
          ) : null}
        </button>

        {/* Discrete top-left edit/filter pill — rendered ONLY when modified */}
        {showTopLeftPill ? (
          <div
            className={[
              'pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center justify-center',
              'bg-[#C3AEFF] text-[#111111] border border-[#111111]',
              filterLabel
                ? 'px-1.5 py-0.5 text-velum-10 leading-none font-mono font-medium uppercase tracking-[0.06em] max-w-[116px] truncate'
                : 'h-4 w-4',
            ].join(' ')}
            aria-label={filterLabel ?? t('editor.edited')}
          >
            {filterLabel ? (
              <span className="truncate">{filterLabel}</span>
            ) : (
              <span
                aria-hidden="true"
                className="block h-1.5 w-1.5 rounded-full bg-[#111111]"
              />
            )}
          </div>
        ) : null}

        {/* Corner selection toggle (hover on desktop, always visible in selection mode or when selected) */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onToggleSelect(photo.id);
          }}
          aria-pressed={selected}
          aria-label={
            selected
              ? `${t('batch.deselect')}: ${photo.name}`
              : `${t('library.select')}: ${photo.name}`
          }
          className={[
            'absolute top-2 right-2 z-20 flex h-6 w-6 items-center justify-center rounded-none cursor-pointer',
            'transition-opacity duration-150',
            'focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[#111111] focus-visible:outline-offset-2',
            selected
              ? 'opacity-100 bg-[#C3AEFF] text-[#111111] border border-[#111111]'
              : selectionMode
                ? 'opacity-100 bg-[#FFFFFF]/92 text-[#111111] border border-[#111111] hover:bg-[#FFFFFF]'
                : 'opacity-0 group-hover:opacity-100 bg-[#FFFFFF]/92 text-[#111111] border border-[#111111] hover:bg-[#FFFFFF]',
          ].join(' ')}
        >
          {selected ? (
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M2.25 6.25L4.75 8.75L9.75 3.5"
                stroke="#111111"
                strokeWidth="1.75"
                strokeLinecap="square"
                strokeLinejoin="miter"
              />
            </svg>
          ) : null}
        </button>

        {/* WCAG AA Selection Double Outline: 1px outer #111111 + 2px inner #C3AEFF */}
        {selected ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 border border-[#111111]"
          >
            <div className="w-full h-full border-2 border-[#C3AEFF]" />
          </div>
        ) : null}
      </div>
    </article>
  );
});

export const MasonryGrid = memo(function MasonryGrid({
  photos,
  selectedIds,
  selectionMode,
  renderedThumbnails,
  filterLabelById,
  onOpenPhoto,
  onToggleSelect,
}: MasonryGridProps) {
  const { t } = useI18n();
  const [visibleCount, setVisibleCount] = useState(LIBRARY_WINDOW_STEP);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (photos.length <= LIBRARY_WINDOW_STEP && visibleCount !== LIBRARY_WINDOW_STEP) {
      setVisibleCount(LIBRARY_WINDOW_STEP);
    }
  }, [photos.length, visibleCount]);

  useEffect(() => {
    if (visibleCount >= photos.length) {
      return;
    }
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      setVisibleCount(photos.length);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((curr) => Math.min(photos.length, curr + LIBRARY_WINDOW_STEP));
        }
      },
      { rootMargin: '600px' },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [visibleCount, photos.length]);

  const visiblePhotos = photos.length > visibleCount ? photos.slice(0, visibleCount) : photos;

  return (
    <section
      aria-label={t('nav.library')}
      className="w-full bg-[#F7F7F8] px-3 sm:px-5 pt-4 sm:pt-5 pb-6"
    >
      <div className="columns-2 sm:columns-3 lg:columns-4 xl:columns-5 gap-3 sm:gap-4">
        {visiblePhotos.map((photo) => {
          const activeFilterId =
            photo.edit.filter.id && photo.edit.filter.intensity > 1e-6
              ? photo.edit.filter.id
              : null;
          const filterLabel = activeFilterId
            ? (filterLabelById?.[activeFilterId] ?? activeFilterId)
            : null;

          return (
            <MasonryTile
              key={photo.id}
              photo={photo}
              selected={selectedIds.has(photo.id)}
              selectionMode={selectionMode}
              renderedUrl={renderedThumbnails?.[photo.id]}
              filterLabel={filterLabel}
              onOpenPhoto={onOpenPhoto}
              onToggleSelect={onToggleSelect}
            />
          );
        })}
      </div>

      {visibleCount < photos.length ? (
        <div ref={sentinelRef} aria-hidden="true" className="h-8 w-full" />
      ) : null}
    </section>
  );
});
