import {
  createDefaultCreatorServicesConfig,
  type CreatorJob,
  type CreatorStageRun
} from '@opencreator/protocol';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCoverAnalysisExecutor } from '../../src/creator/cover/executor.js';
import type { CreatorExecutorInput } from '../../src/creator/executor.js';

let tempDir = '';

afterEach(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = '';
});

describe('creator cover executor', () => {
  it('passes the configured proxy to yt-dlp and reports network retries', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'creator-cover-executor-'));
    const scriptPath = join(tempDir, 'fake-yt-dlp.mjs');
    const argsPath = join(tempDir, 'args.json');
    await writeFile(scriptPath, `
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.COVER_ARGS_PATH, JSON.stringify(process.argv.slice(2)));
process.stderr.write('WARNING: [youtube] [Errno 60] Operation timed out. Retrying (1/3)...\\n');
process.stderr.write('WARNING: [youtube] [Errno 60] Operation timed out. Retrying (2/3)...\\n');
process.stderr.write('ERROR: [youtube] Unable to download API page: [Errno 60] Operation timed out\\n');
process.exit(1);
`);
    const config = createDefaultCreatorServicesConfig();
    config.proxy = 'http://127.0.0.1:7897';
    config.llm.apiKey = 'text-key';
    const reportProgress = vi.fn();
    const executor = createCoverAnalysisExecutor({
      configStore: { read: async () => config },
      ytDlpPath: process.execPath,
      ytDlpPrefixArgs: [scriptPath],
      ytDlpEnv: { COVER_ARGS_PATH: argsPath }
    });

    await expect(executor.run(stageInput(tempDir, reportProgress)))
      .rejects.toMatchObject({ code: 'network_unavailable', publicFacts: {
        kind: 'timeout', provider: 'yt-dlp'
      } });

    expect(JSON.parse(await readFile(argsPath, 'utf8'))).toEqual([
      '--proxy',
      'http://127.0.0.1:7897',
      '--dump-single-json',
      '--no-playlist',
      'https://www.youtube.com/watch?v=cover-test'
    ]);
    expect(reportProgress).toHaveBeenCalledWith({
      phase: 'reading_source',
      percent: null,
      retryAttempt: null,
      retryTotal: null
    });
    expect(reportProgress).toHaveBeenCalledWith({
      phase: 'reading_source_retry',
      percent: null,
      retryAttempt: 2,
      retryTotal: 3
    });
  });

  it('falls back to resolveSystemProxy when config.proxy is empty', async () => {
    for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
      vi.stubEnv(key, '');
    }
    try {
      tempDir = await mkdtemp(join(tmpdir(), 'creator-cover-sysproxy-'));
      const scriptPath = join(tempDir, 'fake-yt-dlp.mjs');
      const argsPath = join(tempDir, 'args.json');
      await writeFile(scriptPath, `
import { writeFileSync } from 'node:fs';
writeFileSync(process.env.COVER_ARGS_PATH, JSON.stringify(process.argv.slice(2)));
process.stderr.write('ERROR: [youtube] Unable to download API page: [Errno 60] Operation timed out\\n');
process.exit(1);
`);
      const config = createDefaultCreatorServicesConfig();
      config.proxy = '';
      config.llm.apiKey = 'text-key';
      const resolveOsProxy = vi.fn(async () => 'http://127.0.0.1:7899');
      const executor = createCoverAnalysisExecutor({
        configStore: { read: async () => config },
        ytDlpPath: process.execPath,
        ytDlpPrefixArgs: [scriptPath],
        ytDlpEnv: { COVER_ARGS_PATH: argsPath },
        resolveSystemProxy: resolveOsProxy
      } as never);

      await expect(executor.run(stageInput(tempDir, vi.fn())))
        .rejects.toMatchObject({
          code: 'network_unavailable',
          message: expect.stringContaining('proxy connection')
        });
      expect(resolveOsProxy).toHaveBeenCalledWith({ targetUrl: 'https://www.youtube.com/watch?v=cover-test' });
      expect(JSON.parse(await readFile(argsPath, 'utf8'))).toEqual(expect.arrayContaining([
        '--proxy',
        'http://127.0.0.1:7899'
      ]));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('resolves LLM proxy against config.llm.baseUrl rather than sourceUrl', async () => {
    for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
      vi.stubEnv(key, '');
    }
    try {
      tempDir = await mkdtemp(join(tmpdir(), 'creator-cover-llmproxy-'));
      const scriptPath = join(tempDir, 'fake-yt-dlp-ok.mjs');
      await writeFile(scriptPath, `
process.stdout.write(JSON.stringify({
  id: 'cover-test',
  title: 'Demo video',
  description: 'desc',
  uploader: 'author',
  duration: 30
}));
`);
      const config = createDefaultCreatorServicesConfig();
      config.proxy = '';
      config.llm.apiKey = 'text-key';
      config.llm.baseUrl = 'https://llm.internal.example/v1';
      config.llm.model = 'gpt-test';
      const resolveOsProxy = vi.fn(async (opts?: { targetUrl?: string }) => (
        opts?.targetUrl?.includes('youtube.com') ? 'http://127.0.0.1:7899' : undefined
      ));
      const executor = createCoverAnalysisExecutor({
        configStore: { read: async () => config },
        ytDlpPath: process.execPath,
        ytDlpPrefixArgs: [scriptPath],
        resolveSystemProxy: resolveOsProxy
      });

      await executor.run(stageInput(tempDir, vi.fn())).catch(() => undefined);
      expect(resolveOsProxy).toHaveBeenCalledWith({ targetUrl: 'https://www.youtube.com/watch?v=cover-test' });
      expect(resolveOsProxy).toHaveBeenCalledWith({ targetUrl: 'https://llm.internal.example/v1' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('reports an extractor update suggestion with yt-dlp facts', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'creator-cover-executor-'));
    const scriptPath = join(tempDir, 'fake-yt-dlp.mjs');
    await writeFile(scriptPath, `process.stderr.write('ERROR: [youtube] Signature extraction failed. Please update to the latest version.\\n'); process.exit(1);`);
    const config = createDefaultCreatorServicesConfig();
    config.llm.apiKey = 'text-key';
    const executor = createCoverAnalysisExecutor({ configStore: { read: async () => config },
      ytDlpPath: process.execPath, ytDlpPrefixArgs: [scriptPath] });
    await expect(executor.run(stageInput(tempDir, vi.fn())))
      .rejects.toMatchObject({ code: 'yt_dlp_update_recommended', publicFacts: {
        kind: 'unsupported', provider: 'yt-dlp'
      } });
  });
});

function stageInput(
  workdir: string,
  reportProgress: CreatorExecutorInput['reportProgress']
): CreatorExecutorInput {
  const createdAt = '2026-09-02T00:00:00.000Z';
  const job: CreatorJob = {
    id: 'cover_job',
    projectId: 'project_1',
    templateId: 'cover',
    templateVersion: 2,
    status: 'running',
    revision: 1,
    presetOrigin: null,
    state: {
      sourceType: 'youtube',
      sourceUrl: 'https://www.youtube.com/watch?v=cover-test',
      prompt: ''
    },
    agentThreadId: null,
    stages: [],
    artifacts: [],
    providerRequests: [],
    activities: [],
    createdAt,
    updatedAt: createdAt
  };
  const stageRun: CreatorStageRun = {
    id: 'cover_stage',
    jobId: job.id,
    stageId: 'analyze-source',
    executor: 'cover-analysis',
    status: 'running',
    dispatchStatus: 'claimed',
    claimOwner: 'test',
    claimExpiresAt: null,
    attempt: 1,
    idempotencyKey: 'cover-analysis-test',
    scopeKey: null,
    inputFingerprint: null,
    progress: { workflow: true },
    errorCode: null,
    errorMessage: null,
    startedAt: createdAt,
    finishedAt: null
  };
  return {
    stageRun,
    job,
    inputArtifacts: [],
    workdir,
    signal: new AbortController().signal,
    reportProgress
  };
}
