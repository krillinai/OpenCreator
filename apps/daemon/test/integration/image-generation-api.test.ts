import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import Fastify, { type FastifyInstance } from 'fastify';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerImageGenerationRoutes } from '../../src/api/routes.image-generation.js';
import type { CreatorServicesConfigStore } from '../../src/creator-services/config-store.js';
import { generateImageContents } from '../../src/image-generation/provider.js';
import { createImageGenerationService } from '../../src/image-generation/service.js';
import { startCodexExec } from '../../src/codex/runner.js';

describe('shared image providers and legacy result reads', () => {
  let server: FastifyInstance;
  let dataDir: string;

  beforeEach(async () => {
    server = Fastify({ logger: false });
    dataDir = await mkdtemp(join(tmpdir(), 'opencreator-image-generation-'));
  });

  afterEach(async () => {
    await server.close();
    await rm(dataDir, { recursive: true, force: true });
  });

  it('serves an existing image result and has no endpoint for creating another', async () => {
    await registerImageGenerationRoutes(server, createImageGenerationService({ dataDir }));
    const id = 'archived-image-123';
    const folder = join(dataDir, 'image-generation', id);
    const content = Buffer.from('saved image');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'result.json'), JSON.stringify({
      id, prompt: 'Old prompt', provider: 'openai', model: 'old-model',
      imageSize: '1024x1024', quality: 'medium', count: 1, createdAt: new Date().toISOString(),
      images: [{ index: 0, fileName: 'old.png', mime: 'image/png', size: content.length }]
    }));
    await writeFile(join(folder, '0.png'), content);
    const created = await server.inject({ method: 'POST', url: '/image-generation/results', payload: {} });
    expect(created.statusCode).toBe(404);
    expect((await server.inject({ url: '/image-generation/results/'+id })).json().result.id).toBe(id);
    const download = await server.inject({ url: '/image-generation/results/'+id+'/content/0' });
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload).toEqual(content);
  });

  it.each([
    { provider: 'gemini' as const, model: 'gemini-3-pro-image-preview', aspectRatio: '16:9', resolution: '4K', modelQuality: undefined, expected: { generationConfig: { imageConfig: { aspectRatio: '16:9', imageSize: '4K' } } } },
    { provider: 'gemini' as const, model: 'gemini-2.5-flash-image', aspectRatio: '21:9', resolution: undefined, modelQuality: undefined, expected: { generationConfig: { imageConfig: { aspectRatio: '21:9' } } } },
    { provider: 'openai' as const, model: 'gpt-image-2', aspectRatio: '16:9', resolution: '2K', modelQuality: 'auto', expected: { size: '2048x1152', quality: 'auto' } },
    { provider: 'openai' as const, model: 'gpt-image-2.5-flare', aspectRatio: '9:16', resolution: '2K', modelQuality: 'xhigh', expected: { size: '1152x2048', quality: 'xhigh' } },
    { provider: 'jimeng' as const, model: 'doubao-seedream-4-0-250828', aspectRatio: '16:9', resolution: '2K', modelQuality: undefined, expected: { size: '2736x1536' } }
  ])('serializes model-specific parameters for $model', async ({ provider, model, aspectRatio, resolution, modelQuality, expected }) => {
    const config = createDefaultCreatorServicesConfig();
    Object.assign(config.image[provider], { model, apiKey: 'test-key' });
    const image = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('image')]).toString('base64');
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(provider === 'gemini'
      ? { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: image } }] } }] }
      : { data: [{ b64_json: image }] }));
    const result = await generateImageContents({
      prompt: 'A city', provider, size: '1024x1024', quality: 'medium', count: 1, aspectRatio, resolution, modelQuality
    }, config, { fetchImpl });
    expect(result.contents).toHaveLength(1);
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject(expected);
    if (provider !== 'openai') expect(body).not.toHaveProperty('quality');
    if (model === 'gemini-2.5-flash-image') expect(body.generationConfig.imageConfig).not.toHaveProperty('imageSize');
  });

  it.each([false, true])('replaces a saved retired model in outgoing image requests (edit=%s)', async edit => {
    const config = createDefaultCreatorServicesConfig();
    config.image.openai = { baseUrl: 'https://images.example.test/v1', apiKey: 'test-key', model: 'gpt-image-1' };
    const content = Buffer.from('image');
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json({ data: [{ b64_json: content.toString('base64') }] }));
    const generated = await generateImageContents({ prompt: 'A city', provider: 'openai', size: '1024x1024', quality: 'medium', count: 1 }, config,
      { fetchImpl, ...(edit ? { referenceImages: [{ content, mime: 'image/png' as const }] } : {}) });
    expect(generated.model).toBe('gpt-image-2');
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(`https://images.example.test/v1/images/${edit ? 'edits' : 'generations'}`);
    const body = fetchImpl.mock.calls[0]?.[1]?.body;
    if (edit) {
      const form = await new Request('http://localhost', { method: 'POST', headers: fetchImpl.mock.calls[0]?.[1]?.headers, body }).formData();
      expect(form.get('model')).toBe('gpt-image-2');
    } else expect(JSON.parse(String(body)).model).toBe('gpt-image-2');
  });

  it('rejects unsupported model parameters before making a paid request', async () => {
    const config = createDefaultCreatorServicesConfig();
    config.image.gemini.apiKey = 'test-key';
    const fetchImpl = vi.fn();
    await expect(generateImageContents({ prompt: 'A city', provider: 'gemini', size: '1024x1024', quality: 'medium', count: 1, resolution: '4K' }, config, { fetchImpl }))
      .rejects.toMatchObject({ code: 'unsupported_capability' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('adds v1 to an OpenAI-compatible image provider path without a version', async () => {
    const config = createDefaultCreatorServicesConfig();
    config.image.openai.apiKey = 'sk-image-test';
    config.image.openai.baseUrl = 'https://images.example.test/draw';
    config.image.openai.model = 'gpt-image-2';
    const image = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('versioned-image')
    ]);
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      data: [{ b64_json: image.toString('base64') }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    await generateImageContents({
      prompt: 'A portrait',
      provider: 'openai',
      size: '1024x1024',
      quality: 'high',
      count: 1
    }, config, { fetchImpl: fetchImpl as typeof fetch });

    expect(String(fetchImpl.mock.calls[0]?.[0]))
      .toBe('https://images.example.test/draw/v1/images/generations');
  });

  it('keeps configured OpenAI endpoints on the OpenAI edit protocol', async () => {
    const config = createDefaultCreatorServicesConfig();
    config.image.openai.apiKey = 'openai-compatible-test';
    config.image.openai.baseUrl = 'https://forward.krillinai.com/v1/images/generations';
    config.image.openai.model = 'gpt-image-2';
    const image = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('openai-compatible-image')
    ]);
    const reference = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('character-reference')
    ]);
    const styleReference = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('style-reference')
    ]);
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      data: [{ b64_json: image.toString('base64') }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const result = await generateImageContents({
      prompt: 'Keep the selected character in a new scene',
      provider: 'openai',
      size: '1536x1024',
      quality: 'medium',
      aspectRatio: '16:9',
      resolution: '2K',
      modelQuality: 'auto',
      count: 1
    }, config, {
      fetchImpl: fetchImpl as typeof fetch,
      referenceImages: [
        { content: reference, mime: 'image/png' },
        { content: styleReference, mime: 'image/png' }
      ]
    });

    expect(result).toMatchObject({ model: 'gpt-image-2' });
    expect(result.contents[0]?.content).toEqual(image);
    expect(String(fetchImpl.mock.calls[0]?.[0]))
      .toBe('https://forward.krillinai.com/v1/images/edits');
    expect(fetchImpl.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer openai-compatible-test',
      'Content-Type': expect.stringContaining('multipart/form-data; boundary=')
    });
    const submitted = new Request('https://images.example.test', { method: 'POST', headers: { 'Content-Type': String((fetchImpl.mock.calls[0]?.[1]?.headers as Record<string, string>)['Content-Type']) }, body: fetchImpl.mock.calls[0]?.[1]?.body });
    const fields = await submitted.formData();
    expect(fields.get('size')).toBe('2048x1152');
    expect(fields.get('quality')).toBe('auto');
    const body = Buffer.from(fetchImpl.mock.calls[0]?.[1]?.body as ArrayBuffer).toString('latin1');
    expect(body).toContain('gpt-image-2');
    expect(body.match(/name="image\[\]"/g)).toHaveLength(2);
    expect(body).not.toContain('name="async"');
    expect(body.indexOf('character-reference')).toBeLessThan(body.indexOf('style-reference'));
  });

  it('sends multiple references as ordered image array fields to OpenAI edits', async () => {
    const config = createDefaultCreatorServicesConfig();
    config.image.openai.apiKey = 'openai-test';
    config.image.openai.baseUrl = 'https://images.example.test/v1';
    const image = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('generated')
    ]);
    const character = Buffer.from('character-reference');
    const style = Buffer.from('style-reference');
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      data: [{ b64_json: image.toString('base64') }]
    }), { status: 200 }));

    await generateImageContents({
      prompt: 'Use character identity then visual style',
      provider: 'openai',
      size: '1536x1024',
      quality: 'medium',
      count: 1
    }, config, {
      fetchImpl: fetchImpl as typeof fetch,
      referenceImages: [
        { content: character, mime: 'image/png' },
        { content: style, mime: 'image/jpeg' }
      ]
    });

    expect(String(fetchImpl.mock.calls[0]?.[0]))
      .toBe('https://images.example.test/v1/images/edits');
    const body = Buffer.from(fetchImpl.mock.calls[0]?.[1]?.body as ArrayBuffer).toString('latin1');
    expect(body.match(/name="image\[\]"/g)).toHaveLength(2);
    expect(body.indexOf('character-reference')).toBeLessThan(body.indexOf('style-reference'));
  });

  it('sends multiple references as ordered Gemini inline data parts', async () => {
    const config = createDefaultCreatorServicesConfig();
    config.image.gemini.apiKey = 'gemini-test';
    config.image.gemini.baseUrl = 'https://gemini.example.test/v1beta';
    const image = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('gemini-result')
    ]);
    const references = [Buffer.from('character'), Buffer.from('style')];
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: image.toString('base64') } }] } }]
    }), { status: 200 }));

    await generateImageContents({
      prompt: 'Use ordered references',
      provider: 'gemini',
      size: '1536x1024',
      quality: 'medium',
      count: 1
    }, config, {
      fetchImpl: fetchImpl as typeof fetch,
      referenceImages: references.map(content => ({ content, mime: 'image/png' as const }))
    });

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.contents[0].parts.slice(0, 2)).toEqual(references.map(content => ({
      inlineData: { mimeType: 'image/png', data: content.toString('base64') }
    })));
    expect(body.contents[0].parts[2]).toEqual({ text: 'Use ordered references' });
  });

});

function createConfigStore(config: ReturnType<typeof createDefaultCreatorServicesConfig>): CreatorServicesConfigStore {
  return {
    read: vi.fn(async () => config),
    write: vi.fn(async next => next),
    reset: vi.fn(async () => createDefaultCreatorServicesConfig())
  };
}
