import type { CreateVideoGenerationRequest } from '@opencreator/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { GatewayError } from '../gateway/client.js';
import {
  VideoGenerationError,
  type VideoGenerationService
} from '../video-generation/service.js';
import { apiError } from './errors.js';

export async function registerVideoGenerationAssetRoutes(
  server: FastifyInstance,
  service: VideoGenerationService
): Promise<void> {
  if (!service.uploadReference) return;
  server.addContentTypeParser('application/vnd.opencreator.video-reference', { parseAs: 'buffer', bodyLimit: 100_000_000 }, (_request, body, done) => done(null, body));
  server.post<{ Body: Buffer; Querystring: { mime?: string } }>('/video-generation/assets', { bodyLimit: 100_000_000 }, async (request, reply) => {
    try { return await service.uploadReference!(request.body, request.query.mime ?? ''); }
    catch (error) { return sendError(reply, error); }
  });
}

export async function registerVideoGenerationRoutes(
  server: FastifyInstance,
  service: VideoGenerationService
): Promise<void> {
  await registerVideoGenerationAssetRoutes(server, service);
  server.post<{ Body: CreateVideoGenerationRequest }>(
    '/video-generation/results',
    { config: { bodyLimit: 8 * 1024 * 1024 } },
    async (request, reply) => {
      try {
        return reply.code(202).send({ result: await service.create(request.body) });
      } catch (error) {
        return sendError(reply, error);
      }
    }
  );

  server.get<{ Params: { id: string } }>('/video-generation/results/:id', async (request, reply) => {
    try {
      return { result: await service.refresh(request.params.id) };
    } catch (error) {
      return sendError(reply, error);
    }
  });

  server.get<{ Params: { id: string } }>('/video-generation/results/:id/content', async (request, reply) => {
    try {
      const { result, content } = await service.read(request.params.id);
      return reply
        .header('Content-Type', result.mime)
        .header('Content-Disposition', contentDisposition(result.fileName ?? 'OpenCreator-video.mp4'))
        .header('Content-Length', String(content.length))
        .header('Cache-Control', 'no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(content);
    } catch (error) {
      return sendError(reply, error);
    }
  });
}

function sendError(reply: FastifyReply, error: unknown) {
  if (error instanceof VideoGenerationError) {
    return reply.code(error.statusCode).send(apiError(error.code, error.message, undefined, undefined, error.publicFacts));
  }
  if (error instanceof GatewayError) {
    const code = error.status === 401 ? 'GATEWAY_AUTH_REQUIRED' : error.code === 'account_disabled' ? 'GATEWAY_ACCOUNT_DISABLED'
      : error.status === 402 ? 'GATEWAY_CREDITS_INSUFFICIENT' : error.status === 409 ? 'GATEWAY_REQUEST_CONFLICT'
        : error.code === 'services_not_ready' ? 'GATEWAY_SERVICES_NOT_READY' : 'GATEWAY_UNAVAILABLE';
    return reply.code(error.status).send(apiError(code, error.message, { gatewayCode: error.code }));
  }
  throw error;
}

function contentDisposition(fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="generated-video"; filename*=UTF-8''${encoded}`;
}
