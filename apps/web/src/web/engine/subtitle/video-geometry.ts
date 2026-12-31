export type VideoOrientation = 'landscape' | 'portrait' | 'square';

export function getContainedVideoRect(containerWidth: number, containerHeight: number, videoWidth: number, videoHeight: number) {
  const scale = Math.min(containerWidth / videoWidth, containerHeight / videoHeight);
  const width = videoWidth * scale, height = videoHeight * scale;
  return { left: (containerWidth - width) / 2, top: (containerHeight - height) / 2, width, height, scale };
}

export interface VideoDimensionInput {
  displayWidth?: number;
  displayHeight?: number;
  codedWidth?: number;
  codedHeight?: number;
  rotation?: number;
  maxLongEdge?: number;
}

export interface TargetVideoDimensions {
  sourceDisplayWidth: number;
  sourceDisplayHeight: number;
  width: number;
  height: number;
  scaleFactor: number;
  wasScaled: boolean;
  wasEvenAdjusted: boolean;
  orientation: VideoOrientation;
}

export function toEvenDimension(value: number): number {
  const floored = Math.floor(Number.isFinite(value) ? value : 2);
  return Math.max(2, floored & ~1);
}

/**
 * Computes H.264-safe target dimensions:
 * 1. Respects display orientation (prefers displayWidth/displayHeight; falls back to coded + rotation).
 * 2. Caps longest edge at maxLongEdge (default 1920 / 1080p envelope) proportionally.
 * 3. Forces width and height to even integers >= 2 (w & ~1, h & ~1) so VideoEncoder never throws on odd sizes.
 */
export function computeTargetDimensions(input: VideoDimensionInput): TargetVideoDimensions {
  const maxLongEdge = input.maxLongEdge ?? 1920;
  const rot = (((input.rotation ?? 0) % 360) + 360) % 360;
  const swappedByRotation = rot === 90 || rot === 270;

  let rawDisplayW = input.displayWidth;
  let rawDisplayH = input.displayHeight;

  if (!rawDisplayW || !rawDisplayH) {
    const codedW = input.codedWidth ?? 1280;
    const codedH = input.codedHeight ?? 720;
    rawDisplayW = swappedByRotation ? codedH : codedW;
    rawDisplayH = swappedByRotation ? codedW : codedH;
  }

  const sourceDisplayWidth = Math.max(1, Math.round(rawDisplayW));
  const sourceDisplayHeight = Math.max(1, Math.round(rawDisplayH));

  const longEdge = Math.max(sourceDisplayWidth, sourceDisplayHeight);
  const scaleFactor = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
  const wasScaled = scaleFactor < 1;

  const scaledW = sourceDisplayWidth * scaleFactor;
  const scaledH = sourceDisplayHeight * scaleFactor;

  const width = toEvenDimension(scaledW);
  const height = toEvenDimension(scaledH);
  const wasEvenAdjusted = width !== Math.round(scaledW) || height !== Math.round(scaledH);

  const orientation: VideoOrientation =
    width > height ? 'landscape' : height > width ? 'portrait' : 'square';

  return {
    sourceDisplayWidth,
    sourceDisplayHeight,
    width,
    height,
    scaleFactor,
    wasScaled,
    wasEvenAdjusted,
    orientation
  };
}

export interface FrameTimingInput {
  timestamp: number;
  duration: number;
  previousTimestamp: number | null;
  fallbackDuration?: number;
}

export interface NormalizedFrameTiming {
  timestamp: number;
  duration: number;
  adjustedTimestamp: boolean;
  adjustedDuration: boolean;
}

const MIN_FRAME_STEP_SEC = 0.0005;

/**
 * Guards VFR / malformed frame timestamps and zero/negative final-frame durations
 * before passing into Mediabunny CanvasSource.add(timestamp, duration).
 */
export function normalizeFrameTiming(input: FrameTimingInput): NormalizedFrameTiming {
  const fallbackDuration =
    input.fallbackDuration && Number.isFinite(input.fallbackDuration) && input.fallbackDuration > 0
      ? input.fallbackDuration
      : 1 / 30;

  let timestamp = Number.isFinite(input.timestamp) ? input.timestamp : 0;
  let adjustedTimestamp = false;

  if (timestamp < 0) {
    timestamp = 0;
    adjustedTimestamp = true;
  }

  if (input.previousTimestamp !== null && timestamp <= input.previousTimestamp) {
    timestamp = Number((input.previousTimestamp + MIN_FRAME_STEP_SEC).toFixed(6));
    adjustedTimestamp = true;
  }

  let duration = input.duration;
  let adjustedDuration = false;
  if (!Number.isFinite(duration) || duration <= 0) {
    duration = fallbackDuration;
    adjustedDuration = true;
  } else if (duration < MIN_FRAME_STEP_SEC) {
    duration = MIN_FRAME_STEP_SEC;
    adjustedDuration = true;
  }

  return {
    timestamp,
    duration,
    adjustedTimestamp,
    adjustedDuration
  };
}
