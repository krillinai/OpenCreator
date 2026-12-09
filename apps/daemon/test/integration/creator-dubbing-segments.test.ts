import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Fastify from 'fastify';
import { createDefaultCreatorServicesConfig, type CreatorArtifact, type CreatorJob, type CreatorStageRun } from '@opencreator/protocol';
import { expect, it, vi } from 'vitest';
import { createDubbingSegments } from '../../src/creator/krillin/dubbing-segments.js';
import { registerCreatorDubbingRoutes } from '../../src/api/routes.creator-dubbing.js';
import { createKrillinExecutor } from '../../src/creator/krillin/adapter.js';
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
    const job = {
      id: 'job', templateId: 'video-translation',
      state: { resultSnapshots: [{
        version: 1, createdAt: '2026-01-01T00:00:00.000Z', action: 'stage-succeeded', stageId: 'subtitle', description: 'Translated',
        artifactRefs: { target_subtitle: ['subtitle'] }, changedArtifactIds: [], staleArtifactIds: [],
        state: { sourceType: 'file', sourceArtifactId: 'video', targetLanguage: 'en' }
      }] },
      artifacts: [{ id: 'subtitle', kind: 'target_subtitle', status: 'completed', path: subtitle }]
    } as unknown as CreatorJob;
    const service = createDubbingSegments({ jobsRoot: root, ffmpeg, synthesize });
    registerCreatorDubbingRoutes(app, id => id === job.id ? job : undefined, service);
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

const runtimeRoot = resolve(process.env.OPENCREATOR_CREATOR_RUNTIME_ROOT ?? '../../apps/desktop/.pack/creator-runtime/krillinai');
const bundledCli = join(runtimeRoot, 'bin', process.platform === 'win32' ? 'krillinai-cli.exe' : 'krillinai-cli');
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
