import {
  gatewayVideoSizes,
  googleOmniVideoDurations,
  googleOmniVideoSizes,
  videoGenerationSizes,
  type GatewayModel,
  type VideoGenerationDuration,
  type VideoGenerationProvider,
  type VideoGenerationReference,
  type VideoGenerationSize
} from '@opencreator/protocol';
import { videoReferenceIssue } from './OfficialVideoReferences.js';

const LOCAL_PROVIDER_DURATIONS: Record<VideoGenerationProvider, readonly VideoGenerationDuration[]> = {
  seedance: [5, 10],
  kling: [5, 10],
  veo: googleOmniVideoDurations
};

function aspectRatioOf(size: string): string {
  if (size.includes('@')) return size.split('@')[1] ?? '';
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) return '';
  let a = Math.max(1, Number(match[1]));
  let b = Math.max(1, Number(match[2]));
  const width = a;
  const height = b;
  while (b > 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return `${Math.round(width / a)}:${Math.round(height / a)}`;
}

function closestDuration(current: number, allowed: readonly VideoGenerationDuration[]): VideoGenerationDuration {
  let best = allowed[0]!;
  let bestDistance = Math.abs(best - current);
  for (let i = 1; i < allowed.length; i += 1) {
    const candidate = allowed[i]!;
    const distance = Math.abs(candidate - current);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function reconcileOfficialReferences(
  model: GatewayModel,
  references: VideoGenerationReference[],
  hasLegacyImage: boolean
): { references: VideoGenerationReference[]; clearLegacyImage: boolean } {
  const options = model.videoOptions;
  const supportsImageToVideo = model.capabilities.includes('image_to_video')
    && (options ? options.maxImages > 0 : true);
  const clearLegacyImage = hasLegacyImage && !supportsImageToVideo;
  const effectiveLegacyImage = hasLegacyImage && !clearLegacyImage;
  if (!supportsImageToVideo || effectiveLegacyImage) {
    return { references: [], clearLegacyImage };
  }

  // VideoGenerationWorkspace only exposes a single reference image slot,
  // so drop extra images and all non-image refs (video/audio/firstFrame/lastFrame).
  const firstImage = references.find(ref => ref.role === 'image');
  if (!firstImage) {
    return { references: [], clearLegacyImage };
  }
  if (options && videoReferenceIssue(model, [firstImage], false) !== undefined) {
    return { references: [], clearLegacyImage };
  }
  return { references: [firstImage], clearLegacyImage };
}

function sameReferenceList(a: VideoGenerationReference[], b: VideoGenerationReference[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => item.assetId === b[index]?.assetId && item.role === b[index]?.role);
}

export type ReconciledVideoSettings = {
  size: VideoGenerationSize;
  duration: VideoGenerationDuration;
  videoReferences: VideoGenerationReference[];
  clearReferenceImage: boolean;
  generateAudio: boolean | null;
  adjusted: boolean;
  adjustedFields: Array<'size' | 'duration' | 'references' | 'generateAudio'>;
};

export function reconcileVideoGenerationSettings(input: {
  usingOfficial: boolean;
  provider: VideoGenerationProvider;
  officialModel?: GatewayModel;
  size: VideoGenerationSize;
  duration: VideoGenerationDuration;
  hasLegacyReferenceImage: boolean;
  videoReferences: VideoGenerationReference[];
  generateAudio?: boolean | null;
  preserveLegacyLocalVeoSquare?: boolean;
}): ReconciledVideoSettings {
  const adjustedFields: ReconciledVideoSettings['adjustedFields'] = [];

  // 1. Reconcile references and generateAudio first so referenceDuration is accurate.
  let nextReferences: VideoGenerationReference[];
  let clearReferenceImage = false;
  let nextGenerateAudio: boolean | null;
  if (!input.usingOfficial) {
    nextReferences = [];
    nextGenerateAudio = null;
    if (input.videoReferences.length > 0) adjustedFields.push('references');
    if (typeof input.generateAudio === 'boolean') adjustedFields.push('generateAudio');
  } else if (input.officialModel) {
    const refResult = reconcileOfficialReferences(
      input.officialModel,
      input.videoReferences,
      input.hasLegacyReferenceImage
    );
    nextReferences = refResult.references;
    clearReferenceImage = refResult.clearLegacyImage;
    if (clearReferenceImage || !sameReferenceList(nextReferences, input.videoReferences)) {
      adjustedFields.push('references');
    }
    nextGenerateAudio = input.officialModel.videoOptions?.generateAudio
      ? (typeof input.generateAudio === 'boolean' ? input.generateAudio : true)
      : null;
    if (typeof input.generateAudio === 'boolean' && nextGenerateAudio === null) {
      adjustedFields.push('generateAudio');
    }
  } else {
    nextReferences = input.videoReferences;
    nextGenerateAudio = typeof input.generateAudio === 'boolean' ? input.generateAudio : null;
  }

  // 2. Reconcile size to a value supported by the selected model/provider.
  const validSizes: readonly string[] = input.usingOfficial
    ? gatewayVideoSizes(input.officialModel)
    : input.provider === 'veo'
      ? googleOmniVideoSizes
      : videoGenerationSizes;
  let nextSize = input.size;
  const keepLegacyVeoSquare = Boolean(
    input.preserveLegacyLocalVeoSquare
    && !input.usingOfficial
    && input.provider === 'veo'
    && input.size === '1024x1024'
  );
  if (!keepLegacyVeoSquare && validSizes.length > 0 && !validSizes.includes(input.size)) {
    const currentRatio = aspectRatioOf(input.size);
    const sameRatio = currentRatio
      ? validSizes.find(candidate => aspectRatioOf(candidate) === currentRatio)
      : undefined;
    nextSize = (sameRatio ?? validSizes[0]!) as VideoGenerationSize;
    adjustedFields.push('size');
  }

  // 3. Reconcile duration to a value supported by the selected model/provider.
  const hasAnyRefImage = (input.hasLegacyReferenceImage && !clearReferenceImage)
    || nextReferences.some(ref => ref.role === 'image');
  const referenceDuration = input.usingOfficial ? input.officialModel?.videoOptions?.referenceDuration : undefined;
  const validDurations: readonly VideoGenerationDuration[] = input.usingOfficial
    ? (input.officialModel?.durations ?? []).filter(value => !referenceDuration || !hasAnyRefImage || value === referenceDuration)
    : LOCAL_PROVIDER_DURATIONS[input.provider];
  let nextDuration = input.duration;
  if (validDurations.length > 0 && !validDurations.includes(input.duration)) {
    nextDuration = closestDuration(input.duration, validDurations);
    adjustedFields.push('duration');
  }

  return {
    size: nextSize,
    duration: nextDuration,
    videoReferences: nextReferences,
    clearReferenceImage,
    generateAudio: nextGenerateAudio,
    adjusted: adjustedFields.length > 0,
    adjustedFields
  };
}
