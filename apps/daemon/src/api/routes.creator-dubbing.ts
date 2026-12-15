import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { CreatorJob, RuntimeErrorCode } from '@opencreator/protocol';
import { z } from 'zod/v3';
import { CreatorExecutorError } from '../creator/executor.js';
import { publicFactsFromFailure } from '../creator/public-error-facts.js';
import { dubbingSubtitle, type DubbingSegments } from '../creator/krillin/dubbing-segments.js';
import type { DubbingRewriter } from '../creator/krillin/dubbing-rewrite.js';
import { KrillinTtsServiceError } from '../creator/krillin/tts-service.js';
import { validateSrtFile } from '../creator/validators/srt.js';
import { GatewayError } from '../gateway/client.js';
import { apiError } from './errors.js';

const versionParams = z.object({ id: z.string(), version: z.coerce.number().int().positive() });
const segmentId = z.string().regex(/^[a-f0-9]{64}$/);
const takeId = z.string().uuid();
const synthesis = z.object({
  text: z.string().trim().min(1).max(5000),
  provider: z.enum(['openai', 'aliyun', 'minimax', 'volcengine', 'edge-tts']).optional(),
  model: z.string().trim().min(1).max(256).optional(),
  voiceId: z.string().trim().min(1).max(256).optional()
}).strict();

const rewriteRequest = synthesis.omit({ text: true }).extend({
  takeId: takeId.optional(),
  text: z.string().trim().min(1).max(5000).optional()
}).strict();
const sameDialogue = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]+/gu, '');

export function registerCreatorDubbingRoutes(server: FastifyInstance, getJob: (id: string) => CreatorJob | undefined,
  dubbing?: DubbingSegments, rewrite?: DubbingRewriter) {
  if (!dubbing) return;
  const route = '/creator/jobs/:id/dubbing/:version';
  function context(params: unknown) {
    const { id, version } = versionParams.parse(params);
    const job = getJob(id);
    if (!job) throw new CreatorExecutorError('creator_job_not_found', 'Creator job not found');
    return { job, version, ...dubbingSubtitle(job, version) };
  }
  function fail(reply: FastifyReply, error: unknown) {
    if (error instanceof z.ZodError) return reply.code(400).send(apiError('creator_action_invalid', 'Invalid dubbing request'));
    if (error instanceof KrillinTtsServiceError) {
      return reply.code(error.statusCode).send(apiError(error.code as RuntimeErrorCode, error.message,
        undefined, undefined, error.publicFacts));
    }
    if (error instanceof CreatorExecutorError) {
      const code = error.code as RuntimeErrorCode;
      return reply.code(error.code.endsWith('_not_found') ? 404 : 409).send(apiError(code, error.message));
    }
    if (error instanceof GatewayError) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 503;
      const suppliedFacts = (error as GatewayError & { publicFacts?: unknown }).publicFacts;
      const failure = suppliedFacts === undefined && error.diagnostics?.networkCode
        ? { code: error.code, cause: { code: error.diagnostics.networkCode } }
        : error;
      const facts = publicFactsFromFailure(failure, 'opencreator-gateway');
      return reply.code(status).send(apiError('creator_tts_upstream_error', 'The speech service request failed', {
        gatewayCode: error.code,
        ...(error.diagnostics === undefined ? {} : { gatewayDiagnostics: error.diagnostics })
      }, undefined, {
        ...facts,
        ...(facts.httpStatus === undefined ? { httpStatus: error.diagnostics?.httpStatus ?? status } : {})
      }));
    }
    server.log.error(error);
    return reply.code(500).send(apiError('creator_tts_upstream_error', 'Dubbing operation failed'));
  }
  server.get(route, async (request, reply) => {
    try {
      const { job, path, scope, initial } = context(request.params);
      return reply.header('Cache-Control', 'no-store').send({ segments: await dubbing.list(job.id, path, scope, initial) });
    } catch (error) { return fail(reply, error); }
  });
  const generating = new Set<string>();
  async function generate(request: FastifyRequest, reply: FastifyReply, rewriteText?: DubbingRewriter) {
    const controller = new AbortController();
    const abort = () => { if (!reply.raw.writableEnded) controller.abort(); };
    reply.raw.once('close', abort);
    let lock: string | undefined;
    try {
      const { job, version, path, scope, initial, sourcePath, targetLanguage } = context(request.params);
      const id = segmentId.parse((request.params as { segmentId: string }).segmentId);
      const key = `${job.id}:${id}`;
      if (generating.has(key)) throw new CreatorExecutorError('creator_stage_already_running', 'This segment is already generating');
      generating.add(key);
      lock = key;
      const segments = await dubbing!.list(job.id, path, scope, initial);
      const index = segments.findIndex(value => value.id === id);
      const segment = segments[index];
      if (!segment) throw new CreatorExecutorError('creator_artifact_not_found', 'Dubbing segment not found');
      const assertCurrent = () => {
        const current = context({ id: job.id, version });
        if (current.path !== path || current.scope !== scope || (rewriteText && (
          current.sourcePath !== sourcePath || (initial !== undefined && !current.initial?.some(item => item.id === id))
        ))) {
          throw new CreatorExecutorError('dubbing_take_changed', 'Subtitles changed during generation');
        }
      };
      const neighborBounds = {
        prevEndMs: index > 0 ? (segments[index - 1]!.adopted?.actualEndMs ?? segments[index - 1]!.endMs) : 0,
        nextStartMs: index + 1 < segments.length ? (segments[index + 1]!.adopted?.actualStartMs ?? segments[index + 1]!.startMs) : undefined
      };
      const generateOptions = { neighborBounds, targetLanguage };
      if (rewriteText) {
        const { takeId: expected, text: draftText, ...speech } = rewriteRequest.parse(request.body);
        if (segment.candidate || (segment.adopted ? segment.adopted.id !== expected : expected !== undefined)) {
          throw new CreatorExecutorError('dubbing_take_changed', 'The dubbing take changed');
        }
        const cueIndexes = new Set(segment.cueIndexes ?? [segment.cueIndex]);
        const sourceText = sourcePath ? (await validateSrtFile(sourcePath, { allowOverlaps: true }))
          .filter(cue => cueIndexes.has(cue.index)).map(cue => cue.text).join(' ') : (segment.sourceText ?? '');
        const currentText = draftText ?? segment.adopted?.text ?? segment.text;
        const naturalDurationMs = draftText === undefined ? segment.adopted?.naturalDurationMs : undefined;
        const text = (await rewriteText({
          jobId: job.id, targetLanguage, sourceText, translation: segment.originalTranslatedText ?? segment.text, currentText,
          windowMs: segment.endMs - segment.startMs,
          ...(naturalDurationMs === undefined ? {} : { naturalDurationMs }),
          ...(draftText === undefined ? {} : { shorten: true }),
          previous: segments[index - 1]?.text, next: segments[index + 1]?.text
        }, controller.signal)).trim();
        if (!text || text.length > 5000 || /[\r\n]/.test(text)) {
          throw new CreatorExecutorError('dubbing_rewrite_failed', 'The rewritten dialogue is invalid');
        }
        if (!sameDialogue(text) || sameDialogue(text) === sameDialogue(currentText)) {
          throw new CreatorExecutorError('dubbing_rewrite_unchanged', 'No different dialogue was generated');
        }
        controller.signal.throwIfAborted();
        assertCurrent();
        return { segment: await dubbing!.generate(job.id, segment, { ...speech, text }, controller.signal, { assertCurrent }, generateOptions) };
      }
      const result = await dubbing!.generate(job.id, segment, synthesis.parse(request.body), controller.signal, undefined, generateOptions);
      assertCurrent();
      return { segment: result };
    } catch (error) { if (!controller.signal.aborted) return fail(reply, error); }
    finally {
      if (lock) generating.delete(lock);
      reply.raw.off('close', abort);
    }
  }
  server.post(`${route}/:segmentId/generate`, (request, reply) => generate(request, reply));
  if (rewrite) {
    server.post(`${route}/:segmentId/rewrite`, (request, reply) => generate(request, reply, rewrite));
    server.post(`${route}/:segmentId/undo-rewrite`, async (request, reply) => {
      try {
        const { job, path, scope, initial } = context(request.params);
        const id = segmentId.parse((request.params as { segmentId: string }).segmentId);
        const body = z.object({ takeId }).strict().parse(request.body);
        if (generating.has(`${job.id}:${id}`)) {
          throw new CreatorExecutorError('creator_stage_already_running', 'This segment is already generating');
        }
        const segment = (await dubbing.list(job.id, path, scope, initial)).find(value => value.id === id);
        if (!segment) throw new CreatorExecutorError('creator_artifact_not_found', 'Dubbing segment not found');
        return { segment: await dubbing.undoRewrite(job.id, segment, body.takeId) };
      } catch (error) { return fail(reply, error); }
    });
  }
  server.post(`${route}/:segmentId/decision`, async (request, reply) => {
    try {
      const { job, path, scope, initial } = context(request.params);
      const id = segmentId.parse((request.params as { segmentId: string }).segmentId);
      const body = z.object({ takeId, adopt: z.boolean() }).strict().parse(request.body);
      const segment = (await dubbing.list(job.id, path, scope, initial)).find(value => value.id === id);
      if (!segment) throw new CreatorExecutorError('creator_artifact_not_found', 'Dubbing segment not found');
      return { segment: await dubbing.resolveCandidate(job.id, segment, body.takeId, body.adopt) };
    } catch (error) { return fail(reply, error); }
  });
  server.get(`${route}/takes/:takeId`, async (request, reply) => {
    try {
      const { job } = context(request.params);
      const id = takeId.parse((request.params as { takeId: string }).takeId);
      return reply.type('audio/wav').send(createReadStream(await dubbing.openTake(job.id, id)));
    } catch (error) { return fail(reply, error); }
  });
  server.get(`${route}/track`, async (request, reply) => {
    let temp: string | undefined;
    try {
      const { job, path, scope, initial } = context(request.params);
      const segments = await dubbing.list(job.id, path, scope, initial);
      const directory = temp = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-'));
      const output = join(directory, 'track.wav');
      await dubbing.assemble(job.id, segments, output, undefined, 0, initial !== undefined);
      const stream = createReadStream(output);
      stream.once('close', () => { void rm(directory, { recursive: true, force: true }).catch(() => {}); });
      return reply.type('audio/wav').header('Cache-Control', 'no-store').send(stream);
    } catch (error) {
      if (temp) await rm(temp, { recursive: true, force: true });
      return fail(reply, error);
    }
  });
}
