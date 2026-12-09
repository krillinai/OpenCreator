import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { CreatorDubbingSegment, CreatorDubbingSynthesis, CreatorJob } from '@opencreator/protocol';
import { validateSrtFile } from '../validators/srt.js';
import { CreatorExecutorError } from '../executor.js';
import { creatorResultSnapshotForVersion } from '../result-snapshots.js';

const run = promisify(execFile);
const rate = 24_000;
const bytesPerMs = rate / 1000 * 2;
const maxSpeed = 1.3;
const silence = Buffer.alloc(64 * 1024);
type Take = NonNullable<CreatorDubbingSegment['adopted']>;
type Entry = Pick<CreatorDubbingSegment, 'adopted' | 'candidate'>;
type Entries = Record<string, Entry>;

export function dubbingSubtitle(job: CreatorJob, version: number) {
  const snapshot = creatorResultSnapshotForVersion(job, version);
  const artifact = [...job.artifacts].reverse().find(item => item.kind === 'target_subtitle'
    && snapshot?.artifactRefs.target_subtitle?.includes(item.id) && item.path
    && (item.status === 'completed' || item.status === 'stale'));
  if (job.templateId !== 'video-translation' || !snapshot || !artifact?.path) {
    throw new CreatorExecutorError('creator_artifact_not_found', 'Target subtitles not found for this version');
  }
  const source = snapshot.state.sourceType === 'file'
    ? snapshot.state.sourceFileSha256 ?? snapshot.state.sourceArtifactId ?? snapshot.artifactRefs.source_video?.[0]
    : snapshot.state.sourceUrl ?? snapshot.state.importedSourceSubtitleId;
  return { artifact, path: artifact.path, scope: JSON.stringify([source, snapshot.state.targetLanguage]) };
}

function wavHeader(size: number) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(size + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(size, 40);
  return header;
}

export function createDubbingSegments(input: {
  jobsRoot: string;
  ffmpeg: string;
  synthesize(jobId: string, request: CreatorDubbingSynthesis, signal?: AbortSignal): Promise<Buffer>;
}) {
  const root = (jobId: string) => join(input.jobsRoot, jobId, 'dubbing-segments');
  const manifest = (jobId: string) => join(root(jobId), 'takes.json');
  const file = (jobId: string, id: string) => join(root(jobId), `${id}.wav`);
  const locks = new Map<string, Promise<unknown>>();

  async function entries(jobId: string): Promise<Entries> {
    try { return JSON.parse(await readFile(manifest(jobId), 'utf8')) as Entries; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw error;
    }
  }

  async function update(jobId: string, key: string, change: (entry: Entry) => Entry) {
    const work = (locks.get(jobId) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const all = await entries(jobId);
      const previous = all[key] ?? {};
      const next = change(previous);
      const temp = join(root(jobId), `${randomUUID()}.json`);
      await mkdir(root(jobId), { recursive: true });
      try {
        await writeFile(temp, JSON.stringify({ ...all, [key]: next }), { mode: 0o600 });
        await rename(temp, manifest(jobId));
      } finally { await rm(temp, { force: true }); }
      return next;
    });
    locks.set(jobId, work);
    try { return await work; }
    finally { if (locks.get(jobId) === work) locks.delete(jobId); }
  }

  async function list(jobId: string, subtitle: string, scope: string): Promise<CreatorDubbingSegment[]> {
    const cues = await validateSrtFile(subtitle, { allowOverlaps: true });
    const takes = await entries(jobId);
    const occurrences = new Map<string, number>();
    return cues.map(cue => {
      const identity = JSON.stringify([scope, cue.startMs, cue.endMs, cue.text]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      const id = createHash('sha256').update(`${identity}:${occurrence}`).digest('hex');
      return { id, cueIndex: cue.index, startMs: cue.startMs, endMs: cue.endMs, text: cue.text, ...takes[id] };
    });
  }

  async function generate(jobId: string, segment: CreatorDubbingSegment, request: CreatorDubbingSynthesis, signal?: AbortSignal) {
    const windowMs = segment.endMs - segment.startMs;
    const id = randomUUID();
    const directory = root(jobId);
    await mkdir(directory, { recursive: true });
    const source = join(directory, `${id}.source`);
    try {
      const audio = await input.synthesize(jobId, request, signal);
      signal?.throwIfAborted();
      await writeFile(source, audio, { mode: 0o600 });
      const decode = async (speed: number) => (await run(input.ffmpeg, [
        '-nostdin', '-v', 'error', '-i', source, '-map', '0:a:0',
        ...(speed > 1 ? ['-af', `atempo=${speed}`] : []),
        '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'
      ], { encoding: 'buffer', timeout: 60_000, maxBuffer: 64 * 1024 * 1024, signal })).stdout;
      let pcm = await decode(1);
      if (pcm.length > windowMs * bytesPerMs) {
        const speed = pcm.length / (windowMs * bytesPerMs);
        if (speed > maxSpeed) throw new CreatorExecutorError('dubbing_segment_too_long', 'Speech does not fit this subtitle window');
        pcm = await decode(Math.min(maxSpeed, speed + 0.02));
      }
      if (!pcm.length || pcm.length > windowMs * bytesPerMs) {
        throw new CreatorExecutorError('dubbing_segment_too_long', 'Speech does not fit this subtitle window');
      }
      signal?.throwIfAborted();
      const take: Take = { id, text: request.text, durationMs: Math.ceil(pcm.length / bytesPerMs) };
      await writeFile(file(jobId, id), Buffer.concat([wavHeader(pcm.length), pcm]), { mode: 0o600, flag: 'wx' });
      try {
        return { ...segment, ...await update(jobId, segment.id, entry => {
          signal?.throwIfAborted();
          return { ...entry, candidate: take };
        }) };
      } catch (error) {
        await rm(file(jobId, id), { force: true });
        throw error;
      }
    } finally {
      await rm(source, { force: true });
    }
  }

  async function resolveCandidate(jobId: string, segment: CreatorDubbingSegment, takeId: string, adopt: boolean) {
    return { ...segment, candidate: undefined, ...await update(jobId, segment.id, entry => {
      if (entry.candidate?.id !== takeId) throw new CreatorExecutorError('dubbing_take_changed', 'The candidate take changed');
      return { adopted: adopt ? entry.candidate : entry.adopted };
    }) };
  }

  async function assemble(jobId: string, segments: CreatorDubbingSegment[], output: string, signal?: AbortSignal, durationMs = 0) {
    const sorted = [...segments].sort((a, b) => a.startMs - b.startMs);
    let end = 0;
    for (const segment of sorted) {
      if (!segment.adopted) throw new CreatorExecutorError('dubbing_segments_incomplete', 'Some dubbing segments are missing or outdated');
      if (segment.candidate) throw new CreatorExecutorError('dubbing_segments_incomplete', 'Some dubbing candidates still need review');
      if (segment.startMs < end) throw new CreatorExecutorError('dubbing_segments_overlap', 'Subtitle windows overlap');
      end = segment.endMs;
    }
    const size = Math.max(end, durationMs) * bytesPerMs;
    if (!size || size > 0xffffffff - 36) throw new CreatorExecutorError('creator_action_invalid', 'Dubbing track duration is outside supported limits');
    const temp = `${output}.${randomUUID()}.tmp`;
    const handle = await open(temp, 'wx', 0o600);
    let position = 0;
    async function write(data: Buffer) {
      for (let offset = 0; offset < data.length;) {
        signal?.throwIfAborted();
        const { bytesWritten } = await handle.write(data, offset, data.length - offset);
        if (!bytesWritten) throw new Error('Unable to write the dubbing track');
        offset += bytesWritten;
      }
    }
    async function pad(to: number) {
      while (position < to) {
        const count = Math.min(silence.length, to - position);
        await write(silence.subarray(0, count));
        position += count;
      }
    }
    try {
      await write(wavHeader(size));
      for (const segment of sorted) {
        await pad(segment.startMs * bytesPerMs);
        const pcm = (await readFile(file(jobId, segment.adopted!.id))).subarray(44);
        if (!pcm.length || pcm.length > (segment.endMs - segment.startMs) * bytesPerMs) {
          throw new CreatorExecutorError('dubbing_segments_incomplete', 'A dubbing segment is invalid');
        }
        await write(pcm);
        position += pcm.length;
      }
      await pad(size);
      await handle.close();
      await rename(temp, output);
    } finally {
      await handle.close();
      await rm(temp, { force: true });
    }
  }

  async function openTake(jobId: string, takeId: string) {
    // Only manifest-owned takes can be opened, even if an unrelated file is present.
    if (!Object.values(await entries(jobId)).some(entry => entry.adopted?.id === takeId || entry.candidate?.id === takeId)) {
      throw new CreatorExecutorError('creator_artifact_not_found', 'Dubbing take not found');
    }
    return file(jobId, takeId);
  }
  return { list, generate, resolveCandidate, assemble, openTake };
}

export type DubbingSegments = ReturnType<typeof createDubbingSegments>;
