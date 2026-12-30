import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import Fastify from 'fastify';
import { createDefaultCreatorServicesConfig, type CreatorArtifact, type CreatorJob, type CreatorStageRun } from '@opencreator/protocol';
import { expect, it, vi } from 'vitest';
import { createDubbingSegments } from '../../src/creator/krillin/dubbing-segments.js';
import { rewriteDubbingDialogue } from '../../src/creator/krillin/dubbing-rewrite.js';
import { KrillinTtsServiceError } from '../../src/creator/krillin/tts-service.js';
import { GatewayError } from '../../src/gateway/client.js';
import { registerCreatorDubbingRoutes } from '../../src/api/routes.creator-dubbing.js';
import { createKrillinExecutor, materializeDubbedSubtitleInput } from '../../src/creator/krillin/adapter.js';
import { createKrillinDependencyLoader } from '../../src/creator/krillin/dependency-loader.js';
import { readKrillinRuntimeManifest } from '../../src/creator/krillin/manifest.js';
import { resolveYtDlpRuntime } from '../../src/creator/yt-dlp/runtime.js';

const ffmpeg = process.env.OPENCREATOR_TEST_FFMPEG ?? 'ffmpeg';
const available = spawnSync(ffmpeg, ['-version']).status === 0;
const tone = (hz: number, duration = 0.25) => execFileSync(ffmpeg, [
  '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=24000:duration=${duration}`,
  '-f', 'wav', 'pipe:1'
]);

it.runIf(available)('regenerates one take, preserves the other takes, and composes the adopted audio without TTS', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-test-'));
  const app = Fastify();
  const replacement = tone(700);
  const original = tone(400);
  const long = tone(900, 2);
  const synthesize = vi.fn(async (_id: string, { text }: { text: string }) => {
    if (text === 'overlong') return long;
    if (text === 'replacement') return replacement;
    return original;
  });
  try {
    const subtitle = join(root, 'subtitle.srt');
    const cue = (number: number, start: string, end: string, text: string) => `${number}\n00:00:${start} --> 00:00:${end}\n${text}\n`;
    const contents = (middle: string) => [
      cue(1, '00,000', '01,000', 'first'), cue(2, '01,000', '02,000', middle), cue(3, '03,000', '04,000', 'third')
    ].join('\n');
    await writeFile(subtitle, contents('middle'));
    const sourceSubtitle = join(root, 'source.srt');
    await writeFile(sourceSubtitle, contents('source middle'));
    const job = {
      id: 'job', templateId: 'video-translation',
      state: { resultSnapshots: [{
        version: 1, createdAt: '2026-01-01T00:00:00.000Z', action: 'stage-succeeded', stageId: 'subtitle', description: 'Translated',
        artifactRefs: { target_subtitle: ['subtitle'], source_subtitle: ['source'] }, changedArtifactIds: [], staleArtifactIds: [],
        state: { sourceType: 'file', sourceArtifactId: 'video', targetLanguage: 'en' }
      }] },
      artifacts: [{ id: 'subtitle', kind: 'target_subtitle', status: 'completed', path: subtitle },
        { id: 'source', kind: 'source_subtitle', status: 'completed', path: sourceSubtitle }]
    } as unknown as CreatorJob;
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    const config = createDefaultCreatorServicesConfig();
    config.llm = { source: 'custom', baseUrl: 'https://text.example/v1', model: 'test-model', apiKey: 'test-key', jsonMode: true };
    const completion = (content: string, finish_reason = 'stop') => Response.json({ choices: [{ message: { content }, finish_reason }] });
    const fetchImpl = vi.fn<typeof fetch>(async () => completion('{"target_text":"replacement"}'));
    registerCreatorDubbingRoutes(app, id => id === job.id ? job : undefined, service, (context, signal) =>
      rewriteDubbingDialogue(config, context, signal, { fetchImpl, requestId: 'test-rewrite' }));
    const url = '/creator/jobs/job/dubbing/1';
    const list = async () => {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      return response.json<{ segments: Awaited<ReturnType<typeof service.list>> }>().segments;
    };
    const generate = (id: string, text: string) =>
      app.inject({ method: 'POST', url: `${url}/${id}/generate`, payload: { text } });
    const decide = async (id: string, takeId: string, adopt = true) => {
      const reply = await app.inject({ method: 'POST', url: `${url}/${id}/decision`, payload: { takeId, adopt } });
      expect(reply.statusCode).toBe(200);
    };
    const take = async (id: string) => {
      const reply = await app.inject({ method: 'GET', url: `${url}/takes/${id}` });
      expect(reply.statusCode).toBe(200);
      return reply.rawPayload.subarray(44);
    };
    const segments = await list();
    expect(segments.map(item => item.startMs)).toEqual([0, 1000, 3000]);
    for (const segment of segments) {
      const response = await generate(segment.id, segment.text);
      expect(response.statusCode).toBe(200);
      await decide(segment.id, response.json().segment.candidate.id);
    }
    const before = await list();
    const [first, middle, last] = before;
    const firstAudio = await take(first!.adopted!.id);
    const lastAudio = await take(last!.adopted!.id);
    synthesize.mockClear();
    expect((await generate(middle!.id, 'overlong')).json().error.code).toBe('dubbing_segment_too_long');
    expect(await list()).toEqual(before);
    const post = (action: string, takeId: string) =>
      app.inject({ method: 'POST', url: `${url}/${middle!.id}/${action}`, payload: { takeId } });
    synthesize.mockClear();
    fetchImpl.mockResolvedValueOnce(completion('not JSON'))
      .mockResolvedValueOnce(completion('{"target_text":"truncated"}', 'length'))
      .mockResolvedValueOnce(completion('{"target_text":"middle."}'))
      .mockResolvedValueOnce(completion('{"target_text":"overlong"}'));
    expect((await post('rewrite', middle!.adopted!.id)).json().error.code).toBe('dubbing_rewrite_failed');
    expect((await post('rewrite', middle!.adopted!.id)).json().error.code).toBe('dubbing_rewrite_failed');
    expect((await post('rewrite', middle!.adopted!.id)).json().error.code).toBe('dubbing_rewrite_unchanged');
    expect(synthesize).not.toHaveBeenCalled();
    expect(await list()).toEqual(before);
    expect((await post('rewrite', middle!.adopted!.id)).json().error.code).toBe('dubbing_segment_too_long');
    expect(await list()).toEqual(before);
    const rewritten = await post('rewrite', middle!.adopted!.id);
    expect(rewritten.statusCode).toBe(200);
    const newTake = rewritten.json().segment.adopted;
    expect(rewritten.json().segment).toMatchObject({ text: 'middle', startMs: 1000, endMs: 2000,
      canUndoRewrite: true, adopted: { text: 'replacement' } });
    const [endpoint, request] = fetchImpl.mock.lastCall!;
    expect(endpoint.toString()).toBe('https://text.example/v1/chat/completions');
    expect(request).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer test-key', 'Idempotency-Key': 'test-rewrite' } });
    const prompt = JSON.parse(request!.body as string);
    expect(prompt).toMatchObject({ model: 'test-model', response_format: { type: 'json_object' } });
    expect(prompt.messages[0].content).toContain('Expand smoothly');
    expect(JSON.parse(prompt.messages[1].content)).toMatchObject({ sourceText: 'source middle', translation: 'middle',
      currentText: 'middle', previous: 'first', next: 'third', targetLanguage: 'en', mode: 'expand',
      window_ms: 1000, measured_duration_ms: 250 });
    const rewrittenList = await list();
    expect(rewrittenList.filter(s => s.id !== middle!.id)).toEqual([first, last]);
    expect(await readFile(subtitle, 'utf8')).toBe(contents('middle'));
    const persistedUndo = await createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize }).list(job.id, subtitle, JSON.stringify(['video', 'en']));
    expect(persistedUndo[1]).toMatchObject({ canUndoRewrite: true, adopted: newTake });
    expect((await post('undo-rewrite', middle!.adopted!.id)).json().error.code).toBe('dubbing_take_changed');
    synthesize.mockClear();
    fetchImpl.mockClear();
    expect((await post('undo-rewrite', newTake.id)).statusCode).toBe(200);
    expect((await post('undo-rewrite', newTake.id)).statusCode).toBe(409);
    expect(await list()).toEqual(before);
    expect(synthesize).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    synthesize.mockClear();
    const candidate = (await generate(middle!.id, 'replacement')).json().segment.candidate.id;
    expect(synthesize.mock.calls.map(call => call[1].text)).toEqual(['replacement']);
    expect((await app.inject({ method: 'GET', url: `${url}/track` })).statusCode).toBe(409);
    await decide(middle!.id, candidate, false);
    expect(await list()).toEqual(before);
    const accepted = (await generate(middle!.id, 'replacement')).json().segment.candidate.id;
    await decide(middle!.id, accepted);
    const middleAudio = await take(accepted);
    expect(middleAudio).not.toEqual(firstAudio);
    expect(await take(first!.adopted!.id)).toEqual(firstAudio);
    expect(await take(last!.adopted!.id)).toEqual(lastAudio);
    synthesize.mockClear();

    const reopened = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    const track = await app.inject({ method: 'GET', url: `${url}/track` });
    expect(track.statusCode).toBe(200);
    for (const [ms, audio] of [[0, firstAudio], [1000, middleAudio], [3000, lastAudio]] as const) {
      const start = 44 + ms * 48;
      expect(track.rawPayload.subarray(start, start + audio.length)).toEqual(audio);
    }
    const persisted = await reopened.list(job.id, subtitle, JSON.stringify(['video', 'en']));
    expect(persisted.map(item => item.adopted?.id)).toEqual([first!.adopted!.id, accepted, last!.adopted!.id]);
    const output = join(root, 'render-input.wav');
    await reopened.assemble(job.id, persisted, output);
    expect(await readFile(output)).toEqual(track.rawPayload);
    expect(synthesize).not.toHaveBeenCalled();

    await writeFile(subtitle, contents('edited middle'));
    expect((await list()).map(item => item.adopted?.id)).toEqual([first!.adopted!.id, undefined, last!.adopted!.id]);
    expect((await app.inject({ method: 'GET', url: `${url}/track` })).statusCode).toBe(409);
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

it.runIf(available)('preserves TTS failure details for a single segment regeneration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-error-test-'));
  const app = Fastify();
  try {
    const subtitle = join(root, 'subtitle.srt');
    await writeFile(subtitle, '1\n00:00:00,000 --> 00:00:01,000\nFirst translation\n');
    const job = {
      id: 'job', templateId: 'video-translation',
      state: { resultSnapshots: [{
        version: 1, createdAt: '2026-01-01T00:00:00.000Z', action: 'stage-succeeded', stageId: 'subtitle', description: 'Translated',
        artifactRefs: { target_subtitle: ['subtitle'] }, changedArtifactIds: [], staleArtifactIds: [],
        state: { sourceType: 'file', sourceArtifactId: 'video', targetLanguage: 'en' }
      }] },
      artifacts: [{ id: 'subtitle', kind: 'target_subtitle', status: 'completed', path: subtitle }]
    } as unknown as CreatorJob;
    const synthesize = vi.fn(async () => {
      throw new KrillinTtsServiceError('creator_tts_upstream_error', 'Provider denied the request', 502, {
        kind: 'unauthorized', provider: 'test-provider', httpStatus: 403, upstreamCode: 'PERMISSION_DENIED'
      });
    });
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    registerCreatorDubbingRoutes(app, id => id === job.id ? job : undefined, service);
    const url = '/creator/jobs/job/dubbing/1';
    const listed = await app.inject({ method: 'GET', url });
    const segment = listed.json<{ segments: Awaited<ReturnType<typeof service.list>> }>().segments[0]!;
    const response = await app.inject({
      method: 'POST',
      url: `${url}/${segment.id}/generate`,
      payload: { text: segment.text }
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      error: {
        code: 'creator_tts_upstream_error',
        message: 'Provider denied the request',
        publicFacts: {
          kind: 'unauthorized',
          provider: 'test-provider',
          httpStatus: 403,
          upstreamCode: 'PERMISSION_DENIED'
        }
      }
    });
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

it.runIf(available)('preserves gateway failure details for a single segment regeneration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-gateway-error-test-'));
  const app = Fastify();
  try {
    const subtitle = join(root, 'subtitle.srt');
    await writeFile(subtitle, '1\n00:00:00,000 --> 00:00:01,000\nFirst translation\n');
    const job = {
      id: 'job', templateId: 'video-translation',
      state: { resultSnapshots: [{
        version: 1, createdAt: '2026-01-01T00:00:00.000Z', action: 'stage-succeeded', stageId: 'subtitle', description: 'Translated',
        artifactRefs: { target_subtitle: ['subtitle'] }, changedArtifactIds: [], staleArtifactIds: [],
        state: { sourceType: 'file', sourceArtifactId: 'video', targetLanguage: 'en' }
      }] },
      artifacts: [{ id: 'subtitle', kind: 'target_subtitle', status: 'completed', path: subtitle }]
    } as unknown as CreatorJob;
    const synthesize = vi.fn(async () => {
      throw new GatewayError('gateway_unavailable', 503, {
        path: '/api/v1/audio/speech',
        reason: 'network',
        networkCode: 'ECONNREFUSED'
      });
    });
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    registerCreatorDubbingRoutes(app, id => id === job.id ? job : undefined, service);
    const url = '/creator/jobs/job/dubbing/1';
    const listed = await app.inject({ method: 'GET', url });
    const segment = listed.json<{ segments: Awaited<ReturnType<typeof service.list>> }>().segments[0]!;
    const response = await app.inject({
      method: 'POST',
      url: `${url}/${segment.id}/generate`,
      payload: { text: segment.text }
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      error: {
        code: 'creator_tts_upstream_error',
        publicFacts: {
          kind: 'connection-refused',
          provider: 'opencreator-gateway',
          upstreamCode: 'ECONNREFUSED',
          httpStatus: 503
        }
      }
    });
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

const runtimeRoot = resolve(process.env.OPENCREATOR_CREATOR_RUNTIME_ROOT ?? '../../apps/desktop/.pack/creator-runtime/krillinai');
const bundledCli = join(runtimeRoot, 'bin', process.platform === 'win32' ? 'krillinai-cli.exe' : 'krillinai-cli');
it.runIf(available && existsSync(bundledCli))('imports the real CLI first pass as editable audio without changing translated subtitles', async () => {
  const jobsRoot = await realpath(await mkdtemp(join(tmpdir(), 'opencreator-dubbing-review-')));
  const audioResponse = tone(400);
  const speech = vi.fn();
  const server = createServer((request, response) => {
    speech(request.url);
    request.resume();
    response.writeHead(200, { 'Content-Type': 'audio/wav' }).end(audioResponse);
  }).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Speech fixture did not open a port');
    const jobRoot = join(jobsRoot, 'job');
    await mkdir(jobRoot);
    const subtitle = join(jobRoot, 'target.srt');
    const text = '1\n00:00:00,000 --> 00:00:01,000\nFirst translation.\n\n2\n00:00:01,000 --> 00:00:02,000\nSecond translation.\n';
    await writeFile(subtitle, text);
    const source = join(jobRoot, 'source.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:r=24:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source]);
    const artifact = (id: string, kind: string, path: string): CreatorArtifact => ({
      id, jobId: 'job', kind, path, version: 1, status: 'completed', metadata: {},
      sourceArtifactIds: [], scopeKey: null, inputFingerprint: null, sha256: null, createdAt: '2026-01-01'
    });
    const artifacts = [artifact('target', 'target_subtitle', subtitle), artifact('source', 'source_video', source)];
    const config = createDefaultCreatorServicesConfig();
    config.tts.openai = { ...config.tts.openai, apiKey: 'fixture', baseUrl: `http://127.0.0.1:${address.port}/v1` };
    const synthesize = vi.fn(async () => tone(800));
    const dubbingSegments = createDubbingSegments({ jobsRoot, ffmpeg, synthesize });
    const executor = createKrillinExecutor({
      resourceRoot: runtimeRoot, jobsRoot, dubbingSegments,
      dependencyLoader: createKrillinDependencyLoader({ root: join(jobsRoot, 'dependencies') }),
      getYtDlpRuntime: () => resolveYtDlpRuntime({ resourceRoot: runtimeRoot, manifest: readKrillinRuntimeManifest(runtimeRoot),
        overridePath: process.env.OPENCREATOR_TEST_YTDLP }),
      configStore: { read: async () => config }
    });
    const state = { sourceType: 'file', targetLanguage: 'en', sourceLanguage: 'en', dubbing: true,
      compositionReview: true, voiceCode: 'alloy', ttsProvider: 'openai' };
    const job = { id: 'job', templateId: 'video-translation', templateVersion: 1, state, artifacts, stages: [] } as unknown as CreatorJob;
    const signal = new AbortController().signal;
    const result = await executor.run({ job, workdir: join(jobRoot, 'tts'), inputArtifacts: artifacts, signal,
      reportProgress() {}, stageRun: { id: 'tts', stageId: 'tts', progress: {} } as unknown as CreatorStageRun });
    const [audio] = result.outputs;
    expect(result.outputs.map(output => output.kind)).toEqual(['dubbed_audio']);
    expect(await readFile(subtitle, 'utf8')).toBe(text);
    expect(audio?.metadata).toMatchObject({ dubbingSubtitleId: 'target' });
    const savedAudio = { ...artifact('audio', 'dubbed_audio', audio!.path!), metadata: audio!.metadata! };
    const saved = { ...job, artifacts: [...artifacts, savedAudio], state: { ...state, resultSnapshots: [{
      version: 1, createdAt: '2026-01-01', action: 'stage-succeeded', stageId: 'tts', description: 'Dubbed', state,
      artifactRefs: { target_subtitle: ['target'], dubbed_audio: ['audio'], source_video: ['source'] },
      changedArtifactIds: [], staleArtifactIds: []
    }] } };
    const app = Fastify();
    try {
      registerCreatorDubbingRoutes(app, () => saved, dubbingSegments);
      const url = '/creator/jobs/job/dubbing/1';
      const list = await app.inject({ method: 'GET', url });
      const segments = list.json<{ segments: Awaited<ReturnType<typeof dubbingSegments.list>> }>().segments;
      expect(segments.map(segment => segment.adopted?.text)).toEqual(['First translation.', 'Second translation.']);
      expect(segments[0]).toMatchObject({ translationDurationMs: expect.any(Number), adopted: { naturalDurationMs: expect.any(Number) } });
      const track = await app.inject({ url: `${url}/track` });
      const [first, second] = segments;
      const candidate = await dubbingSegments.generate(job.id, second!, { text: 'Edited script' });
      const whileReviewing = await app.inject({ url: `${url}/track` });
      expect(whileReviewing.rawPayload).toEqual(track.rawPayload);
      const next = await dubbingSegments.resolveCandidate(job.id, second!, candidate.candidate!.id, true);
      const render = await executor.run({
        job: saved, workdir: join(jobRoot, 'render'), inputArtifacts: saved.artifacts, signal, reportProgress() {},
        stageRun: { id: 'render', stageId: 'render-horizontal', progress: { segmentedDubbing: true, inputResultVersion: 1,
          dubbingTakeIds: [first!.adopted!.id, next.adopted!.id] } } as unknown as CreatorStageRun
      });
      expect(render.outputs.some(output => output.kind === 'horizontal_video')).toBe(true);
      expect(speech.mock.calls).toEqual([['/v1/audio/speech'], ['/v1/audio/speech']]);
      expect(synthesize).toHaveBeenCalledExactlyOnceWith('job', { text: 'Edited script' }, undefined);
    } finally { await app.close(); }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(jobsRoot, { recursive: true, force: true });
  }
}, 20_000);

it.runIf(available && existsSync(bundledCli))('exports a video with the selected segment audio through the packaged renderer', async () => {
  const jobsRoot = await realpath(await mkdtemp(join(tmpdir(), 'opencreator-dubbing-render-')));
  try {
    const jobRoot = join(jobsRoot, 'job');
    await mkdir(jobRoot);
    const target = join(jobRoot, 'target.srt');
    await writeFile(target, '1\n00:00:00,000 --> 00:00:01,000\nFirst\n\n2\n00:00:01,000 --> 00:00:02,000\nSecond\n\n3\n00:00:02,000 --> 00:00:03,000\nThird\n');
    const video = join(jobRoot, 'source.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:r=24:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);
    const artifact = (id: string, kind: string, path: string): CreatorArtifact => ({
      id, jobId: 'job', kind, path, version: 1, status: 'completed', metadata: {},
      sourceArtifactIds: [], scopeKey: null, inputFingerprint: null, sha256: null, createdAt: '2026-01-01'
    });
    const artifacts = [artifact('source', 'source_video', video), artifact('target', 'target_subtitle', target)];
    const baseState = { sourceType: 'file', sourceArtifactId: 'source', sourceLanguage: 'en', targetLanguage: 'en', dubbing: false };
    const job = { id: 'job', templateId: 'video-translation', templateVersion: 1, artifacts, state: {
      ...baseState,
      resultSnapshots: [{ version: 1, createdAt: '2026-01-01', action: 'stage-succeeded', stageId: 'subtitle', description: 'Translated',
        state: baseState, artifactRefs: { source_video: ['source'], target_subtitle: ['target'] }, changedArtifactIds: [], staleArtifactIds: [] }]
    } } as unknown as CreatorJob;
    const synthesize = vi.fn(async (_job, request) => tone(request.text === 'Second' ? 800 : 400));
    const dubbingSegments = createDubbingSegments({ jobsRoot, ffmpeg, synthesize });
    const segments = await dubbingSegments.list('job', target, JSON.stringify(['source', 'en']));
    for (const segment of segments) {
      const { candidate } = await dubbingSegments.generate('job', segment, { text: segment.text });
      await dubbingSegments.resolveCandidate('job', segment, candidate!.id, true);
    }
    synthesize.mockClear();
    const executor = createKrillinExecutor({
      resourceRoot: runtimeRoot, jobsRoot, dubbingSegments,
      dependencyLoader: createKrillinDependencyLoader({ root: join(jobsRoot, 'dependencies') }),
      getYtDlpRuntime: () => resolveYtDlpRuntime({ resourceRoot: runtimeRoot, manifest: readKrillinRuntimeManifest(runtimeRoot),
        overridePath: process.env.OPENCREATOR_TEST_YTDLP }),
      configStore: { read: async () => createDefaultCreatorServicesConfig() }
    });
    const workdir = join(jobRoot, 'render');
    const result = await executor.run({
      job, workdir, inputArtifacts: artifacts, signal: new AbortController().signal, reportProgress() {},
      stageRun: { id: 'render', stageId: 'render-horizontal', progress: { inputResultVersion: 1, segmentedDubbing: true } } as unknown as CreatorStageRun
    });
    const output = result.outputs.find(item => item.kind === 'horizontal_video')?.path;
    expect(output).toBeTruthy();
    const decoded = execFileSync(ffmpeg, ['-v', 'error', '-i', output!, '-vn', '-ac', '1', '-ar', '24000', '-f', 's16le', 'pipe:1']);
    function crossings(at: number) {
      let crossings = 0;
      for (let i = Math.round(at * 24_000) * 2; i < Math.round((at + 0.1) * 24_000) * 2; i += 2) {
        if (decoded.readInt16LE(i) < 0 && decoded.readInt16LE(i + 2) >= 0) crossings++;
      }
      return crossings;
    }
    expect(crossings(0.05)).toBeCloseTo(40, -1);
    expect(crossings(1.05)).toBeCloseTo(80, -1);
    expect(crossings(2.05)).toBeCloseTo(40, -1);
    expect(decoded.length).toBeGreaterThan(3.9 * 48_000);
    expect(synthesize).not.toHaveBeenCalled();
  } finally {
    await rm(jobsRoot, { recursive: true, force: true });
  }
}, 60_000);

it.runIf(available && process.platform !== 'win32')('burns adopted segment dialogue into rendered videos without mutating the base target_subtitle ID', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'opencreator-dubbing-burnin-')));
  try {
    const jobsRoot = join(root, 'jobs');
    const runtimeRoot = join(root, 'runtime');
    const binDir = join(runtimeRoot, 'bin');
    const jobRoot = join(jobsRoot, 'job');
    await mkdir(binDir, { recursive: true });
    await mkdir(jobRoot, { recursive: true });

    const sourceVideo = join(jobRoot, 'source.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:r=24:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', sourceVideo]);

    const renderWorkdir = join(jobRoot, 'render');
    await mkdir(renderWorkdir, { recursive: true });
    const capturedPath = join(root, 'captured.json');
    const cliScript = [
      `#!${process.execPath}`,
      `const fs = require('node:fs');`,
      `const path = require('node:path');`,
      `const args = process.argv.slice(2);`,
      `const docFlag = args.indexOf('--subtitle-document');`,
      `const doc = docFlag >= 0 ? JSON.parse(fs.readFileSync(args[docFlag + 1], 'utf8')) : null;`,
      `let targetSrt = null;`,
      `const indexPath = path.join(${JSON.stringify(jobRoot)}, 'artifact-index.json');`,
      `if (fs.existsSync(indexPath)) {`,
      `  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));`,
      `  const entry = index.artifacts.find(a => a.kind === 'target_subtitle');`,
      `  if (entry) targetSrt = fs.readFileSync(path.resolve(path.dirname(indexPath), entry.relativePath), 'utf8');`,
      `}`,
      `fs.writeFileSync(${JSON.stringify(capturedPath)}, JSON.stringify({ args, doc, targetSrt }));`,
      `const outVideo = path.join(${JSON.stringify(renderWorkdir)}, 'horizontal_video.mp4');`,
      `fs.copyFileSync(${JSON.stringify(sourceVideo)}, outVideo);`,
      `console.log(JSON.stringify({ ok: true, stage: args[0], outputs: { horizontal_video: outVideo } }));`
    ].join('\n');
    const cliBin = join(binDir, 'krillinai-cli');
    await writeFile(cliBin, cliScript, { mode: 0o755 });
    await chmod(cliBin, 0o755);

    const ffprobeScript = [
      `#!${process.execPath}`,
      `console.log(JSON.stringify({ format: { duration: '3.0' }, streams: [{ codec_type: 'video', width: 320, height: 180 }, { codec_type: 'audio' }] }));`
    ].join('\n');
    const ffprobeBin = join(binDir, 'ffprobe');
    await writeFile(ffprobeBin, ffprobeScript, { mode: 0o755 });
    await chmod(ffprobeBin, 0o755);

    const sha256 = async (p: string) => createHash('sha256').update(await readFile(p)).digest('hex');
    await writeFile(join(runtimeRoot, 'manifest.json'), JSON.stringify({
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [
        { path: 'bin/krillinai-cli', sha256: await sha256(cliBin), kind: 'executable' },
        { path: 'bin/ffprobe', sha256: await sha256(ffprobeBin), kind: 'executable' }
      ]
    }));

    const targetPath = join(jobRoot, 'target.srt');
    const originalTargetSrt = [
      '1\n00:00:00,000 --> 00:00:01,000\nFirst translation\n',
      '2\n00:00:01,000 --> 00:00:02,000\nSecond translation\n',
      '3\n00:00:02,000 --> 00:00:03,000\nThird translation\n'
    ].join('\n');
    await writeFile(targetPath, originalTargetSrt);

    const sourceSrtPath = join(jobRoot, 'source.srt');
    const sourceSrt = [
      '1\n00:00:00,000 --> 00:00:01,000\nSource one\n',
      '2\n00:00:01,000 --> 00:00:02,000\nSource two\n',
      '3\n00:00:02,000 --> 00:00:03,000\nSource three\n'
    ].join('\n');
    await writeFile(sourceSrtPath, sourceSrt);

    const seedDir = join(jobRoot, 'seed', 'dubbing');
    await mkdir(join(seedDir, 'segments', 'fitted'), { recursive: true });
    await writeFile(join(seedDir, 'segments', 'fitted', '1.wav'), tone(400, 0.5));
    await writeFile(join(seedDir, 'segments', 'fitted', '2.wav'), tone(600, 0.5));
    await writeFile(join(seedDir, 'dubbing_plan.json'), JSON.stringify([
      { index: 1, cue_indexes: [1, 2], original_start: 0, original_end: 2, clean_text: 'First translation Second translation', spoken_text: 'Merged spoken line', actual_duration: 1.5, speed_factor: 1 },
      { index: 2, cue_indexes: [3], original_start: 2, original_end: 3, clean_text: 'Third translation', spoken_text: 'Third translation', actual_duration: 0.5, speed_factor: 1 }
    ]));

    const dubbingSegments = createDubbingSegments({
      jobsRoot,
      ffmpeg,
      synthesize: vi.fn(async () => tone(800, 0.4))
    });
    const initialSegments = await dubbingSegments.seed('job', 'tts-run', targetPath, join(jobRoot, 'seed'));
    const listed = await dubbingSegments.list('job', targetPath, JSON.stringify(['source', 'zh-CN']), initialSegments);
    const edited = await dubbingSegments.generate('job', listed[1]!, { text: 'Updated third line' });
    const adoptedSecond = await dubbingSegments.resolveCandidate('job', listed[1]!, edited.candidate!.id, true);

    const baseAudioPath = join(jobRoot, 'base-dubbing.wav');
    await writeFile(baseAudioPath, tone(400, 0.5));

    const mkArtifact = (id: string, kind: string, path: string, metadata: Record<string, unknown> = {}): CreatorArtifact => ({
      id, jobId: 'job', kind, path, version: 1, status: 'completed', metadata: metadata as CreatorArtifact['metadata'],
      sourceArtifactIds: [], scopeKey: null, inputFingerprint: null, sha256: null, createdAt: '2026-01-01'
    });
    const artifacts = [
      mkArtifact('source', 'source_video', sourceVideo, { width: 320, height: 180 }),
      mkArtifact('source-srt', 'source_subtitle', sourceSrtPath, {
        cues: [
          { id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Source one' },
          { id: 2, start: '00:00:01,000', end: '00:00:02,000', text: 'Source two' },
          { id: 3, start: '00:00:02,000', end: '00:00:03,000', text: 'Source three' }
        ]
      }),
      mkArtifact('target', 'target_subtitle', targetPath, {
        cues: [
          { id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'First translation' },
          { id: 2, start: '00:00:01,000', end: '00:00:02,000', text: 'Second translation' },
          { id: 3, start: '00:00:02,000', end: '00:00:03,000', text: 'Third translation' }
        ]
      }),
      mkArtifact('audio', 'dubbed_audio', baseAudioPath, {
        dubbingSubtitleId: 'target',
        dubbingSegments: initialSegments
      })
    ];
    const state = {
      sourceType: 'file',
      sourceArtifactId: 'source',
      sourceLanguage: 'en',
      targetLanguage: 'zh-CN',
      dubbing: true,
      bilingual: true,
      compositionReview: true
    };
    const job = {
      id: 'job',
      templateId: 'video-translation',
      templateVersion: 1,
      artifacts,
      stages: [],
      state: {
        ...state,
        resultSnapshots: [{
          version: 1,
          createdAt: '2026-01-01',
          action: 'stage-succeeded',
          stageId: 'tts',
          description: 'Dubbed',
          state,
          artifactRefs: {
            source_video: ['source'],
            source_subtitle: ['source-srt'],
            target_subtitle: ['target'],
            dubbed_audio: ['audio']
          },
          changedArtifactIds: [],
          staleArtifactIds: []
        }]
      }
    } as unknown as CreatorJob;

    const executor = createKrillinExecutor({
      resourceRoot: runtimeRoot,
      jobsRoot,
      dubbingSegments,
      dependencyLoader: createKrillinDependencyLoader({ root: join(root, 'dependencies') }),
      configStore: { read: async () => createDefaultCreatorServicesConfig() }
    });
    const renderResult = await executor.run({
      job,
      workdir: join(jobRoot, 'render'),
      inputArtifacts: artifacts,
      signal: new AbortController().signal,
      reportProgress() {},
      stageRun: {
        id: 'render-1',
        stageId: 'render-horizontal',
        progress: {
          segmentedDubbing: true,
          inputResultVersion: 1,
          dubbingTakeIds: [listed[0]!.adopted!.id, adoptedSecond.adopted!.id]
        }
      } as unknown as CreatorStageRun
    });

    expect(renderResult.outputs.map(item => item.kind)).toEqual(['horizontal_video']);
    expect(await readFile(targetPath, 'utf8')).toBe(originalTargetSrt);

    const captured = JSON.parse(await readFile(capturedPath, 'utf8')) as {
      doc: { cues: Array<{ startMs: number; endMs: number; text: string; sourceText?: string }> };
      targetSrt: string;
    };
    expect(captured.targetSrt).toContain('Merged spoken line');
    expect(captured.targetSrt).toContain('Updated third line');
    expect(captured.targetSrt).not.toContain('Third translation');
    expect(captured.doc.cues).toEqual([
      { startMs: 0, endMs: 2000, text: 'Merged spoken line', sourceText: 'Source one Source two' },
      { startMs: 2000, endMs: 2438, text: 'Updated third line', sourceText: 'Source three' }
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.runIf(available)('rewrites an overlong unsaved draft dialogue via the rewrite endpoint and preserves undo', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-draft-rewrite-'));
  const app = Fastify();
  try {
    const subtitle = join(root, 'subtitle.srt');
    await writeFile(subtitle, [
      '1\n00:00:00,000 --> 00:00:01,000\nOriginal translation\n',
      '2\n00:00:01,000 --> 00:00:02,000\nMissing take line\n'
    ].join('\n'));
    const sourceSubtitle = join(root, 'source.srt');
    await writeFile(sourceSubtitle, [
      '1\n00:00:00,000 --> 00:00:01,000\nSource one\n',
      '2\n00:00:01,000 --> 00:00:02,000\nSource two\n'
    ].join('\n'));
    const job = {
      id: 'job',
      templateId: 'video-translation',
      state: {
        resultSnapshots: [{
          version: 1,
          createdAt: '2026-01-01T00:00:00.000Z',
          action: 'stage-succeeded',
          stageId: 'subtitle',
          description: 'Translated',
          artifactRefs: { target_subtitle: ['subtitle'], source_subtitle: ['source'] },
          changedArtifactIds: [],
          staleArtifactIds: [],
          state: { sourceType: 'file', sourceArtifactId: 'video', targetLanguage: 'en' }
        }]
      },
      artifacts: [
        { id: 'subtitle', kind: 'target_subtitle', status: 'completed', path: subtitle },
        { id: 'source', kind: 'source_subtitle', status: 'completed', path: sourceSubtitle }
      ]
    } as unknown as CreatorJob;
    const synthesize = vi.fn(async () => tone(500, 0.3));
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    const config = createDefaultCreatorServicesConfig();
    config.llm = { source: 'custom', baseUrl: 'https://text.example/v1', model: 'test-model', apiKey: 'test-key', jsonMode: true };
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({
      choices: [{ message: { content: '{"target_text":"Concise draft"}' }, finish_reason: 'stop' }]
    }));
    registerCreatorDubbingRoutes(app, id => id === job.id ? job : undefined, service, (context, signal) =>
      rewriteDubbingDialogue(config, context, signal, { fetchImpl, requestId: 'draft-rewrite' }));

    const url = '/creator/jobs/job/dubbing/1';
    const initial = (await app.inject({ method: 'GET', url })).json<{ segments: Awaited<ReturnType<typeof service.list>> }>().segments;
    const [first, second] = initial;
    const generated = (await app.inject({ method: 'POST', url: `${url}/${first!.id}/generate`, payload: { text: first!.text } })).json();
    await app.inject({ method: 'POST', url: `${url}/${first!.id}/decision`, payload: { takeId: generated.segment.candidate.id, adopt: true } });
    const adoptedFirst = (await app.inject({ method: 'GET', url })).json<{ segments: Awaited<ReturnType<typeof service.list>> }>().segments[0]!;

    const draftRewrite = await app.inject({
      method: 'POST',
      url: `${url}/${adoptedFirst.id}/rewrite`,
      payload: { takeId: adoptedFirst.adopted!.id, text: 'An overlong edited draft that exceeded 1.3x window' }
    });
    expect(draftRewrite.statusCode).toBe(200);
    expect(draftRewrite.json().segment).toMatchObject({
      canUndoRewrite: true,
      adopted: { text: 'Concise draft' }
    });
    const lastPrompt = JSON.parse((fetchImpl.mock.lastCall![1]!.body as string));
    expect(lastPrompt.messages[0].content).toContain('Shorten the wording while preserving meaning.');
    expect(JSON.parse(lastPrompt.messages[1].content)).toMatchObject({
      currentText: 'An overlong edited draft that exceeded 1.3x window',
      translation: 'Original translation',
      sourceText: 'Source one'
    });

    const undo = await app.inject({
      method: 'POST',
      url: `${url}/${adoptedFirst.id}/undo-rewrite`,
      payload: { takeId: draftRewrite.json().segment.adopted.id }
    });
    expect(undo.statusCode).toBe(200);
    expect(undo.json().segment.adopted.text).toBe('Original translation');

    const missingRewrite = await app.inject({
      method: 'POST',
      url: `${url}/${second!.id}/rewrite`,
      payload: { text: 'Overlong draft on a segment without an adopted take yet' }
    });
    expect(missingRewrite.statusCode).toBe(200);
    expect(missingRewrite.json().segment).toMatchObject({
      adopted: { text: 'Concise draft' }
    });
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

it.runIf(available)('trims TTS leading/trailing silence, removes +0.02 speed inflation, and normalizes spoken ampersands', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-silence-'));
  try {
    const subtitle = join(root, 'subtitle.srt');
    await writeFile(subtitle, [
      '1\n00:00:00,000 --> 00:00:02,000\ndeep R&D and Q&A\n',
      '2\n00:00:02,000 --> 00:00:04,000\nSlightly long speech line\n'
    ].join('\n'));
    const paddedSpeech = execFileSync(ffmpeg, [
      '-v', 'error',
      '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono:d=0.3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=24000:duration=1.8',
      '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono:d=0.3',
      '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1',
      '-f', 'wav', 'pipe:1'
    ]);
    const slightlyLongTone = tone(440, 2.2);
    const spokenRequests: string[] = [];
    const synthesize = vi.fn(async (_jobId: string, request: { text: string }) => {
      spokenRequests.push(request.text);
      return request.text.includes('Slightly long') ? slightlyLongTone : paddedSpeech;
    });
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    const segments = await service.list('job', subtitle, JSON.stringify(['source', 'en']));

    const first = await service.generate('job', segments[0]!, { text: 'deep R&D and Q&A' });
    expect(spokenRequests[0]).toBe('deep R and D and Q and A');
    expect(first.candidate?.text).toBe('deep R&D and Q&A');
    expect(first.candidate?.naturalDurationMs).toBeLessThanOrEqual(1900);
    expect(first.candidate?.speedFactor).toBe(1);
    expect(first.candidate?.durationMs).toBeLessThanOrEqual(2000);

    const second = await service.generate('job', segments[1]!, { text: 'Slightly long speech line' });
    expect(second.candidate?.naturalDurationMs).toBeGreaterThanOrEqual(2150);
    expect(second.candidate?.speedFactor).toBeLessThanOrEqual(1.11);
    expect(second.candidate?.speedFactor).toBeGreaterThanOrEqual(1.09);
    expect(second.candidate?.durationMs).toBeLessThanOrEqual(2000);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('injects quantitative syllable budgets into dubbing rewrite and retries when syllable count did not shrink', async () => {
  const config = createDefaultCreatorServicesConfig();
  config.llm = { source: 'custom', baseUrl: 'https://text.example/v1', model: 'test-model', apiKey: 'test-key', jsonMode: true };
  const fetchImpl = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"target_text":"The internal architecture is tremendously convoluted and extraordinarily elaborate."}' }, finish_reason: 'stop' }]
    }))
    .mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '{"target_text":"Its inner structure is quite complex."}' }, finish_reason: 'stop' }]
    }));

  const rewritten = await rewriteDubbingDialogue(config, {
    jobId: 'job',
    targetLanguage: 'en',
    sourceText: '内部结构极其复杂',
    translation: 'The internal structure is extremely complicated and very sophisticated.',
    currentText: 'The internal structure is extremely complicated and very sophisticated.',
    windowMs: 2000,
    naturalDurationMs: 2400
  }, new AbortController().signal, { fetchImpl, requestId: 'quant-rewrite' });

  expect(rewritten).toBe('Its inner structure is quite complex.');
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  const firstReq = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
  expect(firstReq.messages[0].content).toMatch(/syllable|unit/i);
  const firstUser = JSON.parse(firstReq.messages[1].content);
  expect(firstUser.window_ms).toBe(2000);
  expect(firstUser.measured_duration_ms).toBe(2400);
  expect(firstUser.max_target_spoken_units).toBeLessThan(firstUser.current_spoken_units);
  const retryHeaders = fetchImpl.mock.calls[1]?.[1]?.headers as Record<string, string>;
  expect(retryHeaders['Idempotency-Key']).toBe('quant-rewrite:retry1');
});

it('preserves distinct cue lines in materializeDubbedSubtitleInput for unedited multi-cue segments', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opencreator-materialize-multicue-'));
  try {
    const subtitlePath = join(root, 'target.srt');
    await writeFile(subtitlePath, [
      '1\n00:00:00,000 --> 00:00:01,000\nThrough 10 years of iteration\n',
      "2\n00:00:01,000 --> 00:00:06,000\nand deep R&D on the board,\n"
    ].join('\n'));
    const outPath = join(root, 'out.srt');
    const artifact = await materializeDubbedSubtitleInput(
      [],
      {
        id: 'target', jobId: 'job', kind: 'target_subtitle', path: subtitlePath,
        version: 1, status: 'completed',
        metadata: {
          cues: [
            { id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Through 10 years of iteration', sourceText: '经过十年的迭代' },
            { id: 2, start: '00:00:01,000', end: '00:00:06,000', text: "and deep R&D on the board,", sourceText: '和深度研发' }
          ]
        },
        sourceArtifactIds: [], scopeKey: null, inputFingerprint: null, sha256: null, createdAt: '2026-01-01'
      } as CreatorArtifact,
      subtitlePath,
      [{
        id: 'seg-1', cueIndex: 1, cueIndexes: [1, 2], startMs: 0, endMs: 6000,
        text: "Through 10 years of iteration and deep R&D on the board,",
        adopted: {
          id: 'take-1', text: "Through 10 years of iteration and deep R&D on the board,",
          durationMs: 3600, naturalDurationMs: 3600, speedFactor: 1
        }
      }],
      outPath
    );
    expect(artifact.metadata.cues).toEqual([
      { id: 1, start: '00:00:00,000', end: '00:00:01,000', text: 'Through 10 years of iteration', sourceText: '经过十年的迭代' },
      { id: 2, start: '00:00:01,000', end: '00:00:06,000', text: "and deep R&D on the board,", sourceText: '和深度研发' }
    ]);
    const writtenSrt = await readFile(outPath, 'utf8');
    expect(writtenSrt).toContain('Through 10 years of iteration\n');
    expect(writtenSrt).toContain("and deep R&D on the board,\n");
    expect(writtenSrt).not.toContain('Through 10 years of iteration and deep R&D');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.runIf(available)('enforces safe neighbor borrowing, [0.90, 1.10] hard cap without truncation, overrun blocking, and strict short cues', async () => {
  const { splitShortCuesStrict, countGraphemes } = await import('../../src/creator/krillin/dubbing-short-cues.js');
  const enPieces = splitShortCuesStrict(
    'As you can see, our four-channel pyroelectric detector has a very intricate internal optical filter design.',
    'en'
  );
  expect(enPieces.length).toBeGreaterThanOrEqual(2);
  for (const p of enPieces) expect(countGraphemes(p)).toBeLessThanOrEqual(60);
  expect(enPieces.join(' ')).toContain('four-channel pyroelectric detector');

  const zhPieces = splitShortCuesStrict(
    '大家好今天给大家揭秘北厉严选之热释电四通道探测器内部滤光片结构的精密光学设计原理。',
    'zh-CN'
  );
  expect(zhPieces.length).toBeGreaterThanOrEqual(2);
  for (const p of zhPieces) expect(countGraphemes(p)).toBeLessThanOrEqual(24);

  const root = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-mvp-bounds-'));
  try {
    const subtitle = join(root, 'target.srt');
    await writeFile(subtitle, [
      '1\n00:00:00,000 --> 00:00:01,000\nFirst line with borrowable gap.\n',
      '2\n00:00:01,400 --> 00:00:02,400\nSecond line protected seam.\n'
    ].join('\n'));
    const tone1150 = tone(520, 1.15);
    const tone1500 = tone(640, 1.50);
    const service = createDubbingSegments({
      jobsRoot: root,
      ffmpeg,
      synthesize: vi.fn(async (_jobId, { text }) => text.includes('overrun') ? tone1500 : tone1150)
    });
    const segments = await service.list('job', subtitle, JSON.stringify(['src', 'en']));

    // 1150ms natural in 1000ms window WITH 400ms trailing gap (280ms usable, capped at 250ms) -> fits cleanly at ~1.0x!
    const borrowed = await service.generate('job', segments[0]!, { text: 'Borrowed fit' }, undefined, undefined, {
      neighborBounds: { prevEndMs: 0, nextStartMs: 1400 },
      targetLanguage: 'en'
    });
    expect(borrowed.candidate?.speedFactor).toBe(1);
    expect(borrowed.candidate?.actualEndMs).toBeGreaterThanOrEqual(1140);
    expect(borrowed.candidate?.shortCues?.length).toBe(1);

    // 1500ms in 1000ms + max 250ms borrow = 1.20 > 1.10 -> MUST reject with dubbing_segment_too_long!
    await expect(service.generate('job', segments[0]!, { text: 'Too long overrun' }, undefined, undefined, {
      neighborBounds: { prevEndMs: 0, nextStartMs: 1400 },
      targetLanguage: 'en'
    })).rejects.toMatchObject({ code: 'dubbing_segment_too_long' });

    // Direct assemble MUST hard-block needs_action_overrun takes.
    await expect(service.assemble('job', [{
      ...segments[0]!,
      adopted: {
        id: 'fake-overrun',
        text: 'Overrun take',
        durationMs: 1500,
        naturalDurationMs: 1500,
        speedFactor: 1,
        issueState: 'needs_action_overrun'
      }
    }], join(root, 'blocked.wav'))).rejects.toMatchObject({ code: 'dubbing_segment_too_long' });

    // Post-fit classification & sourceText slicing in single-segment regeneration
    const { buildTakeShortCues } = await import('../../src/creator/krillin/dubbing-short-cues.js');
    const multiCues = buildTakeShortCues({
      text: 'So the function of this green filter is to filter different wavelengths for different gases.',
      actualStartMs: 0,
      actualEndMs: 5000,
      targetLanguage: 'en',
      sourceText: '那这一个绿光片的它的功能 就是实现对不同气体不同波长的一个过滤的功能'
    });
    expect(multiCues.length).toBeGreaterThanOrEqual(2);
    for (const c of multiCues) {
      expect(c.sourceText).not.toBe('那这一个绿光片的它的功能 就是实现对不同气体不同波长的一个过滤的功能');
    }
    expect(multiCues.map(c => c.sourceText ?? '').join('').replace(/\s+/g, '')).toBe(
      '那这一个绿光片的它的功能就是实现对不同气体不同波长的一个过滤的功能'
    );

    const postFitSubtitle = join(root, 'post-fit.srt');
    await writeFile(postFitSubtitle, '1\n00:00:00,000 --> 00:00:05,040\nLine twelve.\n');
    const serviceFit = createDubbingSegments({
      jobsRoot: root,
      ffmpeg,
      synthesize: vi.fn(async () => tone(520, 4.46))
    });
    const fitSegs = await serviceFit.list('job-fit', postFitSubtitle, JSON.stringify(['src', 'en']));
    const fitRes = await serviceFit.generate('job-fit', fitSegs[0]!, { text: 'It can achieve radiation conversion.' }, undefined, undefined, {
      neighborBounds: { prevEndMs: 0, nextStartMs: 6000 },
      targetLanguage: 'en'
    });
    expect(fitRes.candidate?.issueState).toBe('ok');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
