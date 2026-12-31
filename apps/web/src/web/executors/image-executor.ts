import type { CreatorJob } from '@opencreator/protocol';
import { generationGateway } from '../adapters/web-gateway-http.js';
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

async function decodeImage(item: { b64_json: string; mime_type?: string }, format?: string) {
  if (!item.b64_json) throw new Error('missing_image');
  const mime = item.mime_type ?? (item.b64_json.startsWith('/9j/') ? 'image/jpeg'
    : item.b64_json.startsWith('UklG') ? 'image/webp' : `image/${format || 'png'}`);
  if (!/^image\/(png|jpeg|webp)$/.test(mime)) throw new Error('invalid_image');
  const data = fetch(`data:${mime};base64,${item.b64_json}`).then(response => response.blob());
  item.b64_json = '';
  return data;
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
      return await Promise.all(response.data.map(item => decodeImage(item, response.output_format)));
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
