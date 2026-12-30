import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { CreatorDubbingIssueState, CreatorDubbingSegment, CreatorDubbingShortCue, CreatorDubbingSynthesis, CreatorJob } from '@opencreator/protocol';
import { z } from 'zod/v3';
import { validateSrtFile } from '../validators/srt.js';
import { CreatorExecutorError } from '../executor.js';
import { creatorResultSnapshotForVersion } from '../result-snapshots.js';
import { buildTakeShortCues } from './dubbing-short-cues.js';

const run = promisify(execFile);
const rate = 24_000;
const bytesPerMs = rate / 1000 * 2;
const minSpeed = 0.90;
const maxSpeed = 1.10;
const minSafeGapMs = 120;
const maxBorrowTotalMs = 250;
const maxLeadBorrowMs = 120;
const naturalBreathMs = 225;
const silence = Buffer.alloc(64 * 1024);
const silenceNoiseThreshold = 32_768 * Math.pow(10, -35 / 20);
const silenceBlockSamples = 24 * 5; // 5 ms blocks at 24 kHz
const silenceMinBlocks = 10; // 50 ms continuous silence, matching Go silencedetect d=0.05
const speechGuardPadMs = 25;
const parenNoisePattern = /[(（][^()（）]*(music|applause|laughter|laugh|noise|sound|silence|inaudible|掌声|音乐|笑声|噪音|静音)[^()（）]*[)）]/gi;

function cleanSpokenDubbingText(text: string): string {
  const cleaned = text
    .replace(parenNoisePattern, '')
    .replace(/&/g, ' and ')
    .replace(/[®™©]/g, '')
    .replace(/——|--/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || text.trim();
}

function detectSpeechBounds(pcm: Buffer): { startBytes: number; endBytes: number; trimmed: boolean } {
  const totalSamples = Math.floor(pcm.length / 2);
  const blockCount = Math.floor(totalSamples / silenceBlockSamples);
  if (blockCount < silenceMinBlocks * 2) return { startBytes: 0, endBytes: pcm.length, trimmed: false };

  const blockSilent = new Uint8Array(blockCount);
  for (let b = 0; b < blockCount; b++) {
    let sumSq = 0;
    const baseSample = b * silenceBlockSamples;
    for (let s = 0; s < silenceBlockSamples; s++) {
      const v = pcm.readInt16LE((baseSample + s) * 2);
      sumSq += v * v;
    }
    if (Math.sqrt(sumSq / silenceBlockSamples) <= silenceNoiseThreshold) blockSilent[b] = 1;
  }

  let leadingBlocks = 0;
  while (leadingBlocks < blockCount && blockSilent[leadingBlocks] === 1) leadingBlocks++;
  let trailingBlocks = 0;
  while (trailingBlocks < blockCount - leadingBlocks && blockSilent[blockCount - 1 - trailingBlocks] === 1) trailingBlocks++;

  const padBytes = speechGuardPadMs * bytesPerMs;
  let startBytes = leadingBlocks >= silenceMinBlocks
    ? Math.max(0, leadingBlocks * silenceBlockSamples * 2 - padBytes) : 0;
  let endBytes = trailingBlocks >= silenceMinBlocks
    ? Math.min(pcm.length, (blockCount - trailingBlocks) * silenceBlockSamples * 2 + padBytes) : pcm.length;

  startBytes &= ~1;
  endBytes &= ~1;
  if (endBytes - startBytes < 50 * bytesPerMs) return { startBytes: 0, endBytes: pcm.length, trimmed: false };
  return { startBytes, endBytes, trimmed: startBytes > 0 || endBytes < pcm.length };
}
type Take = NonNullable<CreatorDubbingSegment['adopted']>;
type Entry = Pick<CreatorDubbingSegment, 'adopted' | 'candidate'> & { previousAiTake?: Take };
type Entries = Record<string, Entry>;
type InitialSegment = Omit<CreatorDubbingSegment, 'adopted' | 'candidate' | 'canUndoRewrite'>;
const planShortCueSchema = z.object({
  start: z.number().finite().nonnegative(),
  end: z.number().finite().positive(),
  text: z.string(),
  source_text: z.string().optional(),
  timing_mode: z.enum(['word_aligned', 'estimated_proportional']).optional()
});
const planSchema = z.array(z.object({
  index: z.number().int().positive(),
  unit_id: z.string().optional(),
  sentence_id: z.number().int().optional(),
  sub_segment_index: z.number().int().optional(),
  cue_indexes: z.array(z.number().int().positive()).optional(),
  original_start: z.number().finite().nonnegative(),
  original_end: z.number().finite().positive(),
  new_start: z.number().finite().nonnegative().optional(),
  new_end: z.number().finite().nonnegative().optional(),
  lead_borrow: z.number().finite().nonnegative().optional(),
  trail_borrow: z.number().finite().nonnegative().optional(),
  protected_before: z.boolean().optional(),
  protected_after: z.boolean().optional(),
  timing_confidence: z.enum(['word_aligned', 'interpolated', 'imported_target_only']).optional(),
  original_text: z.string().optional(),
  source_text: z.string().optional(),
  clean_text: z.string().optional(),
  spoken_text: z.string(),
  actual_duration: z.number().finite().positive(),
  fitted_duration: z.number().finite().nonnegative().optional(),
  rewrite_attempts: z.number().int().nonnegative().optional(),
  preflight_rewritten: z.boolean().optional(),
  speed_factor: z.number().finite().nonnegative().optional(),
  effective_speed: z.number().finite().nonnegative().optional(),
  issue_state: z.enum(['ok', 'needs_action_overrun', 'needs_action_underrun']).optional(),
  short_cues: z.array(planShortCueSchema).optional()
})).nonempty();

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
  const initialAudio = [...job.artifacts].reverse().find(item => item.kind === 'dubbed_audio'
    && snapshot.artifactRefs.dubbed_audio?.includes(item.id)
    && item.metadata?.dubbingSubtitleId === artifact.id);
  const initial = initialAudio?.metadata.dubbingSegments;
  return { artifact, path: artifact.path, scope: JSON.stringify([source, snapshot.state.targetLanguage]),
    sourcePath: [...job.artifacts].reverse().find(item => item.kind === 'source_subtitle'
      && snapshot.artifactRefs.source_subtitle?.includes(item.id) && item.path
      && (item.status === 'completed' || item.status === 'stale'))?.path,
    targetLanguage: typeof snapshot.state.targetLanguage === 'string' ? snapshot.state.targetLanguage : '',
    initial: Array.isArray(initial) ? initial as InitialSegment[] : undefined };
}

function withTakes(segment: InitialSegment, entry?: Entry): CreatorDubbingSegment {
  return { ...segment, adopted: entry?.adopted, candidate: entry?.candidate,
    canUndoRewrite: entry?.previousAiTake ? true : undefined };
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

  async function updateEntries(jobId: string, change: (entries: Entries) => Entries) {
    const work = (locks.get(jobId) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const all = await entries(jobId);
      const next = change(all);
      const temp = join(root(jobId), `${randomUUID()}.json`);
      await mkdir(root(jobId), { recursive: true });
      try {
        await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
        await rename(temp, manifest(jobId));
      } finally { await rm(temp, { force: true }); }
      return next;
    });
    locks.set(jobId, work);
    try { return await work; }
    finally { if (locks.get(jobId) === work) locks.delete(jobId); }
  }

  async function update(jobId: string, key: string, change: (entry: Entry) => Entry) {
    return (await updateEntries(jobId, all => ({ ...all, [key]: change(all[key] ?? {}) })))[key]!;
  }

  async function list(jobId: string, subtitle: string, scope: string, initial?: InitialSegment[]): Promise<CreatorDubbingSegment[]> {
    const takes = await entries(jobId);
    if (initial) return initial.map(segment => withTakes(segment, takes[segment.id]));
    const cues = await validateSrtFile(subtitle, { allowOverlaps: true });
    const occurrences = new Map<string, number>();
    return cues.map(cue => {
      const identity = JSON.stringify([scope, cue.startMs, cue.endMs, cue.text]);
      const occurrence = occurrences.get(identity) ?? 0;
      occurrences.set(identity, occurrence + 1);
      const id = createHash('sha256').update(`${identity}:${occurrence}`).digest('hex');
      return withTakes({ id, cueIndex: cue.index, startMs: cue.startMs, endMs: cue.endMs, text: cue.text }, takes[id]);
    });
  }

  async function decode(source: string, filters: string[], signal?: AbortSignal) {
    return (await run(input.ffmpeg, [
      '-nostdin', '-v', 'error', '-i', source, '-map', '0:a:0',
      '-ac', '1', '-ar', String(rate), ...(filters.length ? ['-af', filters.join(',')] : []),
      '-f', 's16le', 'pipe:1'
    ], { encoding: 'buffer', timeout: 60_000, maxBuffer: 64 * 1024 * 1024, signal })).stdout;
  }

  async function seed(
    jobId: string,
    stageRunId: string,
    subtitle: string,
    workdir: string,
    signal?: AbortSignal,
    options?: { targetLanguage?: string }
  ) {
    const directory = join(workdir, 'dubbing');
    const plan = planSchema.parse(JSON.parse(await readFile(join(directory, 'dubbing_plan.json'), 'utf8')));
    const firstPass = await readFile(join(directory, 'first_pass', 'plan.json'), 'utf8')
      .then(data => planSchema.parse(JSON.parse(data)))
      .catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      });
    const cues = new Map((await validateSrtFile(subtitle, { allowOverlaps: true })).map(cue => [cue.index, cue]));
    const measurements = new Map(firstPass.map(item => [item.index, item]));
    const measurementsByUnit = new Map(firstPass.filter(item => item.unit_id).map(item => [item.unit_id!, item]));
    const segments: InitialSegment[] = [];
    const adopted: Entries = {};
    const written: string[] = [];
    let lastEnd = 0;
    await mkdir(root(jobId), { recursive: true });
    try {
      for (const item of plan) {
        signal?.throwIfAborted();
        const startMs = Math.round(item.original_start * 1000);
        const endMs = Math.round(item.original_end * 1000);
        const actualStartMs = Math.round((item.new_start ?? item.original_start) * 1000);
        const actualEndMs = Math.round((item.new_end ?? item.original_end) * 1000);
        const indexes = item.cue_indexes?.length ? item.cue_indexes : [item.index];
        const translated = indexes.map(index => cues.get(index));
        if (startMs < lastEnd || endMs <= startMs || translated.some(cue => !cue)) {
          throw new CreatorExecutorError('dubbing_segments_incomplete', 'Dubbing plan does not match the translation windows');
        }
        lastEnd = endMs;
        const idInput = item.unit_id ? [stageRunId, indexes, item.unit_id] : [stageRunId, indexes];
        const id = createHash('sha256').update(JSON.stringify(idInput)).digest('hex');
        const unitMeasurement = item.unit_id ? measurementsByUnit.get(item.unit_id) : undefined;
        const measured = unitMeasurement ? [unitMeasurement] : indexes.map(index => measurements.get(index));
        const translationDurationMs = measured.every(value => value !== undefined)
          ? Math.round(measured.reduce((sum, value) => sum + value!.actual_duration * 1000, 0))
          : indexes.length === 1 && (item.rewrite_attempts ?? 0) === 0 && !item.preflight_rewritten && item.clean_text === item.spoken_text
            ? Math.round(item.actual_duration * 1000) : undefined;

        const issueState: CreatorDubbingIssueState = item.issue_state ?? 'ok';
        const fittedPath = join(directory, 'segments', 'fitted', `${item.index}.wav`);
        const rawPath = join(directory, 'segments', 'raw', `${item.index}.wav`);
        let pcm: Buffer;
        try {
          pcm = await decode(fittedPath, [], signal);
        } catch (err) {
          if (issueState === 'needs_action_overrun') {
            pcm = await decode(rawPath, [], signal);
          } else {
            throw err;
          }
        }
        const allowedDurationMs = Math.max(endMs - startMs, actualEndMs - actualStartMs) + 10;
        if (!pcm.length || (issueState !== 'needs_action_overrun' && pcm.length > allowedDurationMs * bytesPerMs)) {
          throw new CreatorExecutorError('dubbing_segments_incomplete', 'A generated dubbing segment is invalid');
        }
        const naturalDurationMs = Math.round(item.actual_duration * 1000);
        const durationMs = Math.ceil(pcm.length / bytesPerMs);
        const shortCues: CreatorDubbingShortCue[] = item.short_cues?.length
          ? item.short_cues.map(sc => ({
            startMs: Math.round(sc.start * 1000),
            endMs: Math.round(sc.end * 1000),
            text: sc.text,
            ...(sc.source_text ? { sourceText: sc.source_text } : {}),
            ...(sc.timing_mode ? { timingMode: sc.timing_mode } : {})
          }))
          : buildTakeShortCues({
            text: item.spoken_text,
            actualStartMs,
            actualEndMs,
            targetLanguage: options?.targetLanguage,
            sourceText: item.source_text,
            origCues: translated.map(cue => ({ text: cue!.text }))
          });
        const speedFactor = item.effective_speed && item.effective_speed > 0
          ? item.effective_speed
          : (item.speed_factor && item.speed_factor > 0 ? item.speed_factor : 1);
        const take: Take = {
          id: randomUUID(),
          text: item.spoken_text,
          durationMs,
          naturalDurationMs,
          speedFactor,
          actualStartMs,
          actualEndMs,
          issueState,
          shortCues
        };
        await writeFile(file(jobId, take.id), Buffer.concat([wavHeader(pcm.length), pcm]), { mode: 0o600, flag: 'wx' });
        written.push(take.id);
        adopted[id] = { adopted: take };
        segments.push({
          id,
          startMs,
          endMs,
          cueIndex: indexes[0]!,
          cueIndexes: indexes,
          ...(item.unit_id ? { unitId: item.unit_id } : {}),
          ...(item.sentence_id ? { sentenceId: item.sentence_id } : {}),
          ...(item.sub_segment_index !== undefined ? { subSegmentIndex: item.sub_segment_index } : {}),
          ...(item.source_text ? { sourceText: item.source_text } : {}),
          text: translated.map(cue => cue!.text).join(' '),
          originalTranslatedText: item.original_text?.trim() || translated.map(cue => cue!.text).join(' '),
          ...(item.protected_before ? { protectedPauseBefore: true } : {}),
          ...(item.protected_after ? { protectedPauseAfter: true } : {}),
          ...(item.timing_confidence ? { timingConfidence: item.timing_confidence } : {}),
          ...(translationDurationMs === undefined ? {} : { translationDurationMs, translationDurationEstimated: indexes.length > 1 && !unitMeasurement })
        });
      }
      await updateEntries(jobId, all => ({ ...all, ...adopted }));
      return segments;
    } catch (error) {
      await Promise.all(written.map(id => rm(file(jobId, id), { force: true })));
      throw error;
    }
  }

  async function generate(
    jobId: string,
    segment: CreatorDubbingSegment,
    request: CreatorDubbingSynthesis,
    signal?: AbortSignal,
    rewrite?: { assertCurrent(): void },
    options?: { neighborBounds?: { prevEndMs?: number; nextStartMs?: number }; targetLanguage?: string }
  ) {
    const windowMs = segment.endMs - segment.startMs;
    const id = randomUUID();
    const directory = root(jobId);
    await mkdir(directory, { recursive: true });
    const source = join(directory, `${id}.source`);
    try {
      const spokenText = cleanSpokenDubbingText(request.text);
      const audio = await input.synthesize(jobId, { ...request, text: spokenText }, signal);
      signal?.throwIfAborted();
      await writeFile(source, audio, { mode: 0o600 });
      const rawPcm = await decode(source, [], signal);
      const bounds = detectSpeechBounds(rawPcm);
      let pcm = rawPcm.subarray(bounds.startBytes, bounds.endBytes);
      const naturalDurationMs = Math.ceil(pcm.length / bytesPerMs);
      if (!naturalDurationMs) {
        throw new CreatorExecutorError('dubbing_segment_too_long', 'Synthesized speech audio is empty');
      }

      const leftGapMs = options?.neighborBounds?.prevEndMs !== undefined
        ? segment.startMs - options.neighborBounds.prevEndMs
        : 0;
      const rightGapMs = options?.neighborBounds?.nextStartMs !== undefined
        ? options.neighborBounds.nextStartMs - segment.endMs
        : 0;
      const availRightMs = segment.protectedPauseAfter || rightGapMs < minSafeGapMs
        ? 0
        : Math.min(maxBorrowTotalMs, Math.max(0, rightGapMs - minSafeGapMs));
      const availLeftMs = segment.protectedPauseBefore || leftGapMs < minSafeGapMs
        ? 0
        : Math.min(maxLeadBorrowMs, Math.max(0, leftGapMs - minSafeGapMs));

      const trimPrefix = bounds.trimmed
        ? `atrim=start=${(bounds.startBytes / bytesPerMs / 1000).toFixed(6)}:end=${(bounds.endBytes / bytesPerMs / 1000).toFixed(6)},asetpts=PTS-STARTPTS,`
        : '';

      let trailBorrowMs = 0;
      let leadBorrowMs = 0;
      let issueState: CreatorDubbingIssueState = 'ok';
      let speedFactor = 1;

      if (naturalDurationMs > windowMs) {
        const needMs = naturalDurationMs - windowMs;
        trailBorrowMs = Math.min(needMs, availRightMs);
        leadBorrowMs = Math.min(Math.max(0, needMs - trailBorrowMs), availLeftMs, Math.max(0, maxBorrowTotalMs - trailBorrowMs));
        const borrowedWindowMs = windowMs + trailBorrowMs + leadBorrowMs;
        const requiredSpeed = naturalDurationMs / Math.max(50, borrowedWindowMs);
        if (requiredSpeed > maxSpeed + 1e-6) {
          throw new CreatorExecutorError('dubbing_segment_too_long', 'Speech exceeds the 1.10x maximum speed limit for this window');
        }
        if (naturalDurationMs > borrowedWindowMs) {
          let targetSpeed = Math.min(maxSpeed, Math.max(1.001, Math.ceil((naturalDurationMs / Math.max(50, borrowedWindowMs - 5)) * 1000) / 1000));
          pcm = await decode(source, [`${trimPrefix}atempo=${targetSpeed.toFixed(4)},asetpts=PTS-STARTPTS`], signal);
          let fittedMs = Math.ceil(pcm.length / bytesPerMs);
          if (fittedMs > borrowedWindowMs + 2) {
            const nudgeSpeed = Math.min(maxSpeed, Math.ceil(targetSpeed * (fittedMs / Math.max(50, borrowedWindowMs - 5)) * 1000) / 1000);
            if (nudgeSpeed > targetSpeed && nudgeSpeed <= maxSpeed) {
              targetSpeed = nudgeSpeed;
              pcm = await decode(source, [`${trimPrefix}atempo=${targetSpeed.toFixed(4)},asetpts=PTS-STARTPTS`], signal);
              fittedMs = Math.ceil(pcm.length / bytesPerMs);
            }
          }
          const eff = naturalDurationMs / Math.max(1, fittedMs);
          if (!fittedMs || fittedMs > borrowedWindowMs + 5 || eff > maxSpeed + 0.005) {
            throw new CreatorExecutorError('dubbing_segment_too_long', 'Speech exceeds the 1.10x maximum speed limit after fitting');
          }
          speedFactor = Number(eff.toFixed(4));
        }
      } else {
        const rawRatio = naturalDurationMs / Math.max(50, windowMs);
        if (rawRatio < minSpeed - 1e-6) {
          const slowedTarget = Math.min(0.96, 0.908);
          if (naturalDurationMs / slowedTarget <= windowMs) {
            const candidatePcm = await decode(source, [`${trimPrefix}atempo=${slowedTarget.toFixed(4)},asetpts=PTS-STARTPTS`], signal);
            const candidateMs = Math.ceil(candidatePcm.length / bytesPerMs);
            if (candidateMs > 0 && candidateMs <= windowMs) {
              pcm = candidatePcm;
              speedFactor = Number((naturalDurationMs / candidateMs).toFixed(4));
            }
          }
        } else {
          const targetDurMs = Math.max(naturalDurationMs, windowMs - naturalBreathMs);
          const desired = Math.max(minSpeed, Math.min(1, naturalDurationMs / Math.max(50, targetDurMs)));
          if (desired < 0.985 && (windowMs - naturalDurationMs) > naturalBreathMs) {
            const candidatePcm = await decode(source, [`${trimPrefix}atempo=${desired.toFixed(4)},asetpts=PTS-STARTPTS`], signal);
            const candidateMs = Math.ceil(candidatePcm.length / bytesPerMs);
            if (candidateMs > 0 && candidateMs <= windowMs) {
              pcm = candidatePcm;
              speedFactor = Number((naturalDurationMs / candidateMs).toFixed(4));
            }
          }
        }
      }

      const durationMs = Math.ceil(pcm.length / bytesPerMs);
      if (naturalDurationMs <= windowMs && (windowMs - durationMs > 500 && durationMs / Math.max(50, windowMs) < 0.85)) {
        issueState = 'needs_action_underrun';
      }
      const borrowedWindowMs = windowMs + trailBorrowMs + leadBorrowMs;
      if (!durationMs || durationMs > borrowedWindowMs + 5) {
        throw new CreatorExecutorError('dubbing_segment_too_long', 'Speech does not fit this subtitle window');
      }
      const actualStartMs = Math.max(0, segment.startMs - leadBorrowMs);
      const actualEndMs = actualStartMs + durationMs;
      const shortCues = buildTakeShortCues({
        text: request.text,
        actualStartMs,
        actualEndMs,
        targetLanguage: options?.targetLanguage,
        sourceText: segment.sourceText
      });

      signal?.throwIfAborted();
      const take: Take = {
        id,
        text: request.text,
        durationMs,
        naturalDurationMs,
        speedFactor,
        actualStartMs,
        actualEndMs,
        issueState,
        shortCues
      };
      await writeFile(file(jobId, id), Buffer.concat([wavHeader(pcm.length), pcm]), { mode: 0o600, flag: 'wx' });
      try {
        return withTakes(segment, await update(jobId, segment.id, entry => {
          signal?.throwIfAborted();
          if (rewrite) {
            rewrite.assertCurrent();
            if (entry.adopted?.id !== segment.adopted?.id || entry.candidate?.id !== segment.candidate?.id) {
              throw new CreatorExecutorError('dubbing_take_changed', 'The dubbing take changed');
            }
            return entry.adopted ? { adopted: take, previousAiTake: entry.adopted } : { adopted: take };
          }
          return segment.cueIndexes && !entry.adopted ? { adopted: take } : { ...entry, candidate: take };
        }));
      } catch (error) {
        await rm(file(jobId, id), { force: true });
        throw error;
      }
    } finally {
      await rm(source, { force: true });
    }
  }

  async function resolveCandidate(jobId: string, segment: CreatorDubbingSegment, takeId: string, adopt: boolean) {
    return withTakes(segment, await update(jobId, segment.id, entry => {
      if (entry.candidate?.id !== takeId) throw new CreatorExecutorError('dubbing_take_changed', 'The candidate take changed');
      return adopt ? { adopted: entry.candidate } : { adopted: entry.adopted, previousAiTake: entry.previousAiTake };
    }));
  }

  async function undoRewrite(jobId: string, segment: CreatorDubbingSegment, takeId: string) {
    return withTakes(segment, await update(jobId, segment.id, entry => {
      if (entry.adopted?.id !== takeId || !entry.previousAiTake || entry.candidate) {
        throw new CreatorExecutorError('dubbing_take_changed', 'The AI rewrite is no longer current');
      }
      return { adopted: entry.previousAiTake };
    }));
  }

  async function assemble(jobId: string, segments: CreatorDubbingSegment[], output: string, signal?: AbortSignal, durationMs = 0, allowCandidates = false) {
    const segStart = (segment: CreatorDubbingSegment) => segment.adopted?.actualStartMs ?? segment.startMs;
    const segEnd = (segment: CreatorDubbingSegment) => segment.adopted?.actualEndMs ?? segment.endMs;
    const sorted = [...segments].sort((a, b) => segStart(a) - segStart(b));
    let end = 0;
    for (const segment of sorted) {
      if (!segment.adopted) throw new CreatorExecutorError('dubbing_segments_incomplete', 'Some dubbing segments are missing or outdated');
      if (segment.candidate && !allowCandidates) throw new CreatorExecutorError('dubbing_segments_incomplete', 'Some dubbing candidates still need review');
      if (segment.adopted.issueState === 'needs_action_overrun' || (segment.adopted.speedFactor ?? 1) > maxSpeed + 0.005) {
        throw new CreatorExecutorError('dubbing_segment_too_long', 'Some dubbing segments exceed the 1.10x speed limit and require editing');
      }
      if (segStart(segment) < end - 2) throw new CreatorExecutorError('dubbing_segments_overlap', 'Subtitle windows overlap');
      end = Math.max(segEnd(segment), segment.endMs);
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
        const targetStartMs = segStart(segment);
        const targetPosBytes = Math.max(position, targetStartMs * bytesPerMs);
        await pad(targetPosBytes);
        const pcm = (await readFile(file(jobId, segment.adopted!.id))).subarray(44);
        const slotCapMs = Math.max(segment.endMs - segment.startMs, segEnd(segment) - targetStartMs) + 5;
        if (!pcm.length || pcm.length > slotCapMs * bytesPerMs) {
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
  return { list, seed, generate, resolveCandidate, undoRewrite, assemble, openTake };
}

export type DubbingSegments = ReturnType<typeof createDubbingSegments>;
