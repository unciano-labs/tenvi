'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import {
  Crop,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Loader2,
  Check,
  Move,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  clampZoom,
  clampNormalizedPan,
  computeCropDrawRect,
} from '@/lib/savings/qrCrop';

interface QrImageCropperProps {
  imageUrl: string;
  fileName?: string;
  onConfirmCropped: (croppedFile: File) => void | Promise<void>;
  onUseOriginal?: () => void | Promise<void>;
  onCancel: () => void;
  confirmLabel?: string;
  isBusy?: boolean;
}

const EXPORT_CANVAS_SIZE = 1024;

export function QrImageCropper({
  imageUrl,
  fileName = 'qr-code.png',
  onConfirmCropped,
  onUseOriginal,
  onCancel,
  confirmLabel = 'Apply crop',
  isBusy = false,
}: QrImageCropperProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  const [viewportSize, setViewportSize] = useState(280);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ panX: 0, panY: 0 });
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    setNaturalSize(null);
    setLoadError(false);
    setZoom(1);
    setPan({ panX: 0, panY: 0 });
  }, [imageUrl]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const width = el.clientWidth;
      if (width > 0) setViewportSize(width);
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
  }, []);

  const updateZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = clampZoom(nextZoomRaw);
      setZoom(nextZoom);
      if (naturalSize) {
        setPan((prev) =>
          clampNormalizedPan({
            naturalWidth: naturalSize.w,
            naturalHeight: naturalSize.h,
            zoom: nextZoom,
            panX: prev.panX,
            panY: prev.panY,
          })
        );
      }
    },
    [naturalSize]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isBusy || isExporting || loadError || !naturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.panX,
      startPanY: pan.panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !naturalSize) return;

    const deltaX = (e.clientX - drag.startX) / Math.max(1, viewportSize);
    const deltaY = (e.clientY - drag.startY) / Math.max(1, viewportSize);

    setPan(
      clampNormalizedPan({
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
        zoom,
        panX: drag.startPanX + deltaX,
        panY: drag.startPanY + deltaY,
      })
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleReset = () => {
    setZoom(1);
    setPan({ panX: 0, panY: 0 });
  };

  const handleConfirmCrop = async () => {
    const imgEl = imgRef.current;
    if (!imgEl || !naturalSize) {
      toast.error('Image is still loading.');
      return;
    }

    setIsExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = EXPORT_CANVAS_SIZE;
      canvas.height = EXPORT_CANVAS_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable');
      }

      // Pure white quiet-zone background so QR edges always stay scannable
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, EXPORT_CANVAS_SIZE, EXPORT_CANVAS_SIZE);

      const rect = computeCropDrawRect({
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
        targetSize: EXPORT_CANVAS_SIZE,
        zoom,
        panX: pan.panX,
        panY: pan.panY,
      });

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(imgEl, rect.dx, rect.dy, rect.dw, rect.dh);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) {
        throw new Error('Failed to export cropped PNG');
      }

      const cleanBase =
        fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'qr-code';
      const croppedFile = new File([blob], `${cleanBase}-cropped.png`, {
        type: 'image/png',
      });

      await onConfirmCropped(croppedFile);
    } catch {
      toast.error('Unable to crop this image in your browser. Try using the original image.');
    } finally {
      setIsExporting(false);
    }
  };

  const drawRect = naturalSize
    ? computeCropDrawRect({
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
        targetSize: viewportSize,
        zoom,
        panX: pan.panX,
        panY: pan.panY,
      })
    : null;

  const busy = isBusy || isExporting;

  return (
    <div className="rounded-3xl bg-muted/50 p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Crop className="size-4 text-primary shrink-0" />
          <span className="text-sm font-semibold text-foreground truncate">
            Crop QR code
          </span>
        </div>
        <button
          type="button"
          onClick={handleReset}
          disabled={busy || loadError}
          className="no-spring inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="size-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Square Interactive Crop Viewport */}
      {loadError ? (
        <div className="rounded-2xl bg-card p-6 text-center space-y-2">
          <p className="text-sm font-medium text-foreground">
            Preview crop is unavailable for this image format
          </p>
          <p className="text-xs text-muted-foreground">
            You can still upload the original image directly.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div
            ref={viewportRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative aspect-square w-full max-w-[280px] sm:max-w-[300px] mx-auto rounded-2xl bg-white shadow-card overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing"
          >
            <img
              ref={imgRef}
              src={imageUrl}
              alt="QR image crop preview"
              draggable={false}
              onLoad={(e) => {
                const target = e.currentTarget;
                if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                  setNaturalSize({ w: target.naturalWidth, h: target.naturalHeight });
                }
              }}
              onError={() => setLoadError(true)}
              style={
                drawRect
                  ? {
                      position: 'absolute',
                      left: `${drawRect.dx}px`,
                      top: `${drawRect.dy}px`,
                      width: `${drawRect.dw}px`,
                      height: `${drawRect.dh}px`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }
                  : {
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                    }
              }
              className="pointer-events-none select-none"
            />

            {/* Minimal Corner Crop Guides */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-3">
              <span className="absolute top-0 left-0 h-0.5 w-5 rounded-full bg-primary/70" />
              <span className="absolute top-0 left-0 h-5 w-0.5 rounded-full bg-primary/70" />
              <span className="absolute top-0 right-0 h-0.5 w-5 rounded-full bg-primary/70" />
              <span className="absolute top-0 right-0 h-5 w-0.5 rounded-full bg-primary/70" />
              <span className="absolute bottom-0 left-0 h-0.5 w-5 rounded-full bg-primary/70" />
              <span className="absolute bottom-0 left-0 h-5 w-0.5 rounded-full bg-primary/70" />
              <span className="absolute bottom-0 right-0 h-0.5 w-5 rounded-full bg-primary/70" />
              <span className="absolute bottom-0 right-0 h-5 w-0.5 rounded-full bg-primary/70" />
            </div>
          </div>

          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Move className="size-3.5 shrink-0" />
            <span>Drag to position · Zoom to frame just the QR</span>
          </p>

          {/* Zoom Slider Control */}
          <div className="flex items-center gap-2 max-w-[300px] mx-auto pt-0.5">
            <button
              type="button"
              disabled={busy || zoom <= 1}
              onClick={() => updateZoom(zoom - 0.25)}
              className="no-spring size-10 shrink-0 rounded-xl bg-card shadow-xs flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
              aria-label="Zoom out"
            >
              <ZoomOut className="size-4" />
            </button>

            <input
              type="range"
              min={1}
              max={5}
              step={0.05}
              value={zoom}
              disabled={busy}
              onChange={(e) => updateZoom(parseFloat(e.target.value))}
              aria-label="Zoom QR image"
              className="w-full accent-primary cursor-pointer h-6"
            />

            <button
              type="button"
              disabled={busy || zoom >= 5}
              onClick={() => updateZoom(zoom + 0.25)}
              className="no-spring size-10 shrink-0 rounded-xl bg-card shadow-xs flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40 cursor-pointer"
              aria-label="Zoom in"
            >
              <ZoomIn className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-col sm:flex-row gap-2 pt-1">
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={busy}
          className="min-h-11 sm:min-h-10 font-medium"
        >
          Cancel
        </Button>

        {onUseOriginal && (
          <Button
            type="button"
            variant="soft"
            onClick={() => void onUseOriginal()}
            disabled={busy}
            className="min-h-11 sm:min-h-10 sm:flex-1 font-semibold"
          >
            Use original
          </Button>
        )}

        {!loadError && (
          <Button
            type="button"
            onClick={() => void handleConfirmCrop()}
            disabled={busy || !naturalSize}
            className="min-h-12 sm:min-h-10 sm:flex-1 font-semibold gap-1.5"
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Check className="size-4" />
            )}
            <span>{busy ? 'Saving...' : confirmLabel}</span>
          </Button>
        )}
      </div>
    </div>
  );
}
