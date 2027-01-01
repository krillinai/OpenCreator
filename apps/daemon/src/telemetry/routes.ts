import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v3';
import type { CreatorTelemetryOutbox } from './outbox.js';
import type { CreatorTelemetrySink } from './creator.js';
import { CREATOR_TELEMETRY_BATCH_SIZE } from './outbox.js';
import { apiError } from '../api/errors.js';

export async function registerTelemetryRoutes(
  server: FastifyInstance,
  outbox: CreatorTelemetryOutbox,
  sink?: CreatorTelemetrySink,
  readAuthState?: () => 'signed_in' | 'signed_out' | undefined,
  hasRunningStage?: () => boolean
): Promise<void> {
  if (readAuthState || hasRunningStage) server.get('/telemetry/activity-auth', (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const enabled = sink?.traceEnabled() !== false;
    const lastTaskActivityAt = enabled ? sink?.lastTaskActivityAt?.() : undefined;
    return {
      auth_state: enabled ? readAuthState?.() ?? 'unknown' : 'unknown',
      has_running_stage: enabled ? hasRunningStage?.() === true : false,
      ...(lastTaskActivityAt ? { last_task_activity_at: lastTaskActivityAt } : {})
    };
  });
  server.get('/telemetry/events', (request, reply) => {
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(CREATOR_TELEMETRY_BATCH_SIZE).optional()
    }).strict().safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid telemetry event query'));
    }
    outbox.dropExpired(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
    reply.header('Cache-Control', 'no-store');
    return { events: outbox.list(query.data.limit) };
  });

  server.post('/telemetry/events/ack', (request, reply) => {
    const body = z.object({
      event_ids: z.array(z.string().uuid()).min(1).max(CREATOR_TELEMETRY_BATCH_SIZE)
    }).strict().safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid telemetry event acknowledgment'));
    }
    return { acknowledged: outbox.ack(body.data.event_ids) };
  });
  server.get('/telemetry/task-events', async (request, reply) => {
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(CREATOR_TELEMETRY_BATCH_SIZE).optional()
    }).strict().safeParse(request.query);
    if (!query.success) {
      return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid telemetry task event query'));
    }
    reply.header('Cache-Control', 'no-store');
    const events = sink?.traceEnabled() === false ? [] : await outbox.listTrace(query.data.limit);
    return { events: sink?.traceEnabled() === false ? [] : events };
  });
  server.post('/telemetry/task-events/ack', async (request, reply) => {
    const body = z.object({ event_ids: z.array(z.string().uuid()).min(1).max(CREATOR_TELEMETRY_BATCH_SIZE) }).strict().safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid telemetry event acknowledgment'));
    return { acknowledged: await outbox.ackTrace(body.data.event_ids) };
  });
  if (sink) server.post('/telemetry/enabled', (request, reply) => {
    const body = z.object({ enabled: z.boolean() }).strict().safeParse(request.body);
    if (!body.success) return reply.code(400).send(apiError('VALIDATION_FAILED', 'Invalid telemetry setting'));
    sink.setEnabled(body.data.enabled);
    return { enabled: body.data.enabled };
  });
}
