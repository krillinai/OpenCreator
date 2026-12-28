import {
  imageGenerationSizes,
  type ImageGenerationAsset,
  type ImageGenerationResult,
  type PublicErrorFacts,
  type RuntimeErrorCode
} from '@opencreator/protocol';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isRecord } from '../creator-services/upstream-fetch.js';
const SAFE_RESULT_ID = /^[A-Za-z0-9_-]{12,64}$/;
const imageProviders = ['openai', 'jimeng', 'kling', 'gemini', 'codex-native'] as const;

export type ImageGenerationService = {
  get(id: string): Promise<ImageGenerationResult>;
  read(id: string, index: number): Promise<{
    result: ImageGenerationResult;
    asset: ImageGenerationAsset;
    content: Buffer;
  }>;
};

export class ImageGenerationError extends Error {
  constructor(
    readonly code: Extract<RuntimeErrorCode,
      | 'VALIDATION_FAILED'
      | 'IMAGE_GENERATION_RESULT_NOT_FOUND'
      | 'IMAGE_GENERATION_STORAGE_FAILED'>,
    message: string,
    readonly statusCode: number,
    readonly publicFacts?: PublicErrorFacts
  ) {
    super(message);
    this.name = 'ImageGenerationError';
  }
}

export function createImageGenerationService(input: {
  dataDir: string;
}): ImageGenerationService {
  const rootDir = resolve(input.dataDir, 'image-generation');

  async function get(id: string): Promise<ImageGenerationResult> {
    validateResultId(id);
    try {
      const value = JSON.parse(await readFile(metadataPath(id), 'utf8')) as unknown;
      if (!isImageGenerationResult(value) || value.id !== id) throw new Error('invalid metadata');
      return value;
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new ImageGenerationError('IMAGE_GENERATION_RESULT_NOT_FOUND', 'Image result was not found', 404);
      }
      if (error instanceof ImageGenerationError) throw error;
      throw new ImageGenerationError('IMAGE_GENERATION_STORAGE_FAILED', 'Image result metadata is unavailable', 500);
    }
  }

  return {
    get,
    async read(id, index) {
      const result = await get(id);
      const asset = result.images.find(item => item.index === index);
      if (!asset) {
        throw new ImageGenerationError('IMAGE_GENERATION_RESULT_NOT_FOUND', 'Generated image was not found', 404);
      }
      try {
        return { result, asset, content: await readFile(assetPath(id, asset)) };
      } catch (error) {
        if (isNotFoundError(error)) {
          throw new ImageGenerationError('IMAGE_GENERATION_RESULT_NOT_FOUND', 'Generated image was not found', 404);
        }
        throw new ImageGenerationError('IMAGE_GENERATION_STORAGE_FAILED', 'Generated image is unavailable', 500);
      }
    }
  };

  function resultDir(id: string) {
    return resolve(rootDir, id);
  }

  function metadataPath(id: string) {
    return resolve(resultDir(id), 'result.json');
  }

  function assetPath(id: string, asset: Pick<ImageGenerationAsset, 'index' | 'mime'>) {
    return resolve(resultDir(id), `${asset.index}.${extensionForMime(asset.mime)}`);
  }
}

function validateResultId(id: string) {
  if (!SAFE_RESULT_ID.test(id)) {
    throw new ImageGenerationError('VALIDATION_FAILED', 'result id is invalid', 400);
  }
}

function extensionForMime(mime: ImageGenerationAsset['mime']) {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

function isImageGenerationResult(value: unknown): value is ImageGenerationResult {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.prompt === 'string'
    && (imageProviders as readonly unknown[]).includes(value.provider)
    && typeof value.model === 'string'
    && (imageGenerationSizes as readonly unknown[]).includes(value.imageSize)
    && (value.quality === 'low' || value.quality === 'medium' || value.quality === 'high')
    && typeof value.count === 'number'
    && Array.isArray(value.images)
    && value.images.every(isImageAsset)
    && typeof value.createdAt === 'string';
}

function isImageAsset(value: unknown): value is ImageGenerationAsset {
  return isRecord(value)
    && typeof value.index === 'number'
    && typeof value.fileName === 'string'
    && (value.mime === 'image/png' || value.mime === 'image/jpeg' || value.mime === 'image/webp')
    && typeof value.size === 'number';
}

function isNotFoundError(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT';
}
