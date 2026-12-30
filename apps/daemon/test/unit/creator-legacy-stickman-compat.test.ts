import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { registerCreatorRoutes } from '../../src/api/routes.creator.js';
import { createCreatorAgentRepository } from '../../src/creator/agent/repository.js';
import { createCreatorCommandDispatcher } from '../../src/creator/command-dispatcher.js';
import { createCreatorEventHub } from '../../src/creator/events.js';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { createCreatorService } from '../../src/creator/service.js';
import { createCreatorStageRunner } from '../../src/creator/stage-runner.js';
import { createDefaultCreatorTemplateRegistry } from '../../src/creator/templates/registry.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';

let tempDir = '';

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = '';
});

describe('legacy stickman database compatibility', () => {
  it('loads, inspects, rejects mutations, cancels, and deletes legacy stickman jobs cleanly', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-legacy-stickman-'));
    const db = openRuntimeDatabase(join(tempDir, 'runtime.sqlite'));
    const repository = createCreatorRepository(db);
    const templates = createDefaultCreatorTemplateRegistry();
    const service = createCreatorService({ repository, templates });
    const stageRunner = createCreatorStageRunner({
      repository,
      templates,
      executors: [],
      workRoot: join(tempDir, 'work')
    });

    const fixtures = [
      { id: 'legacy_stickman_v2', templateId: 'stickman-video', templateVersion: 2, stageStatus: 'running' as const },
      { id: 'legacy_stickman_v1', templateId: 'stickman-video', templateVersion: 1, stageStatus: 'queued' as const },
      { id: 'legacy_stickman_short', templateId: 'stickman', templateVersion: 1, stageStatus: 'queued' as const }
    ];

    const now = '2026-08-19T10:00:00.000Z';
    for (const fixture of fixtures) {
      db.prepare(`
        INSERT INTO creator_jobs (
          id, project_id, template_id, template_version, status, revision,
          preset_origin_json, state_json, agent_thread_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        fixture.id,
        'project_legacy',
        fixture.templateId,
        fixture.templateVersion,
        'running',
        1,
        null,
        JSON.stringify({ topic: `Legacy ${fixture.id}` }),
        null,
        now,
        now
      );
      repository.createStageRun({
        jobId: fixture.id,
        stageId: 'script',
        executor: 'stickman-content',
        status: fixture.stageStatus,
        scopeKey: null,
        inputFingerprint: null
      });
      repository.insertArtifact({
        jobId: fixture.id,
        kind: 'clean_video',
        status: 'completed',
        path: null,
        scopeKey: null,
        inputFingerprint: null,
        sha256: null,
        sourceArtifactIds: [],
        metadata: {}
      });
      repository.insertActivity({
        jobId: fixture.id,
        revision: 1,
        actor: 'user',
        action: 'create-job',
        summary: 'Created legacy stickman job',
        details: {}
      });
    }

    const events = createCreatorEventHub();
    const dispatcher = createCreatorCommandDispatcher({
      service,
      repository,
      receipts: createCreatorAgentRepository(db)
    });
    const server = Fastify();
    await registerCreatorRoutes(server, service, events, {
      dispatcher,
      stageRunner,
      jobsRoot: join(tempDir, 'work')
    });

    try {
      const listed = await server.inject({ method: 'GET', url: '/creator/jobs' });
      expect(listed.statusCode).toBe(200);
      expect(listed.json().jobs.map((job: { id: string }) => job.id).sort()).toEqual(
        fixtures.map(fixture => fixture.id).sort()
      );

      for (const fixture of fixtures) {
        const fetched = await server.inject({ method: 'GET', url: `/creator/jobs/${fixture.id}` });
        expect(fetched.statusCode).toBe(200);
        expect(fetched.json().job).toMatchObject({
          id: fixture.id,
          templateId: fixture.templateId,
          templateVersion: fixture.templateVersion
        });

        const mutated = await server.inject({
          method: 'POST',
          url: `/creator/jobs/${fixture.id}/actions`,
          payload: { action: 'update-settings', expectedRevision: 1, input: { patch: { topic: 'updated' } } }
        });
        expect(mutated.statusCode).toBe(400);
        expect(mutated.json().error.code).toBe('creator_template_unsupported');

        const stageMutated = await server.inject({
          method: 'POST',
          url: `/creator/jobs/${fixture.id}/actions`,
          payload: { action: 'run-stage', expectedRevision: 1, input: { stageId: 'script' } }
        });
        expect(stageMutated.statusCode).toBe(400);
        expect(stageMutated.json().error.code).toBe('creator_template_unsupported');

        await expect(stageRunner.run(fixture.id, 'script')).rejects.toThrow(/unsupported|unknown creator template/i);

        stageRunner.cancelJob(fixture.id);
        const deleted = await server.inject({ method: 'DELETE', url: `/creator/jobs/${fixture.id}` });
        expect(deleted.statusCode).toBe(204);
        expect(service.getJob(fixture.id)).toBeUndefined();
      }
    } finally {
      await stageRunner.close();
      await server.close();
      db.close();
    }
  });
});
