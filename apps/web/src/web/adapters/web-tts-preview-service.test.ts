import { Blob as NativeBlob, File as NativeFile } from 'node:buffer';
import { beforeEach as beforeBinaryTest } from 'vitest';
beforeBinaryTest(() => {
  vi.stubGlobal('Blob', NativeBlob);
  vi.stubGlobal('File', NativeFile);
});
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('joins profiles by model and voice, sharing concurrent and subsequent requests', async () => {
  const fetch = vi.fn(async (url: string) => url.includes('/languages?')
    ? Response.json({ voices: { a: ['zh', 'en', 'en'], b: ['ja'] } })
    : Response.json({ models: [
      { modality: 'speech', id: 'tts-1', voiceProfiles: { a: { name: 'Wrong' } } },
      { modality: 'speech', id: 'grok-tts', defaultVoice: 'a', voiceProfiles: {
        a: { name: 'Alice', gender: 'female', traits: { zh: ['温暖'] }, useCases: { en: ['Narration'] }, description: { zh: '自然' } },
        ghost: { name: 'Missing' }
      } }
    ] }));
  vi.stubGlobal('fetch', fetch);
  const { getTtsVoices } = await import('./web-tts-preview-service.js');
  const first = getTtsVoices('grok-tts');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(getTtsVoices('grok-tts')).toBe(first);
  expect(await first).toMatchObject([
    { id: 'a', name: 'Alice', gender: 'female', recommended: true, previewLanguages: ['zh', 'en'],
      traits: { zh: ['温暖'] }, useCases: { en: ['Narration'] }, description: { zh: '自然' } },
    { id: 'b', name: 'B', previewLanguages: ['ja'] }
  ]);
  expect(await getTtsVoices('grok-tts')).toBe(await first);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith('/api/v1/models/catalog?sizeLabels=1', expect.objectContaining({ credentials: 'omit' }));
});

it('keeps previewable voices if the optional catalog fails, and allows a metadata refresh', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ voices: { calm: ['en'] } }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ models: [{ modality: 'speech', id: 'tts-1', voiceProfiles: [{ voiceId: 'calm', traits: ['Soft'] }] }] }));
  vi.stubGlobal('fetch', fetch);
  const { getTtsVoices } = await import('./web-tts-preview-service.js');
  expect(await getTtsVoices('tts-1')).toMatchObject([{ id: 'calm', name: 'Calm', previewLanguages: ['en'] }]);
  expect(await getTtsVoices('tts-1', true)).toMatchObject([{ traits: { en: ['Soft'] } }]);
});

it('resolves public speech aliases by exact ID, normalized name, then unique preview overlap', async () => {
  const profile = { gender: 'male', traits: { zh: ['自然'] }, useCases: { en: ['News'] },
    description: { zh: '清晰自然' }, recommended: true };
  const alias = { modality: 'speech', id: 'oc_0123456789abcdef', name: '88api/Grok TTS',
    voices: ['castor'], voiceProfiles: { castor: profile } };
  const other = { ...alias, name: 'Other', id: 'grok-tts', voiceProfiles: { castor: { name: 'Exact' } } };
  const models = [{ ...other, modality: 'video' }, alias];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.includes('/languages?')
    ? { voices: { castor: ['zh'], eve: ['en'] } } : { models })));
  const { getTtsVoices } = await import('./web-tts-preview-service.js');
  const voice = async () => (await getTtsVoices('grok-tts', true))[0];
  expect(await voice()).toMatchObject({ ...profile, id: 'castor', name: 'Castor' });
  models.push(other);
  expect(await voice()).toMatchObject({ name: 'Exact' });
  other.id = 'oc_other';
  expect(await voice()).toMatchObject(profile);
  alias.name = 'Unnamed';
  expect((await voice())?.gender).toBeUndefined();
  models.pop();
  expect(await voice()).toMatchObject(profile);
});

it('evicts failed language requests for retry', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(Response.json({ models: [] }))
    .mockResolvedValueOnce(Response.json({ voices: { retry: ['zh'] } })));
  const { getTtsVoices } = await import('./web-tts-preview-service.js');
  await expect(getTtsVoices('grok-tts')).rejects.toThrow('network');
  expect(await getTtsVoices('grok-tts')).toMatchObject([{ id: 'retry' }]);
});

it('retrieves the public preview as a blob with escaped voice parameters', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('sample'));
  vi.stubGlobal('fetch', fetch);
  const { previewTtsVoice } = await import('./web-tts-preview-service.js');
  const blob = await previewTtsVoice({ model: 'grok-tts', voiceId: 'a&b', language: 'zh' });
  expect(await blob.text()).toBe('sample');
  expect(fetch).toHaveBeenCalledWith('/api/v1/voice-previews?model=grok-tts&voice=a%26b&language=zh',
    expect.objectContaining({ credentials: 'omit' }));
});

it('adapts public voices and audio to the shared voice picker interface', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('languages?')) return Response.json({ voices: { clara: ['es'] } });
    if (url.includes('catalog?')) return Response.json({ models: [] });
    return new Response('sample', { headers: { 'Content-Type': 'audio/mpeg' } });
  }));
  const { webTtsPreviewService } = await import('./web-tts-preview-service.js');
  expect(await webTtsPreviewService.getTtsVoices('openai', 'tts-1')).toMatchObject({
    provider: 'openai', model: 'tts-1', voices: [{ id: 'clara', provider: 'openai', previewLanguages: ['es'] }]
  });
  const response = await webTtsPreviewService.previewTtsVoice({ provider: 'openai', model: 'tts-1', voiceId: 'clara' });
  expect(response.headers.get('content-type')).toBe('audio/mpeg');
  expect(await response.text()).toBe('sample');
});
