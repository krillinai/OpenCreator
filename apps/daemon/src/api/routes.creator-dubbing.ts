import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { CreatorJob, RuntimeErrorCode } from '@opencreator/protocol';
import { z } from 'zod/v3';
import { CreatorExecutorError } from '../creator/executor.js';
import { dubbingSubtitle, type DubbingSegments } from '../creator/krillin/dubbing-segments.js';
import { KrillinTtsServiceError } from '../creator/krillin/tts-service.js';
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

export function registerCreatorDubbingRoutes(server: FastifyInstance, getJob: (id: string) => CreatorJob | undefined, dubbing?: DubbingSegments) {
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
    if (error instanceof KrillinTtsServiceError) return reply.code(422).send(apiError(error.code as RuntimeErrorCode, 'Speech synthesis failed'));
    if (error instanceof CreatorExecutorError) {
      const code = error.code as RuntimeErrorCode;
      return reply.code(error.code.endsWith('_not_found') ? 404 : 409).send(apiError(code, error.message));
    }
    server.log.error(error);
    return reply.code(500).send(apiError('creator_tts_upstream_error', 'Dubbing operation failed'));
  }
  server.get(route, async (request, reply) => {
    try {
      const { job, path, scope } = context(request.params);
      return reply.header('Cache-Control', 'no-store').send({ segments: await dubbing.list(job.id, path, scope) });
    } catch (error) { return fail(reply, error); }
  });
  const generating = new Set<string>();
  server.post(`${route}/:segmentId/generate`, async (request, reply) => {
    const controller = new AbortController();
    const abort = () => { if (!reply.raw.writableEnded) controller.abort(); };
    reply.raw.once('close', abort);
    let lock: string | undefined;
    try {
      const { job, version, path, scope } = context(request.params);
      const id = segmentId.parse((request.params as { segmentId: string }).segmentId);
      const body = synthesis.parse(request.body);
      const key = `${job.id}:${id}`;
      if (generating.has(key)) throw new CreatorExecutorError('creator_stage_already_running', 'This segment is already generating');
      generating.add(key);
      lock = key;
      const segment = (await dubbing.list(job.id, path, scope)).find(value => value.id === id);
      if (!segment) throw new CreatorExecutorError('creator_artifact_not_found', 'Dubbing segment not found');
      const result = await dubbing.generate(job.id, segment, body, controller.signal);
      const current = context({ id: job.id, version });
      if (current.path !== path || current.scope !== scope) {
        throw new CreatorExecutorError('dubbing_take_changed', 'Subtitles changed during generation');
      }
      return { segment: result };
    } catch (error) { if (!controller.signal.aborted) return fail(reply, error); }
    finally {
      if (lock) generating.delete(lock);
      reply.raw.off('close', abort);
    }
  });
  server.post(`${route}/:segmentId/decision`, async (request, reply) => {
    try {
      const { job, path, scope } = context(request.params);
      const id = segmentId.parse((request.params as { segmentId: string }).segmentId);
      const body = z.object({ takeId, adopt: z.boolean() }).strict().parse(request.body);
      const segment = (await dubbing.list(job.id, path, scope)).find(value => value.id === id);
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
      const { job, path, scope } = context(request.params);
      const segments = await dubbing.list(job.id, path, scope);
      const directory = temp = await mkdtemp(join(tmpdir(), 'opencreator-dubbing-'));
      const output = join(directory, 'track.wav');
      await dubbing.assemble(job.id, segments, output);
      const stream = createReadStream(output);
      stream.once('close', () => { void rm(directory, { recursive: true, force: true }).catch(() => {}); });
      return reply.type('audio/wav').header('Cache-Control', 'no-store').send(stream);
    } catch (error) {
      if (temp) await rm(temp, { recursive: true, force: true });
      return fail(reply, error);
    }
  });
}
