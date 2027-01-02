import react from '@vitejs/plugin-react';
import {
  createReadStream,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import { execFileSync, spawn, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import {
  DEV_RUNTIME_PROXY_BASE,
  buildDevProxyTarget,
  parseDevDaemonConfig,
  parseDevDaemonStartupError,
  type DevDaemonConfig
} from './src/runtime/dev-proxy-target.js';
import { resolveDevCreatorRuntimeRoot } from './src/runtime/dev-creator-runtime.js';

type RuntimeConfig = DevDaemonConfig;

type RuntimeProcess = {
  child: ChildProcessByStdio<null, Readable, Readable>;
  config: Promise<RuntimeConfig>;
};

let runtimeProcess: RuntimeProcess | undefined;
const MAX_RUNTIME_OUTPUT_BUFFER = 1024 * 1024;
const webDir = dirname(fileURLToPath(import.meta.url));
const creatorPresetCatalogRoot = resolve(
  process.env.OPENCREATOR_PRESET_CATALOG_ROOT
    ?? join(webDir, '../../.runtime/generated/creator-presets')
);
const creatorSubtitleFontRoot = join(
  webDir,
  '../../assets/creator-subtitle-fonts/web'
);

const webTarget = process.env.VITE_APP_TARGET === 'web';
const webEntry = resolve(webDir, 'index.web.html');
const emptyLocales = resolve(webDir, 'src/web/shims/empty-locales.ts');

export default defineConfig({
  worker: { format: 'es' },
  ...(webTarget ? {
    base: '/app/',
    publicDir: false as const,
    resolve: {
      alias: [
        {
          find: /(?:^|\/)translated-copy(?:\.js|\.ts)?$/,
          replacement: emptyLocales,
          // A suffix match alone would retain the importer's relative prefix.
          customResolver: () => emptyLocales
        },
        {
          find: /^(?:.*\/)?writing-prompts(?:\.[jt]s)?$/,
          replacement: resolve(webDir, 'src/web/shims/empty-writing-prompts.ts')
        },
        {
          find: /^(?:.*\/)?VideoTranslationWorkspace(?:\.[jt]sx?)?$/,
          replacement: resolve(webDir, 'src/web/workspaces/WebVideoTranslationWorkspace.tsx')
        },
        {
          find: /^(?:.*\/)?(?:WechatArticle|AutoClip|VideoDownload(?:Batch)?|CoverGenerator|XiaohongshuPost|ShortVideoScript|DigitalAvatar|SmartDubbing|Transcription)Workspace(?:\.[jt]sx?)?$/,
          replacement: resolve(webDir, 'src/web/shims/null-workspace.tsx')
        }
      ]
    }
  } : {}),
  plugins: [
    react(),
    ...(webTarget ? [webResourcesPlugin()] : [opencreatorStaticResourcesPlugin(), opencreatorRuntimeDevPlugin()])
  ],
  build: webTarget ? {
    outDir: 'dist-web',
    rollupOptions: { input: webEntry }
  } : {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/packages/skill-market/')) return 'skill-market-catalog';
        }
      }
    }
  },
  server: {
    host: '127.0.0.1',
    port: 19861,
    strictPort: true
  },
  preview: {
    host: '127.0.0.1',
    port: 4173
  }
});

function webResourcesPlugin(): Plugin {
  const files = [
    'opencreator-icon.png',
    'model-brands',
    'skill-market/examples/gpt-image-2-info-poster.png',
    'skill-market/examples/nano-banana-pro-product-visual.png',
    ...[
      'video-translation-example.png', 'image-generation-cover.png', 'animated-story.jpg',
      'digital-presenter.jpg', 'video-translation-demo.mp4',
      'orbital-dawn-poster.webp', 'web-card-image-v1.webp', 'web-card-video-v1.webp',
      'sample-orbital-dawn-10s.mp4', 'sample-orbital-dawn-dub-zh.wav', 'sample-orbital-dawn-dub-es.wav', 'sample-orbital-dawn-dub-ja.wav',
      'image-generation-project-cover.png', 'video-translation-project-cover.png', 'video-download-project-cover.png',
      'seedream-showcase.webp', 'retrofuturism.webp', 'nb21-mountain-hut.webp', 'nb21-wheat-field.webp',
      'image-generation/gpt-image.webp', 'image-generation/seedream-local.webp', 'image-generation/nano-local.webp',
      'image-generation/local-unnamed.webp', 'image-generation/gpt-image-25.webp', 'image-generation/local-unnamed-1.webp',
      'image-generation/gpt-image-2501.webp', 'image-generation/local-unnamed-2.webp'
    ].map(file => `dashboard/templates/${file}`)
  ];
  let outputDir: string;
  let entry: string | undefined;
  return {
    name: 'opencreator-web-resources',
    apply: 'build',
    configResolved(config) {
      outputDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const id of chunk.moduleIds) {
          if (/\/(?:@codemirror|jassub|writing-templates|skill-market|i18n\/locales)\//.test(id)
            || /\/settings\/(?:OpenCreatorSettingsView|CreatorServicesSettingsView|PlatformConnectionsSettingsView|CodexImageStatusNotice)\.tsx$/.test(id)) {
            this.error(`Unexpected desktop module in web build: ${id}`);
          }
        }
      }
    },
    writeBundle(_, bundle) {
      const chunk = Object.values(bundle).find(item => item.type === 'chunk' && item.isEntry && item.facadeModuleId === webEntry);
      if (!chunk) this.error('Missing Web entry chunk');
      entry = chunk.fileName;
    },
    closeBundle() {
      if (!entry) return;
      for (const file of files) {
        cpSync(join(webDir, 'public', file), join(outputDir, file), { recursive: true });
      }
      renameSync(join(outputDir, 'index.web.html'), join(outputDir, 'index.html'));
      const manifest = {
        gitCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: webDir, encoding: 'utf8' }).trim(),
        builtAt: new Date().toISOString(),
        target: 'web',
        entry,
        entryHash: createHash('sha256').update(readFileSync(join(outputDir, entry))).digest('hex')
      };
      writeFileSync(join(outputDir, 'web-build-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    }
  };
}

function opencreatorStaticResourcesPlugin(): Plugin {
  const presetAssetsRoot = join(creatorPresetCatalogRoot, 'assets');
  const presetBuildRoot = join(webDir, 'dist', 'creator-presets');
  const fontBuildRoot = join(webDir, 'dist', 'fonts', 'opencreator');

  return {
    name: 'opencreator-static-resources',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(
          request.url ?? '/',
          'http://opencreator.local'
        ).pathname;
        const presetMatch = pathname.match(
          /^\/creator-presets\/([a-f0-9]{64}\.(?:png|jpe?g|webp|mp4))$/
        );
        if (presetMatch !== null) {
          sendStaticFile(
            request,
            response,
            join(presetAssetsRoot, presetMatch[1]!),
            contentTypeForStaticResource(presetMatch[1]!)
          );
          return;
        }
        const fontMatch = pathname.match(
          /^\/fonts\/opencreator\/([A-Za-z0-9-]+\.woff2)$/
        );
        if (fontMatch !== null) {
          sendStaticFile(
            request,
            response,
            join(creatorSubtitleFontRoot, fontMatch[1]!),
            'font/woff2'
          );
          return;
        }
        next();
      });
    },
    buildStart() {
      assertStaticBuildInput(join(creatorPresetCatalogRoot, 'catalog.json'));
      assertStaticBuildInput(join(creatorPresetCatalogRoot, 'manifest.json'));
      assertStaticBuildInput(join(
        webDir,
        '../../assets/creator-subtitle-fonts/manifest.json'
      ));
      const fontRoot = resolve(creatorSubtitleFontRoot, '..');
      const manifest = JSON.parse(readFileSync(join(fontRoot, 'manifest.json'), 'utf8')) as {
        version: number;
        fonts: Array<{ webFile: string; webSha256: string }>;
        fallbackFonts?: Array<{ webFile: string; webSha256: string }>;
      };
      if (![1, 2].includes(manifest.version) || manifest.fonts?.length !== 9 || (manifest.version === 2 && !manifest.fallbackFonts?.length)) throw new Error('Invalid Creator subtitle font manifest');
      for (const font of [...manifest.fonts, ...(manifest.fallbackFonts ?? [])]) {
        if (!/^web\/[A-Za-z0-9-]+\.woff2$/.test(font.webFile) || createHash('sha256').update(readFileSync(join(fontRoot, font.webFile))).digest('hex') !== font.webSha256) throw new Error(`Creator Web font hash mismatch: ${font.webFile}`);
      }
    },
    closeBundle() {
      replaceDirectory(presetAssetsRoot, presetBuildRoot);
      replaceDirectory(creatorSubtitleFontRoot, fontBuildRoot);
    }
  };
}

function sendStaticFile(
  request: import('node:http').IncomingMessage,
  response: import('node:http').ServerResponse,
  file: string,
  contentType: string
): void {
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    response.statusCode = 405;
    response.setHeader('Allow', 'GET, HEAD');
    response.end();
    return;
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    response.statusCode = 404;
    response.end();
    return;
  }
  const size = statSync(file).size;
  const range = parseByteRange(request.headers.range, size);
  if (request.headers.range !== undefined && range === undefined) {
    response.statusCode = 416;
    response.setHeader('Content-Range', `bytes */${size}`);
    response.end();
    return;
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? size - 1;
  const length = Math.max(0, end - start + 1);
  response.statusCode = range === undefined ? 200 : 206;
  response.setHeader('Accept-Ranges', 'bytes');
  response.setHeader('Content-Type', contentType);
  response.setHeader('Content-Length', String(length));
  if (range !== undefined) {
    response.statusCode = 206;
    response.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  if (method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(file, { start, end }).pipe(response);
}

function parseByteRange(
  value: string | undefined,
  size: number
): { start: number; end: number } | undefined {
  if (value === undefined) return undefined;
  const match = /^bytes=(\d+)-(\d*)$/.exec(value);
  if (match === null) return undefined;
  const start = Number(match[1]);
  const requestedEnd = match[2] === '' ? size - 1 : Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd)) return undefined;
  if (start < 0 || start >= size || requestedEnd < start) return undefined;
  return { start, end: Math.min(requestedEnd, size - 1) };
}

function assertStaticBuildInput(path: string): void {
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new Error(
      `OpenCreator static build input is missing: ${path}. `
      + 'Run pnpm templates:compile before building Web.'
    );
  }
}

function replaceDirectory(source: string, destination: string): void {
  if (!existsSync(source) || !statSync(source).isDirectory()) {
    throw new Error(`OpenCreator static resource directory is missing: ${source}`);
  }
  const entries = readdirSync(source, { withFileTypes: true });
  if (entries.some(entry => !entry.isFile())) {
    throw new Error(`OpenCreator static resource directory must contain files only: ${source}`);
  }
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  cpSync(source, destination, { recursive: true });
}

function contentTypeForStaticResource(file: string): string {
  if (file.endsWith('.mp4')) return 'video/mp4';
  if (file.endsWith('.webp')) return 'image/webp';
  if (file.endsWith('.png')) return 'image/png';
  return 'image/jpeg';
}

function opencreatorRuntimeDevPlugin(): Plugin {
  return {
    name: 'opencreator-runtime-dev',
    configureServer(server) {
      const daemonSourceDir = resolve(webDir, '../daemon/src');
      server.watcher.add(daemonSourceDir);
      server.watcher.on('change', changedPath => {
        const relativePath = relative(daemonSourceDir, resolve(changedPath));
        if (relativePath.startsWith('..') || isAbsolute(relativePath)) return;
        if (runtimeProcess === undefined) return;
        console.warn(`[opencreator-runtime-dev] Daemon source changed (${relativePath}); restarting on the next request.`);
        stopRuntimeProcess();
      });

      server.middlewares.use('/.opencreator/runtime-config', async (_request, response) => {
        try {
          const config = await getRuntimeConfig();
          response.statusCode = 200;
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify({ baseUrl: DEV_RUNTIME_PROXY_BASE }));
        } catch (error) {
          response.statusCode = 503;
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify({
            error: {
              code: 'RUNTIME_START_FAILED',
              message: error instanceof Error ? error.message : String(error)
            }
          }));
        }
      });

      server.middlewares.use(DEV_RUNTIME_PROXY_BASE, async (request, response) => {
        try {
          const config = await getRuntimeConfig();
          proxyRuntimeRequest(config, request, response);
        } catch (error) {
          response.statusCode = 503;
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify({
            error: {
              code: 'RUNTIME_PROXY_FAILED',
              message: error instanceof Error ? error.message : String(error)
            }
          }));
        }
      });

      server.httpServer?.once('close', () => {
        stopRuntimeProcess();
      });
    },
    closeBundle() {
      stopRuntimeProcess();
    }
  };
}

function stopRuntimeProcess(): void {
  const activeRuntime = runtimeProcess;
  runtimeProcess = undefined;
  if (activeRuntime !== undefined) terminateRuntimeProcess(activeRuntime.child);
}

function getRuntimeConfig(): Promise<RuntimeConfig> {
  runtimeProcess ??= startRuntimeProcess();
  return runtimeProcess.config;
}

function startRuntimeProcess(): RuntimeProcess {
  const creatorRuntimeRoot = resolveDevCreatorRuntimeRoot(resolve(webDir, '../..'));
  const codexBin = resolveDevCodexBin();
  const ytDlpPath = resolveDevYtDlpPath();
  const daemonDir = resolve(webDir, '../daemon');
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: daemonDir,
    env: {
      ...process.env,
      OPENCREATOR_RUNTIME_CHANNEL: 'development',
      OPENCREATOR_MANAGED_PARENT_PID: String(process.pid),
      ...(codexBin === undefined
        ? {}
        : { OPENCREATOR_CODEX_BIN: codexBin }),
      ...(creatorRuntimeRoot === undefined
        ? {}
        : { OPENCREATOR_CREATOR_RUNTIME_ROOT: creatorRuntimeRoot }),
      ...(ytDlpPath === undefined
        ? {}
        : { OPENCREATOR_YT_DLP_PATH: ytDlpPath })
    },
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';

  const config = new Promise<RuntimeConfig>((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (runtimeProcess?.child === child) runtimeProcess = undefined;
      terminateRuntimeProcess(child);
      reject(new Error(runtimeStartupFailure(
        'Runtime did not print connection config in time',
        stdout,
        stderr
      )));
    }, 30_000);

    const rejectOnce = (error: Error) => {
      clearTimeout(timeout);
      reject(error);
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout = boundedAppend(stdout, chunk);
      const parsed = parseRuntimeConfigFromOutput(stdout);
      if (parsed !== null) {
        clearTimeout(timeout);
        stdout = '';
        stderr = '';
        resolve(parsed);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr = boundedAppend(stderr, chunk);
    });

    child.on('error', error => {
      if (runtimeProcess?.child === child) runtimeProcess = undefined;
      rejectOnce(error);
    });

    child.on('exit', (code, signal) => {
      const wasActiveRuntime = runtimeProcess?.child === child;
      if (wasActiveRuntime) runtimeProcess = undefined;
      if (code !== null && code !== 0) {
        rejectOnce(new Error(runtimeStartupFailure(
          `Runtime exited with code ${code}`,
          stdout,
          stderr
        )));
      }
      if (wasActiveRuntime) {
        console.warn(
          `[opencreator-runtime-dev] Runtime exited (${code === null ? signal ?? 'unknown' : `code ${code}`}); it will restart on the next request.`
        );
      }
    });
  });

  return { child, config };
}

function resolveDevCodexBin(): string | undefined {
  const configured = process.env.OPENCREATOR_CODEX_BIN?.trim();
  if (configured) return resolve(configured);
  const executableSuffix = process.platform === 'win32' ? '.exe' : '';
  const candidate = resolve(
    webDir,
    `../desktop/.pack/codex-runtime/bin/codex${executableSuffix}`
  );
  return existsSync(candidate) ? candidate : undefined;
}

function resolveDevYtDlpPath(): string | undefined {
  const configured = process.env.OPENCREATOR_YT_DLP_PATH?.trim();
  return configured ? resolve(configured) : undefined;
}

function terminateRuntimeProcess(child: RuntimeProcess['child']): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 5_000
    });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

function parseRuntimeConfigFromOutput(output: string): RuntimeConfig | null {
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) continue;
      const record = parsed as Record<string, unknown>;
      if (typeof record.address !== 'string' || typeof record.token !== 'string') continue;
      return parseDevDaemonConfig({
        address: record.address,
        token: record.token
      });
    } catch {
      continue;
    }
  }

  return null;
}

function runtimeStartupFailure(
  fallback: string,
  stdout: string,
  stderr: string
): string {
  const structured = parseDevDaemonStartupError(stdout);
  if (structured !== undefined) {
    return `${structured.code}: ${structured.message}`;
  }
  const detail = stderr.trim();
  return detail.length === 0 ? fallback : `${fallback}. ${detail}`;
}

function proxyRuntimeRequest(
  config: RuntimeConfig,
  incoming: import('node:http').IncomingMessage,
  outgoing: import('node:http').ServerResponse
) {
  const incomingUrl = incoming.url ?? '/';
  const fullRuntimeUrl = incomingUrl.startsWith(DEV_RUNTIME_PROXY_BASE)
    ? incomingUrl
    : `${DEV_RUNTIME_PROXY_BASE}${incomingUrl.startsWith('/') ? '' : '/'}${incomingUrl}`;
  const target = buildDevProxyTarget(config.baseUrl, fullRuntimeUrl);
  const headers = { ...incoming.headers };
  for (const name of ['authorization', 'host', 'origin', 'referer', 'connection']) {
    delete headers[name];
  }
  headers.authorization = `Bearer ${config.token}`;

  let proxyResponse: import('node:http').IncomingMessage | undefined;

  const proxyRequest = httpRequest(
    target,
    {
      method: incoming.method,
      headers
    },
    response => {
      proxyResponse = response;
      outgoing.statusCode = response.statusCode ?? 502;
      for (const [name, value] of Object.entries(response.headers)) {
        if (value !== undefined) outgoing.setHeader(name, value);
      }
      response.pipe(outgoing);
    }
  );

  const destroyUpstream = () => {
    proxyResponse?.destroy();
    proxyRequest.destroy();
  };

  incoming.on('aborted', destroyUpstream);
  outgoing.on('close', () => {
    if (!outgoing.writableEnded) destroyUpstream();
  });

  proxyRequest.on('error', error => {
    if (outgoing.headersSent) {
      outgoing.destroy(error);
      return;
    }

    outgoing.statusCode = 502;
    outgoing.setHeader('Content-Type', 'application/json');
    outgoing.end(JSON.stringify({
      error: {
        code: 'RUNTIME_PROXY_FAILED',
        message: error.message
      }
    }));
  });

  incoming.pipe(proxyRequest);
}

function boundedAppend(current: string, chunk: string): string {
  const next = current + chunk;
  return next.length <= MAX_RUNTIME_OUTPUT_BUFFER
    ? next
    : next.slice(-MAX_RUNTIME_OUTPUT_BUFFER);
}
