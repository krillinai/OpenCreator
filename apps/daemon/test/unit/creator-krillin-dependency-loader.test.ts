import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CommandExecutionError,
  configuredOrDownloadedFile,
  createKrillinDependencyLoader,
  isCurlProxyConnectionFailure,
  parseWhisperCppMirrorUrls,
  promoteDependencyPath,
  resolveWhisperCppExecutableUrls,
  resolveWhisperCppModelUrls,
  whisperCppRelease
} from '../../src/creator/krillin/dependency-loader.js';

describe('KrillinAI on-demand dependency loader', () => {
  it('reports actual downloaded bytes and HTTP content length before verifying the file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opencreator-download-progress-'));
    const content = Buffer.alloc(128 * 1024, 'model');
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Length': content.length });
      response.write(content.subarray(0, content.length / 2));
      setTimeout(() => response.end(content.subarray(content.length / 2)), 1200);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    const updates: Array<{ state: string; downloadedBytes?: number; totalBytes?: number | null }> = [];
    try {
      const file = await configuredOrDownloadedFile({ configured: undefined, name: 'test model', url: `http://127.0.0.1:${address.port}/model`, sha256: createHash('sha256').update(content).digest('hex'), path: join(root, 'model.bin'), proxy: '', signal: new AbortController().signal, onProgress: progress => updates.push(progress) });
      expect(await readFile(file)).toEqual(content);
      expect(updates.some(update => update.state === 'downloading'
        && (update.downloadedBytes ?? 0) > 0
        && (update.downloadedBytes ?? 0) < content.length
        && update.totalBytes === content.length)).toBe(true);
      expect(updates.at(-1)?.state).toBe('verifying');
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });
  it('waits and retries when Windows temporarily locks a downloaded dependency', async () => {
    let attempts = 0;
    const delays: number[] = [];

    await promoteDependencyPath('staged', 'installed', {
      async renamePath() {
        attempts += 1;
        if (attempts < 3) {
          throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
        }
      },
      async wait(milliseconds) {
        delays.push(milliseconds);
      }
    });

    expect(attempts).toBe(3);
    expect(delays).toEqual([100, 200]);
  });

  it('does not enable Windows x64 Whisper.cpp on ARM64', async () => {
    const loader = createKrillinDependencyLoader({ root: '/tmp/whispercpp', platform: 'win32', arch: 'arm64' });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    expect(loader.capabilities().transcription.providers.find(value => value.provider === 'whisper.cpp')?.available).toBe(false);
    await expect(loader.ensure({ config, signal: new AbortController().signal, reportProgress() {} })).rejects.toThrow('unavailable');
  });

  it('does not prepare WhisperKit when OpenAI is selected without an API key', async () => {
    let installs = 0;
    const loader = createKrillinDependencyLoader({
      root: '/tmp/opencreator-test-dependencies',
      platform: 'darwin',
      arch: 'arm64',
      whisperKitInstaller: {
        async isInstalled() {
          return false;
        },
        async install() {
          installs += 1;
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();

    await loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress() {}
    });

    expect(installs).toBe(0);
  });

  it('reports capabilities for the loader Runtime', () => {
    const loader = createKrillinDependencyLoader({
      root: '/tmp/opencreator-test-dependencies',
      platform: 'darwin',
      arch: 'arm64'
    });

    expect(loader.capabilities()).toMatchObject({
      platform: 'darwin',
      arch: 'arm64',
      transcription: {
        providers: expect.arrayContaining([
          expect.objectContaining({ provider: 'whisperkit', available: true }),
          expect.objectContaining({ provider: 'faster-whisper', available: false })
        ])
      }
    });
  });

  it('prepares WhisperKit once and reuses it for later stages', async () => {
    let installed = false;
    let installs = 0;
    const phases: string[] = [];
    const loader = createKrillinDependencyLoader({
      root: '/tmp/opencreator-test-dependencies',
      platform: 'darwin',
      arch: 'arm64',
      whisperKitInstaller: {
        async isInstalled() {
          return installed;
        },
        async install(input) {
          installs += 1;
          input.onPhase('cli');
          input.onPhase('model');
          installed = true;
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisperkit';
    const ensure = () => loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress(progress) {
        if (typeof progress.dependencyPhase === 'string') {
          phases.push(progress.dependencyPhase);
        }
      }
    });

    await Promise.all([ensure(), ensure()]);
    await ensure();

    expect(installs).toBe(1);
    expect(phases).toContain('download');
    expect(phases).toContain('cli');
    expect(phases).toContain('model');
  });

  it('rejects WhisperKit on unsupported platforms without installing anything', async () => {
    let installs = 0;
    const loader = createKrillinDependencyLoader({
      root: '/tmp/opencreator-test-dependencies',
      platform: 'linux',
      arch: 'x64',
      whisperKitInstaller: {
        async isInstalled() {
          return false;
        },
        async install() {
          installs += 1;
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisperkit';

    await expect(loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress() {}
    })).rejects.toMatchObject({ code: 'dependency_not_packaged' });
    expect(installs).toBe(0);
  });

  it('prepares each selected Whisper.cpp model once on Windows x64', async () => {
    const installed = new Set<string>();
    const installs: string[] = [];
    const phases: string[] = [];
    const loader = createKrillinDependencyLoader({
      root: 'C:\\opencreator-test-dependencies',
      platform: 'win32',
      arch: 'x64',
      whisperCppInstaller: {
        async isInstalled(_root, model) {
          return installed.has(model);
        },
        async install(input) {
          installs.push(input.model);
          input.onPhase('cli');
          input.onPhase('model');
          installed.add(input.model);
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    const ensure = () => loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress(progress) {
        if (typeof progress.dependencyPhase === 'string') {
          phases.push(progress.dependencyPhase);
        }
      }
    });

    await Promise.all([ensure(), ensure()]);
    await ensure();
    config.transcription.whisperCpp.model = 'medium';
    await ensure();

    expect(installs).toEqual(['tiny', 'medium']);
    expect(phases).toContain('download');
    expect(phases).toContain('cli');
    expect(phases).toContain('model');
  });

  it('passes large-v3-turbo through the dependency loader', async () => {
    let installed = false;
    let selectedModel = '';
    const loader = createKrillinDependencyLoader({
      root: 'C:\\opencreator-test-dependencies', platform: 'win32', arch: 'x64',
      whisperCppInstaller: {
        async isInstalled() { return installed; },
        async install(input) {
          selectedModel = input.model;
          installed = true;
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    config.transcription.whisperCpp.model = 'large-v3-turbo';

    await loader.ensure({ config, signal: new AbortController().signal, reportProgress() {} });

    expect(selectedModel).toBe('large-v3-turbo');
  });

  it('does not accept a large-v3-turbo install that fails post-install verification', async () => {
    const loader = createKrillinDependencyLoader({
      root: 'C:\\opencreator-test-dependencies', platform: 'win32', arch: 'x64',
      whisperCppInstaller: {
        async isInstalled() { return false; },
        async install() {}
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    config.transcription.whisperCpp.model = 'large-v3-turbo';

    await expect(loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress() {}
    })).rejects.toThrow('dependency verification failed after installation');
  });

  it('rejects Whisper.cpp outside Windows x64 without installing anything', async () => {
    let installs = 0;
    const loader = createKrillinDependencyLoader({
      root: '/tmp/opencreator-test-dependencies',
      platform: 'win32',
      arch: 'arm64',
      whisperCppInstaller: {
        async isInstalled() {
          return false;
        },
        async install() {
          installs += 1;
        }
      }
    });
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';

    await expect(loader.ensure({
      config,
      signal: new AbortController().signal,
      reportProgress() {}
    })).rejects.toMatchObject({ code: 'dependency_not_packaged' });
    expect(installs).toBe(0);
  });

  it('falls back to direct --noproxy on dead unauthenticated loopback proxy and verifies SHA-256', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opencreator-download-proxy-fallback-'));
    const content = Buffer.from('whispercpp-binary-payload-verified');
    const expectedSha256 = createHash('sha256').update(content).digest('hex');
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Length': content.length });
      response.end(content);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    const deadPort = await allocateUnusedLoopbackPort();
    try {
      const file = await configuredOrDownloadedFile({
        configured: undefined,
        name: 'test fallback model',
        url: `http://127.0.0.1:${address.port}/model.bin`,
        sha256: expectedSha256,
        path: join(root, 'model.bin'),
        proxy: `http://127.0.0.1:${deadPort}`,
        signal: new AbortController().signal
      });
      expect(await readFile(file)).toEqual(content);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });

  it('never bypasses authenticated or non-loopback proxies when proxy connection fails', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opencreator-download-proxy-redline-'));
    const content = Buffer.from('should-not-bypass-proxy');
    const expectedSha256 = createHash('sha256').update(content).digest('hex');
    let serverHits = 0;
    const server = createServer((_request, response) => {
      serverHits += 1;
      response.writeHead(200, { 'Content-Length': content.length });
      response.end(content);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    const deadPort = await allocateUnusedLoopbackPort();
    try {
      await expect(configuredOrDownloadedFile({
        configured: undefined,
        name: 'auth proxy test',
        url: `http://127.0.0.1:${address.port}/model.bin`,
        sha256: expectedSha256,
        path: join(root, 'auth-model.bin'),
        proxy: `http://alice:secret@127.0.0.1:${deadPort}`,
        signal: new AbortController().signal
      })).rejects.toThrow();
      expect(serverHits).toBe(0);

      await expect(configuredOrDownloadedFile({
        configured: undefined,
        name: 'enterprise proxy test',
        url: `http://127.0.0.1:${address.port}/model.bin`,
        sha256: expectedSha256,
        path: join(root, 'corp-model.bin'),
        proxy: 'http://nonexistent.invalid:8080',
        signal: new AbortController().signal
      })).rejects.toThrow();
      expect(serverHits).toBe(0);

      // Local proxy returning 403 Forbidden policy error must never trigger direct --noproxy fallback
      const policyProxy = createServer((_request, response) => {
        response.writeHead(403, 'Forbidden');
        response.end('Proxy policy forbidden');
      });
      await new Promise<void>(resolve => policyProxy.listen(0, '127.0.0.1', resolve));
      const policyProxyAddress = policyProxy.address();
      if (policyProxyAddress === null || typeof policyProxyAddress === 'string') {
        throw new Error('Expected TCP address');
      }
      try {
        await expect(configuredOrDownloadedFile({
          configured: undefined,
          name: 'policy 403 proxy test',
          url: `http://127.0.0.1:${address.port}/model.bin`,
          sha256: expectedSha256,
          path: join(root, 'policy-403-model.bin'),
          proxy: `http://127.0.0.1:${policyProxyAddress.port}`,
          signal: new AbortController().signal
        })).rejects.toThrow();
        expect(serverHits).toBe(0);
      } finally {
        await new Promise<void>(resolve => policyProxy.close(() => resolve()));
      }

      expect(isCurlProxyConnectionFailure(
        new CommandExecutionError('curl', 56, 'curl: (56) Received HTTP code 403 from proxy after CONNECT', '403')
      )).toBe(false);
      expect(isCurlProxyConnectionFailure(
        new CommandExecutionError('curl', 97, 'curl: (97) Proxy CONNECT forbidden', 'forbidden')
      )).toBe(false);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports GitHub / Hugging Face (HF Mirror) · SHA-256 verified as whisper.cpp component source', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opencreator-component-source-'));
    try {
      const loader = createKrillinDependencyLoader({ root, platform: 'win32', arch: 'x64' });
      const config = createDefaultCreatorServicesConfig();
      config.transcription.provider = 'whisper.cpp';
      const status = await loader.status(config);
      const whisperCpp = status.components.find(component => component.id === 'whisper.cpp');
      expect(whisperCpp?.source).toBe('GitHub / Hugging Face (HF Mirror) · SHA-256 verified');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('pins commit-specific hf-mirror fallbacks for all 4 whisper.cpp models and supports OPENCREATOR_WHISPERCPP_MIRROR_URLS without hardcoded modelscope URLs', () => {
    const commit = '5359861c739e955e79d9a303bcbc70fb988958b1';
    for (const model of ['tiny', 'medium', 'large-v2', 'large-v3-turbo'] as const) {
      expect(resolveWhisperCppModelUrls(model)).toEqual([
        `https://huggingface.co/ggerganov/whisper.cpp/resolve/${commit}/ggml-${model}.bin`,
        `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/${commit}/ggml-${model}.bin`
      ]);
      expect(whisperCppRelease.models[model].sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(whisperCppRelease.models[model].size).toBeGreaterThan(0);
    }

    expect(whisperCppRelease.executable.fallbackUrls).toEqual([]);
    expect(JSON.stringify(whisperCppRelease.executable)).not.toContain('modelscope.cn');
    expect(resolveWhisperCppExecutableUrls({})).toEqual([whisperCppRelease.executable.archiveUrl]);
    expect(parseWhisperCppMirrorUrls(' https://mirror-a.example/bin.zip , , ftp://bad.example/a.zip, not-a-url, https://mirror-b.example/bin.zip, https://mirror-a.example/bin.zip '))
      .toEqual(['https://mirror-a.example/bin.zip', 'https://mirror-b.example/bin.zip']);
    expect(resolveWhisperCppExecutableUrls({
      OPENCREATOR_WHISPERCPP_MIRROR_URLS: 'https://mirror-a.example/whisper-bin-x64.zip, https://mirror-b.example/whisper-bin-x64.zip'
    })).toEqual([
      whisperCppRelease.executable.archiveUrl,
      'https://mirror-a.example/whisper-bin-x64.zip',
      'https://mirror-b.example/whisper-bin-x64.zip'
    ]);
  });

  it('falls back sequentially across mirror URLs, cleans temp files, rejects SHA-256 mismatch, and inherits env/OS loopback proxy fallback', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opencreator-download-mirrors-'));
    const validContent = Buffer.from('verified-mirror-archive-bytes');
    const validSha256 = createHash('sha256').update(validContent).digest('hex');
    const badContent = Buffer.from('corrupted-mirror-bytes');
    const requestedPaths: string[] = [];
    const server = createServer((request, response) => {
      requestedPaths.push(request.url ?? '');
      if (request.url === '/primary-404') {
        response.writeHead(404);
        response.end('not found');
        return;
      }
      if (request.url === '/bad-sha') {
        response.writeHead(200, { 'Content-Length': badContent.length });
        response.end(badContent);
        return;
      }
      response.writeHead(200, { 'Content-Length': validContent.length });
      response.end(validContent);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    const base = `http://127.0.0.1:${address.port}`;
    const deadPort = await allocateUnusedLoopbackPort();
    try {
      const targetPath = join(root, 'artifact.bin');
      const downloaded = await configuredOrDownloadedFile({
        configured: undefined,
        name: 'mirror fallback test',
        urls: [`${base}/primary-404`, `${base}/bad-sha`, `${base}/good`],
        sha256: validSha256,
        path: targetPath,
        proxy: '',
        env: { HTTPS_PROXY: `http://127.0.0.1:${deadPort}` },
        resolveSystemProxy: async () => undefined,
        signal: new AbortController().signal
      });
      expect(await readFile(downloaded)).toEqual(validContent);
      expect(requestedPaths).toEqual(['/primary-404', '/bad-sha', '/good']);

      // OS system proxy inheritance when input.proxy and env proxy are empty
      const osTargetPath = join(root, 'os-proxy-artifact.bin');
      const osDownloaded = await configuredOrDownloadedFile({
        configured: undefined,
        name: 'os proxy fallback test',
        urls: [`${base}/good`],
        sha256: validSha256,
        path: osTargetPath,
        proxy: '',
        env: {},
        resolveSystemProxy: async () => `http://localhost:${deadPort}`,
        signal: new AbortController().signal
      });
      expect(await readFile(osDownloaded)).toEqual(validContent);

      // Rejects when all URLs fail SHA-256 verification
      await expect(configuredOrDownloadedFile({
        configured: undefined,
        name: 'bad sha test',
        urls: [`${base}/bad-sha`],
        sha256: validSha256,
        path: join(root, 'bad.bin'),
        proxy: '',
        env: {},
        resolveSystemProxy: async () => undefined,
        signal: new AbortController().signal
      })).rejects.toThrow('SHA-256 mismatch');
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  });
});

async function allocateUnusedLoopbackPort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>(resolve => probe.close(() => resolve()));
  if (!port) throw new Error('Failed to allocate unused loopback port');
  return port;
}
