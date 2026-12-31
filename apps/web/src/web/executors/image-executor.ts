import type { CreatorJob } from '@opencreator/protocol';
import { generationGateway, type ImageResult } from '../adapters/web-gateway-http.js';
import { webCapabilities } from '../capabilities.js';

export function validateReference(file: Blob, video: boolean) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || !file.size ||
    file.size > (video ? 5 * 1024 * 1024 : webCapabilities.imageMaxUploadBytes)) {
    throw new Error('invalid_reference');
  }
}

export function generationModel(state: CreatorJob['state'], type: 'image' | 'video') {
  const models = state.officialModels;
  const model = models && typeof models === 'object' && !Array.isArray(models) && models[type];
  if (typeof model !== 'string' || !model || model.startsWith('__local_')) throw new Error('invalid_model');
  return model;
}

async function decodeImage(item: ImageResult) {
  const encoded = item.b64_json;
  item.b64_json = '';
  if (!encoded) throw new Error('missing_image');
  const type = item.mime ?? item.mime_type ?? (encoded.startsWith('/9j/') ? 'image/jpeg'
    : encoded.startsWith('UklG') ? 'image/webp' : 'image/png');
  if (!/^image\/(png|jpeg|webp)$/.test(type)) throw new Error('invalid_image');
  const { fromBase64 } = Uint8Array as Uint8ArrayConstructor & {
    fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
  };
  if (fromBase64) return new Blob([fromBase64(encoded)], { type });

  // Keep the temporary binary string bounded and split only between base64 quartets.
  const chunkSize = 256 * 1024;
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array(encoded.length / 4 * 3 - padding);
  let offset = 0;
  for (let start = 0; start < encoded.length; start += chunkSize) {
    if (start) await new Promise(resolve => setTimeout(resolve, 0));
    const chunk = atob(encoded.slice(start, start + chunkSize));
    for (let i = 0; i < chunk.length; i++) bytes[offset++] = chunk.charCodeAt(i);
  }
  if (offset !== bytes.length) throw new Error('invalid_image');
  return new Blob([bytes], { type });
}

// Share the two browser slots across batches, including jobs left running in history.
export function createImageExecutor(send = generationGateway.image) {
  const maxConcurrency = 2;
  const waiting: Array<() => void> = [];
  let slots = maxConcurrency;
  async function candidate(payload: object, key: string) {
    if (slots) slots--;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      const response = await send(payload, key);
      if (!response.data?.length) throw new Error('missing_image');
      return await Promise.all(response.data.map(decodeImage));
    } finally {
      const next = waiting.shift();
      if (next) next();
      else slots++;
    }
  }
  return async (state: CreatorJob['state'], key: string, reference?: Blob) => {
    const fields = {
      model: generationModel(state, 'image'), prompt: String(state.prompt ?? '').trim(), n: 1,
      ...(state.aspectRatio ? { aspect_ratio: state.aspectRatio } : {}),
      ...(state.resolution ? { resolution: state.resolution } : {}),
      ...(state.officialQuality ? { quality: state.officialQuality } : {})
    };
    let payload: object = fields;
    if (reference) {
      validateReference(reference, false);
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.set(name, String(value));
      form.set('image', reference, 'reference.' + reference.type.split('/')[1]);
      payload = form;
    }
    const count = state.candidateCount === 4 || state.candidateCount === 2 ? state.candidateCount : 1;
    const results = await Promise.allSettled(Array.from({ length: count }, (_, i) => candidate(payload, `${key}:${i}`)));
    const images = results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
    if (!images.length && results[0]?.status === 'rejected') throw results[0].reason;
    return { images, partial: results.some(result => result.status === 'rejected') };
  };
}
