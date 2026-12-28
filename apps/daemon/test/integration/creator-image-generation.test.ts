import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createCreatorRepository } from '../../src/creator/repository.js';
import { openRuntimeDatabase } from '../../src/storage/database.js';

describe('retired creator workflows', () => {
  it.each([
    { templateId: 'image-generation', templateVersion: 2, kind: 'generated_image', fileName: 'old.png' },
    { templateId: 'video-generation', templateVersion: 1, kind: 'generated_video', fileName: 'old.mp4' },
    { templateId: 'short-video-script', templateVersion: 1, kind: 'short_video_script', fileName: 'old.md' }
  ])('preserves $templateId history and blocks creating, retrying, or resuming work', async ({ templateId, templateVersion, kind, fileName }) => {
    const dataDir = await mkdtemp(join(tmpdir(), 'opencreator-retired-generation-'));
    try {
      const db = openRuntimeDatabase(join(dataDir, 'app.sqlite'));
      const repository = createCreatorRepository(db);
      const job = repository.createJob({
        projectId: 'legacy-project', templateId, templateVersion, status: 'running', state: {}
      });
      repository.createStageRun({ jobId: job.id, stageId: 'generate', executor: 'unavailable', status: 'running' });
      const path = join(dataDir, fileName);
      await writeFile(path, 'saved result');
      const artifact = repository.insertArtifact({
        jobId: job.id, kind, status: 'completed', sourceArtifactIds: [], path, metadata: { fileName }
      });
      db.close();

      const server = await buildServer({ token: 'integration-token', dataDir });
      try {
        const url = '/creator/jobs/'+job.id;
        const headers = { authorization: 'Bearer integration-token' };
        const templates = await server.inject({ url: '/creator/templates', headers });
        const ids = templates.json().templates.map((item: { id: string }) => item.id);
        expect(ids).not.toContain(templateId);
        expect(ids).toEqual(expect.arrayContaining([
          'video-translation', 'video-download', 'transcription', 'smart-dubbing',
          'cover', 'wechat-article', 'xiaohongshu-post'
        ]));
        const saved = await server.inject({ url, headers });
        expect(saved.statusCode).toBe(200);
        expect(saved.json().job.artifacts).toContainEqual(expect.objectContaining({ id: artifact.id }));
        const download = await server.inject({ url: url+'/artifacts/'+artifact.id+'/content', headers });
        expect(download.statusCode).toBe(200);
        expect(download.body).toBe('saved result');
        const requests = [
          { url: '/creator/jobs', payload: { projectId: 'legacy-project', templateId } },
          ...['run-stage', 'retry-stage'].map(action => ({
            url: url+'/actions',
            payload: { action, expectedRevision: saved.json().job.revision, input: { stageId: 'generate' } }
          })),
          { url: url+'/resume', payload: {} }
        ];
        for (const request of requests) {
          const result = await server.inject({ method: 'POST', headers, ...request });
          expect(result.statusCode).toBe(400);
          expect(result.json().error.code).toBe('creator_template_unsupported');
        }
      } finally {
        await server.close();
      }
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
