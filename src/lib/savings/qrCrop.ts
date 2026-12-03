/**
 * Pure math helpers for square QR image cropping and panning.
 * Coordinates are normalized to the square viewport size so preview and canvas export match 1:1.
 */

export interface CropDrawRect {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function clampZoom(zoom: number, min = 1, max = 5): number {
  if (!Number.isFinite(zoom)) return min;
  return Math.min(max, Math.max(min, Number(zoom.toFixed(3))));
}

/**
 * Computes normalized pan bounds so the image cannot be dragged completely out of frame.
 */
export function clampNormalizedPan(params: {
  naturalWidth: number;
  naturalHeight: number;
  zoom: number;
  panX: number;
  panY: number;
}): { panX: number; panY: number } {
  const { naturalWidth, naturalHeight, zoom, panX, panY } = params;
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { panX: 0, panY: 0 };
  }

  const baseScale = Math.min(1 / naturalWidth, 1 / naturalHeight);
  const normW = naturalWidth * baseScale * zoom;
  const normH = naturalHeight * baseScale * zoom;

  // Keep at least 35% of the crop box overlapping the image edge
  const maxPanX = Math.max(0.15, (normW - 0.35) / 2);
  const maxPanY = Math.max(0.15, (normH - 0.35) / 2);

  return {
    panX: Math.min(maxPanX, Math.max(-maxPanX, Number.isFinite(panX) ? panX : 0)),
    panY: Math.min(maxPanY, Math.max(-maxPanY, Number.isFinite(panY) ? panY : 0)),
  };
}

/**
 * Computes exact drawImage rectangle for a square surface of size `targetSize`.
 */
export function computeCropDrawRect(params: {
  naturalWidth: number;
  naturalHeight: number;
  targetSize: number;
  zoom: number;
  panX: number;
  panY: number;
}): CropDrawRect {
  const { naturalWidth, naturalHeight, targetSize, zoom, panX, panY } = params;
  if (naturalWidth <= 0 || naturalHeight <= 0 || targetSize <= 0) {
    return { dx: 0, dy: 0, dw: 0, dh: 0 };
  }

  const baseScale = Math.min(targetSize / naturalWidth, targetSize / naturalHeight);
  const dw = naturalWidth * baseScale * zoom;
  const dh = naturalHeight * baseScale * zoom;
  const dx = (targetSize - dw) / 2 + panX * targetSize;
  const dy = (targetSize - dh) / 2 + panY * targetSize;

  return { dx, dy, dw, dh };
}
