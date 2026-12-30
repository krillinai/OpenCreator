import type { GatewayModel, VideoGenerationReference } from '@opencreator/protocol';
import { describe, expect, it } from 'vitest';
import { videoReferenceIssue } from './OfficialVideoReferences.js';
import { reconcileVideoGenerationSettings } from './video-generation-reconcile.js';

const imageRef: VideoGenerationReference = {
  role: 'image',
  fileName: 'ref.png',
  assetId: `ocasset_${'a'.repeat(48)}`
};
const extraImageRef: VideoGenerationReference = {
  role: 'image',
  fileName: 'ref2.png',
  assetId: `ocasset_${'b'.repeat(48)}`
};
const videoRef: VideoGenerationReference = {
  role: 'video',
  fileName: 'clip.mp4',
  assetId: `ocasset_${'c'.repeat(48)}`
};

describe('reconcileVideoGenerationSettings', () => {
  it('clears official references and generateAudio when switching to local provider', () => {
    const result = reconcileVideoGenerationSettings({
      usingOfficial: false,
      provider: 'veo',
      size: '1024x1024',
      duration: 10,
      hasLegacyReferenceImage: true,
      videoReferences: [imageRef, videoRef],
      generateAudio: true,
      preserveLegacyLocalVeoSquare: false
    });
    expect(result.videoReferences).toEqual([]);
    expect(result.generateAudio).toBeNull();
    expect(result.size).toBe('1280x720');
    expect(result.duration).toBe(8);
    expect(result.clearReferenceImage).toBe(false);
    expect(result.adjustedFields).toEqual(expect.arrayContaining(['references', 'generateAudio', 'size', 'duration']));
  });

  it('preserves legacy local Veo square draft only when requested', () => {
    const result = reconcileVideoGenerationSettings({
      usingOfficial: false,
      provider: 'veo',
      size: '1024x1024',
      duration: 8,
      hasLegacyReferenceImage: false,
      videoReferences: [],
      preserveLegacyLocalVeoSquare: true
    });
    expect(result.size).toBe('1024x1024');
    expect(result.adjusted).toBe(false);
  });

  it('reconciles size by aspect ratio, closest duration, and drops unsupported references on official switch', () => {
    const textOnlyModel: GatewayModel = {
      id: 'vendor/text-only',
      modality: 'video',
      capabilities: ['generate'],
      sizes: ['480p@16:9', '720p@9:16'],
      durations: [4, 6, 12],
      videoOptions: {
        profile: 'sd',
        maxImages: 0,
        maxVideos: 0,
        maxAudios: 0,
        firstLastFrames: false,
        framesExclusive: false,
        generateAudio: false
      }
    };
    const result = reconcileVideoGenerationSettings({
      usingOfficial: true,
      provider: 'seedance',
      officialModel: textOnlyModel,
      size: '720x1280',
      duration: 5,
      hasLegacyReferenceImage: true,
      videoReferences: [imageRef, videoRef],
      generateAudio: true
    });
    expect(result.size).toBe('720p@9:16');
    expect(result.duration).toBe(4);
    expect(result.clearReferenceImage).toBe(true);
    expect(result.videoReferences).toEqual([]);
    expect(result.generateAudio).toBeNull();
  });

  it('keeps images up to the target model limit and applies reference duration', () => {
    const model: GatewayModel = {
      id: 'vendor/i2v',
      modality: 'video',
      capabilities: ['generate', 'image_to_video'],
      sizes: ['720p@16:9'],
      durations: [4, 5, 8],
      videoOptions: {
        profile: 'sd',
        maxImages: 2,
        maxVideos: 0,
        maxAudios: 0,
        firstLastFrames: false,
        framesExclusive: false,
        generateAudio: true,
        referenceDuration: 5
      }
    };
    const result = reconcileVideoGenerationSettings({
      usingOfficial: true,
      provider: 'seedance',
      officialModel: model,
      size: '1280x720',
      duration: 8,
      hasLegacyReferenceImage: false,
      videoReferences: [imageRef, extraImageRef, { ...imageRef, assetId: 'ocasset_' + 'd'.repeat(48) }, videoRef],
      generateAudio: undefined
    });
    expect(result.size).toBe('720p@16:9');
    expect(result.duration).toBe(5);
    expect(result.videoReferences).toEqual([imageRef, extraImageRef]);
    expect(result.clearReferenceImage).toBe(false);
    expect(result.generateAudio).toBe(true);
  });

  it('keeps ordered images and drops non-image references for official video models', () => {
    const model: GatewayModel = {
      id: 'vendor/omni',
      modality: 'video',
      capabilities: ['image_to_video'],
      sizes: ['1280x720'],
      durations: [5],
      videoOptions: {
        profile: 'sd',
        maxImages: 4,
        maxVideos: 2,
        maxAudios: 1,
        firstLastFrames: true,
        framesExclusive: true,
        generateAudio: false
      }
    };
    const result = reconcileVideoGenerationSettings({
      usingOfficial: true,
      provider: 'seedance',
      officialModel: model,
      size: '1280x720',
      duration: 5,
      hasLegacyReferenceImage: false,
      videoReferences: [imageRef, extraImageRef, videoRef],
      generateAudio: null
    });
    expect(result.videoReferences).toEqual([imageRef, extraImageRef]);
    expect(result.clearReferenceImage).toBe(false);
    expect(result.adjustedFields).toEqual(['references']);
  });

  it('keeps one image that passes videoReferenceIssue when an i2v model omits videoOptions', () => {
    const model: GatewayModel = {
      id: 'vendor/legacy-i2v',
      modality: 'video',
      capabilities: ['generate', 'image_to_video'],
      sizes: ['1280x720'],
      durations: [5]
    };
    const result = reconcileVideoGenerationSettings({
      usingOfficial: true,
      provider: 'seedance',
      officialModel: model,
      size: '1280x720',
      duration: 5,
      hasLegacyReferenceImage: false,
      videoReferences: [imageRef, extraImageRef, videoRef],
      generateAudio: null
    });
    expect(result.videoReferences).toEqual([imageRef]);
    expect(videoReferenceIssue(model, result.videoReferences, false)).toBeUndefined();
  });
});
