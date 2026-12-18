import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { CropRect } from '../../core/types/edit';

export interface CropOverlayConfig {
  crop: CropRect;
  /** Fixed width/height ratio in image pixels, or null for a free-form crop. */
  ratio: number | null;
  onChange: (crop: CropRect) => void;
  onCommit: (crop: CropRect) => void;
}

interface CropOverlayProps extends CropOverlayConfig {
  /** The preview canvas the frame sits on. The frame is positioned over the displayed image. */
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

type HandleId = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_SIDE_PX = 56;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Pure geometry for one drag step, in displayed-image pixels. Exported for tests. */
export function resizeCrop(
  handle: HandleId,
  start: PxRect,
  dx: number,
  dy: number,
  bounds: { width: number; height: number },
  ratio: number | null,
): PxRect {
  const { width: W, height: H } = bounds;
  const minW = Math.min(MIN_SIDE_PX, W);
  const minH = Math.min(MIN_SIDE_PX, H);

  if (handle === 'move') {
    return {
      ...start,
      x: clamp(start.x + dx, 0, W - start.w),
      y: clamp(start.y + dy, 0, H - start.h),
    };
  }

  const movesW = handle.includes('w');
  const movesE = handle.includes('e');
  const movesN = handle.includes('n');
  const movesS = handle.includes('s');

  if (ratio !== null && (movesW || movesE) && (movesN || movesS)) {
    // Corner with a locked ratio: the opposite corner stays put.
    const anchorX = movesE ? start.x : start.x + start.w;
    const anchorY = movesS ? start.y : start.y + start.h;
    const signX = movesE ? 1 : -1;
    const signY = movesS ? 1 : -1;
    const wFromX = start.w + signX * dx;
    const wFromY = (start.h + signY * dy) * ratio;
    let w = (wFromX + wFromY) / 2;
    const maxW = Math.min(movesE ? W - anchorX : anchorX, (movesS ? H - anchorY : anchorY) * ratio);
    const minWLocked = Math.max(minW, minH * ratio);
    w = clamp(w, Math.min(minWLocked, maxW), maxW);
    const h = w / ratio;
    return {
      x: movesE ? anchorX : anchorX - w,
      y: movesS ? anchorY : anchorY - h,
      w,
      h,
    };
  }

  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;
  if (movesW) left = clamp(left + dx, 0, right - minW);
  if (movesE) right = clamp(right + dx, left + minW, W);
  if (movesN) top = clamp(top + dy, 0, bottom - minH);
  if (movesS) bottom = clamp(bottom + dy, top + minH, H);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

function toNormalized(rect: PxRect, box: Box): CropRect {
  return {
    x: clamp(rect.x / box.width, 0, 1),
    y: clamp(rect.y / box.height, 0, 1),
    w: clamp(rect.w / box.width, 0.01, 1),
    h: clamp(rect.h / box.height, 0.01, 1),
  };
}

const CORNERS: ReadonlyArray<{ id: HandleId; className: string }> = [
  { id: 'nw', className: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize' },
  { id: 'ne', className: 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize' },
  { id: 'sw', className: 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize' },
  { id: 'se', className: 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize' },
];

const EDGES: ReadonlyArray<{ id: HandleId; className: string; bar: string }> = [
  { id: 'n', className: 'left-6 right-6 top-0 h-6 -translate-y-1/2 cursor-ns-resize', bar: 'h-1 w-8' },
  { id: 's', className: 'left-6 right-6 bottom-0 h-6 translate-y-1/2 cursor-ns-resize', bar: 'h-1 w-8' },
  { id: 'w', className: 'top-6 bottom-6 left-0 w-6 -translate-x-1/2 cursor-ew-resize', bar: 'h-8 w-1' },
  { id: 'e', className: 'top-6 bottom-6 right-0 w-6 translate-x-1/2 cursor-ew-resize', bar: 'h-8 w-1' },
];

/**
 * Interactive crop frame drawn over the full (uncropped) preview. Works with touch and mouse:
 * drag inside to move, drag the corners (or edges, when the ratio is free) to resize.
 */
export function CropOverlay({
  crop: committedCrop,
  ratio,
  onChange,
  onCommit,
  canvasRef,
  containerRef,
}: CropOverlayProps) {
  const [box, setBox] = useState<Box | null>(null);
  // The frame follows the finger immediately; the document is updated by the parent as we go.
  const [liveCrop, setLiveCrop] = useState<CropRect | null>(null);
  const crop = liveCrop ?? committedCrop;
  const dragRef = useRef<{
    handle: HandleId;
    startX: number;
    startY: number;
    start: PxRect;
    latest: CropRect;
  } | null>(null);
  const cropRef = useRef(crop);
  cropRef.current = crop;

  // Follow the displayed image: it changes size with the window, the panel and each new render.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) {
      return;
    }
    const measure = () => {
      const c = canvas.getBoundingClientRect();
      const p = container.getBoundingClientRect();
      if (c.width < 1 || c.height < 1) {
        return;
      }
      setBox((prev) => {
        const next = { left: c.left - p.left, top: c.top - p.top, width: c.width, height: c.height };
        if (
          prev &&
          Math.abs(prev.left - next.left) < 0.5 &&
          Math.abs(prev.top - next.top) < 0.5 &&
          Math.abs(prev.width - next.width) < 0.5 &&
          Math.abs(prev.height - next.height) < 0.5
        ) {
          return prev;
        }
        return next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    observer.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [canvasRef, containerRef]);

  const handlePointerDown = useCallback(
    (handle: HandleId) => (event: ReactPointerEvent<HTMLElement>) => {
      if (!box) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      const c = cropRef.current;
      dragRef.current = {
        handle,
        startX: event.clientX,
        startY: event.clientY,
        start: { x: c.x * box.width, y: c.y * box.height, w: c.w * box.width, h: c.h * box.height },
        latest: c,
      };
    },
    [box],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag || !box) {
        return;
      }
      const next = resizeCrop(
        drag.handle,
        drag.start,
        event.clientX - drag.startX,
        event.clientY - drag.startY,
        box,
        ratio,
      );
      drag.latest = toNormalized(next, box);
      setLiveCrop(drag.latest);
      onChange(drag.latest);
    },
    [box, ratio, onChange],
  );

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      dragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      onCommit(drag.latest);
      setLiveCrop(null);
    },
    [onCommit],
  );

  if (!box) {
    return null;
  }

  const frame = {
    left: crop.x * box.width,
    top: crop.y * box.height,
    width: crop.w * box.width,
    height: crop.h * box.height,
  };
  const dragProps = {
    onPointerMove: handlePointerMove,
    onPointerUp: finishDrag,
    onPointerCancel: finishDrag,
  };

  return (
    <div
      className="pointer-events-none absolute select-none"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {/* Darkens everything outside the frame, clipped to the image. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute"
          style={{ ...frame, boxShadow: '0 0 0 9999px rgba(17,17,17,0.55)' }}
        />
      </div>
      <div
        className="pointer-events-auto absolute border border-[#FFFFFF] cursor-move"
        style={{
          ...frame,
          outline: '1px solid #111111',
          touchAction: 'none',
        }}
        onPointerDown={handlePointerDown('move')}
        {...dragProps}
      >
        {/* Rule-of-thirds guides */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute left-1/3 top-0 bottom-0 w-px bg-[#FFFFFF]/50" />
          <div className="absolute left-2/3 top-0 bottom-0 w-px bg-[#FFFFFF]/50" />
          <div className="absolute top-1/3 left-0 right-0 h-px bg-[#FFFFFF]/50" />
          <div className="absolute top-2/3 left-0 right-0 h-px bg-[#FFFFFF]/50" />
        </div>

        {ratio === null
          ? EDGES.map((edge) => (
              <div
                key={edge.id}
                className={`absolute flex items-center justify-center ${edge.className}`}
                style={{ touchAction: 'none' }}
                onPointerDown={handlePointerDown(edge.id)}
                {...dragProps}
              >
                <span className={`pointer-events-none bg-[#FFFFFF] border border-[#111111] ${edge.bar}`} />
              </div>
            ))
          : null}

        {CORNERS.map((corner) => (
          <div
            key={corner.id}
            className={`absolute flex h-10 w-10 items-center justify-center ${corner.className}`}
            style={{ touchAction: 'none' }}
            onPointerDown={handlePointerDown(corner.id)}
            {...dragProps}
          >
            <span className="pointer-events-none h-3.5 w-3.5 bg-[#FFFFFF] border border-[#111111]" />
          </div>
        ))}
      </div>
    </div>
  );
}
