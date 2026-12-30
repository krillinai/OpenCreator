import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type {
  CreatorJson,
  CreatorLocalComponent,
  CreatorServicesCapabilitiesResponse,
  CreatorServicesConfig
} from '@opencreator/protocol';
import { CreatorExecutorError } from '../executor.js';
import { spawnCreatorProcess } from '../process-tree.js';
import { isLoopbackUnauthenticatedProxyUrl, resolveSystemProxy } from '../../gateway/system-proxy.js';
import { createKrillinCreatorServicesCapabilities } from './capabilities.js';
import type { ZipFile } from 'yauzl';
import { manageLocalComponents } from './local-components.js';

type DownloadProgress = { state: 'downloading' | 'verifying' | 'extracting'; item: string; downloadedBytes?: number; totalBytes?: number | null; bytesPerSecond?: number; remainingSeconds?: number | null; statusMessage?: string };
type DownloadReporter = { onProgress?(progress: DownloadProgress): void };

const whisperKitRelease = {
  executable: {
    version: '1.1.0',
    archiveUrl: 'https://ghcr.io/v2/homebrew/core/whisperkit-cli/blobs/sha256:54cf5a0ae768aafe4dcbe9dad276801b67cfd5549dcde6cdf2f9435106104168',
    archiveSha256: '54cf5a0ae768aafe4dcbe9dad276801b67cfd5549dcde6cdf2f9435106104168',
    binarySha256: 'c999d375a23d5c5c07f96a2fbee9627c60a0de77bc3ca6689ed88878c9743d58',
    archivePath: 'whisperkit-cli/1.1.0/bin/whisperkit-cli',
    ghcrScope: 'repository:homebrew/core/whisperkit-cli:pull'
  },
  model: {
    version: 'large-v2',
    archiveUrl: 'https://modelscope.cn/models/Maranello/KrillinAI_dependency_cn/resolve/master/whisperkit-large-v2.zip',
    archiveSha256: '033c24fc20a432886a26aa8bc90de42bd5948654f131cecb60d5668b20dbb1cb',
    archiveRoot: 'openai_whisper-large-v2'
  }
} as const;

export const whisperCppRelease = {
  executable: {
    version: '1.9.2',
    archiveUrl: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip',
    fallbackUrls: [] as readonly string[],
    archiveSha256: '49dcc16de826f20bd53d44f947a1ae49dfa81f86cad67a64d80820cb192d674a',
    archiveRoot: 'Release',
    binarySha256: '95e3c0b0e778ad9499eb0125f97c1dcf437dd9eb4ea77050b043574f93c2631d',
    files: [
      ['whisper-cli.exe', 479_232],
      ['whisper.dll', 1_368_064],
      ['ggml.dll', 67_584],
      ['ggml-base.dll', 666_624],
      ['ggml-cpu-alderlake.dll', 809_984],
      ['ggml-cpu-cannonlake.dll', 853_504],
      ['ggml-cpu-cascadelake.dll', 850_944],
      ['ggml-cpu-haswell.dll', 811_008],
      ['ggml-cpu-icelake.dll', 850_944],
      ['ggml-cpu-sandybridge.dll', 803_328],
      ['ggml-cpu-skylakex.dll', 852_992],
      ['ggml-cpu-sse42.dll', 790_016],
      ['ggml-cpu-x64.dll', 794_112]
    ] as ReadonlyArray<readonly [string, number]>
  },
  models: {
    tiny: {
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin',
      fallbackUrls: ['https://hf-mirror.com/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin'] as readonly string[],
      sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
      size: 77_691_713,
      environment: 'OPENCREATOR_WHISPERCPP_TINY_MODEL'
    },
    medium: {
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-medium.bin',
      fallbackUrls: ['https://hf-mirror.com/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-medium.bin'] as readonly string[],
      sha256: '6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208',
      size: 1_533_763_059,
      environment: 'OPENCREATOR_WHISPERCPP_MEDIUM_MODEL'
    },
    'large-v2': {
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v2.bin',
      fallbackUrls: ['https://hf-mirror.com/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v2.bin'] as readonly string[],
      sha256: '9a423fe4d40c82774b6af34115b8b935f34152246eb19e80e376071d3f999487',
      size: 3_094_623_691,
      environment: 'OPENCREATOR_WHISPERCPP_LARGE_V2_MODEL'
    },
    'large-v3-turbo': {
      url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo.bin',
      fallbackUrls: ['https://hf-mirror.com/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo.bin'] as readonly string[],
      sha256: '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69',
      size: 1_624_555_275,
      environment: 'OPENCREATOR_WHISPERCPP_LARGE_V3_TURBO_MODEL'
    }
  }
} as const;

export function parseWhisperCppMirrorUrls(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const part of raw.split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    urls.push(candidate);
  }
  return urls;
}

export function resolveWhisperCppExecutableUrls(env: NodeJS.ProcessEnv = process.env): string[] {
  const candidates = [
    whisperCppRelease.executable.archiveUrl,
    ...whisperCppRelease.executable.fallbackUrls,
    ...parseWhisperCppMirrorUrls(env.OPENCREATOR_WHISPERCPP_MIRROR_URLS)
  ];
  return [...new Set(candidates)];
}

export function resolveWhisperCppModelUrls(model: WhisperCppModel): string[] {
  const release = whisperCppRelease.models[model];
  return [...new Set([release.url, ...release.fallbackUrls])];
}

type WhisperCppModel = keyof typeof whisperCppRelease.models;

type WhisperKitInstaller = {
  isInstalled(root: string): Promise<boolean>;
  install(input: {
    root: string;
    proxy: string;
    signal: AbortSignal;
    onPhase(phase: 'cli' | 'model'): void;
    onProgress?(progress: DownloadProgress): void;
  }): Promise<void>;
};

type WhisperCppInstaller = {
  isInstalled(root: string, model: WhisperCppModel): Promise<boolean>;
  install(input: {
    root: string;
    proxy: string;
    model: WhisperCppModel;
    signal: AbortSignal;
    onPhase(phase: 'cli' | 'model'): void;
    onProgress?(progress: DownloadProgress): void;
  }): Promise<void>;
};

export type KrillinDependencyLoader = {
  root: string;
  capabilities(): CreatorServicesCapabilitiesResponse;
  ensure(input: {
    config: CreatorServicesConfig;
    signal: AbortSignal;
    reportProgress(progress: Record<string, CreatorJson>): void;
  }): Promise<void>;
};

export function createKrillinDependencyLoader(input: {
  root: string;
  platform?: NodeJS.Platform;
  arch?: string;
  whisperKitInstaller?: WhisperKitInstaller;
  whisperCppInstaller?: WhisperCppInstaller;
}) {
  const root = resolve(input.root);
  const platform = input.platform ?? process.platform;
  const arch = input.arch ?? process.arch;
  const whisperKitInstaller = input.whisperKitInstaller ?? defaultWhisperKitInstaller;
  const whisperCppInstaller = input.whisperCppInstaller ?? defaultWhisperCppInstaller;
  let whisperKitPending: Promise<void> | undefined;
  const whisperCppPending = new Map<WhisperCppModel, Promise<void>>();

  const loader: KrillinDependencyLoader = {
    root,
    capabilities() {
      return createKrillinCreatorServicesCapabilities(platform, arch);
    },
    async ensure({ config, signal, reportProgress }): Promise<void> {
      const provider = normalizedProvider(config);
      if (provider === 'whispercpp') {
        if (platform !== 'win32' || arch !== 'x64') {
          throw new CreatorExecutorError(
            'dependency_not_packaged',
            `Whisper.cpp is unavailable on ${platform}/${arch}`
          );
        }
        const model = config.transcription.whisperCpp.model;
        if (await whisperCppInstaller.isInstalled(root, model)) {
          return;
        }
        if (signal.aborted) {
          throw new CreatorExecutorError('creator_stage_canceled', 'Creator stage was canceled');
        }
        reportProgress({
          phase: 'downloading_dependencies',
          message: 'Local transcription components are being downloaded automatically. Large model files may take time. Transcription will continue after download and verification.',
          krillinMode: 'cli',
          providerStatus: 'preparing',
          dependency: 'whispercpp',
          dependencyPhase: 'download',
          percent: 2
        });
        let pending = whisperCppPending.get(model);
        if (pending === undefined) {
          pending = whisperCppInstaller.install({
            root,
            proxy: config.proxy.trim(),
            model,
            signal,
            onProgress: progress => reportProgress(componentDownloadProgress('whispercpp', model, progress)),
            onPhase(phase) {
              reportProgress({
                phase: 'downloading_dependencies',
                message: `Preparing Whisper.cpp ${phase === 'cli' ? 'transcription engine' : model + ' model'}. The task will resume after download and verification.`,
                krillinMode: 'cli',
                providerStatus: 'preparing',
                dependency: 'whispercpp',
                dependencyPhase: phase,
                percent: phase === 'cli' ? 2 : 4
              });
            }
          }).then(async () => {
            if (!await whisperCppInstaller.isInstalled(root, model)) {
              throw new Error('Whisper.cpp dependency verification failed after installation');
            }
          }).finally(() => {
            whisperCppPending.delete(model);
          });
          whisperCppPending.set(model, pending);
        }
        try {
          await pending;
        } catch (cause) {
          if (signal.aborted) {
            throw new CreatorExecutorError('creator_stage_canceled', 'Creator stage was canceled');
          }
          throw new CreatorExecutorError(
            'creator_dependency_prepare_failed',
            `Could not load Whisper.cpp dependencies: ${errorMessage(cause)}`
          );
        }
        return;
      }
      if (provider !== 'whisperkit') return;
      if (platform !== 'darwin' || arch !== 'arm64') {
        throw new CreatorExecutorError(
          'dependency_not_packaged',
          `WhisperKit is unavailable on ${platform}/${arch}`
        );
      }
      if (await whisperKitInstaller.isInstalled(root)) {
        return;
      }
      if (signal.aborted) {
        throw new CreatorExecutorError('creator_stage_canceled', 'Creator stage was canceled');
      }
      reportProgress({
        phase: 'downloading_dependencies',
        message: 'Local transcription components are being downloaded automatically. Large model files may take time. Transcription will continue after download and verification.',
        krillinMode: 'cli',
        providerStatus: 'preparing',
        dependency: 'whisperkit',
        dependencyPhase: 'download',
        percent: 2
      });
      whisperKitPending ??= whisperKitInstaller.install({
        root,
        proxy: config.proxy.trim(),
        signal,
        onProgress: progress => reportProgress(componentDownloadProgress('whisperkit', 'large-v2', progress)),
        onPhase(phase) {
          reportProgress({
            phase: 'downloading_dependencies',
            message: `Preparing WhisperKit ${phase === 'cli' ? 'transcription engine' : 'large-v2 model'}. The task will resume after download and verification.`,
            krillinMode: 'cli',
            providerStatus: 'preparing',
            dependency: 'whisperkit',
            dependencyPhase: phase,
            percent: phase === 'cli' ? 2 : 4
          });
        }
      }).then(async () => {
        if (!await whisperKitInstaller.isInstalled(root)) {
          throw new Error('WhisperKit dependency verification failed after installation');
        }
      }).finally(() => {
        whisperKitPending = undefined;
      });
      try {
        await whisperKitPending;
      } catch (cause) {
        if (signal.aborted) {
          throw new CreatorExecutorError('creator_stage_canceled', 'Creator stage was canceled');
        }
        throw new CreatorExecutorError(
          'creator_dependency_prepare_failed',
          `Could not load WhisperKit dependencies: ${errorMessage(cause)}`
        );
      }
    }
  };
  return manageLocalComponents({ loader, async inspect() {
    const capabilities = loader.capabilities();
    const components = await Promise.all(capabilities.transcription.providers.filter(candidate => candidate.kind === 'local').map(async candidate => {
      const provider = candidate.provider as CreatorLocalComponent['id'];
      const executableInstalled = !candidate.available ? false : provider === 'whisperkit'
        ? await isWhisperKitExecutableInstalled(join(root, 'bin', 'whisperkit-cli'))
        : await isWhisperCppExecutableInstalled(join(root, 'bin', 'whispercpp'));
      const models = await Promise.all(candidate.models.map(async model => ({ id: model,
        installed: candidate.available && (provider === 'whisperkit'
          ? input.whisperKitInstaller ? await whisperKitInstaller.isInstalled(root) : await isWhisperKitModelInstalled(join(root, 'models', 'whisperkit', 'openai_whisper-large-v2'), join(root, 'models', 'whisperkit', '.opencreator-large-v2.json'))
          : input.whisperCppInstaller ? await whisperCppInstaller.isInstalled(root, model as WhisperCppModel) : await isWhisperCppModelInstalled(join(root, 'models', 'whispercpp'), model as WhisperCppModel)),
        bytes: candidate.modelDetails?.[model]?.diskBytes ?? null
      })));
      const version = provider === 'whisperkit' ? whisperKitRelease.executable.version : provider === 'whisper.cpp' ? whisperCppRelease.executable.version : null;
      const installedInfo = await stat(provider === 'whisperkit' ? join(root, 'bin', 'whisperkit-cli') : join(root, 'bin', 'whispercpp', '.opencreator-runtime.json')).catch(() => undefined);
      const component: CreatorLocalComponent = {
        id: provider, name: provider === 'whisperkit' ? 'WhisperKit' : provider === 'whisper.cpp' ? 'whisper.cpp' : 'Faster Whisper',
        available: candidate.available, version: executableInstalled || ((input.whisperKitInstaller || input.whisperCppInstaller) && models.some(model => model.installed)) ? version : null,
        supportedVersion: version, installedAt: installedInfo?.mtime.toISOString() ?? null, path: root,
        source: provider === 'whisperkit' ? 'Homebrew / ModelScope · SHA-256 verified' : 'GitHub / Hugging Face (HF Mirror) · SHA-256 verified',
        models, state: !candidate.available ? 'unsupported' : models.some(model => model.installed) ? 'ready' : executableInstalled ? 'partial' : 'not_installed',
        model: null, item: null, downloadedBytes: 0, totalBytes: null, percent: null, bytesPerSecond: null, remainingSeconds: null, error: null
      };
      return component;
    }));
    return { platform, arch, components };
  } });
}

function componentDownloadProgress(dependency: string, model: string, progress: DownloadProgress): Record<string, CreatorJson> {
  const percent = progress.totalBytes && progress.downloadedBytes !== undefined ? Math.min(100, progress.downloadedBytes / progress.totalBytes * 100) : null;
  return {
    phase: `${progress.state}_dependencies`, percent: 2, dependency, dependencyModel: model, dependencyItem: progress.item,
    dependencyPercent: percent, downloadedBytes: progress.downloadedBytes ?? 0, totalBytes: progress.totalBytes ?? null,
    bytesPerSecond: progress.bytesPerSecond ?? null, remainingSeconds: progress.remainingSeconds ?? null,
    message: `${progress.state === 'verifying' ? 'Verifying' : progress.state === 'extracting' ? 'Extracting and installing' : 'Downloading'} ${progress.item}. ${progress.statusMessage ?? ''}The model is large. Transcription will resume automatically when ready.`
  };
}

const defaultWhisperKitInstaller: WhisperKitInstaller = {
  isInstalled: isWhisperKitInstalled,
  install: installWhisperKit
};

const defaultWhisperCppInstaller: WhisperCppInstaller = {
  isInstalled: isWhisperCppInstalled,
  install: installWhisperCpp
};

async function installWhisperCpp(input: {
  root: string;
  proxy: string;
  model: WhisperCppModel;
  signal: AbortSignal;
  onPhase(phase: 'cli' | 'model'): void;
  onProgress?(progress: DownloadProgress): void;
}): Promise<void> {
  await mkdir(input.root, { recursive: true, mode: 0o700 });
  const staging = join(input.root, `.whispercpp-${randomUUID()}`);
  await mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    input.onPhase('cli');
    await installWhisperCppExecutable(input, staging);
    input.onPhase('model');
    await installWhisperCppModel(input, staging);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function installWhisperCppExecutable(
  input: { root: string; proxy: string; signal: AbortSignal } & DownloadReporter,
  staging: string
): Promise<void> {
  const executableRoot = join(input.root, 'bin', 'whispercpp');
  if (await isWhisperCppExecutableInstalled(executableRoot)) return;
  const archive = await configuredOrDownloadedFile({
    configured: process.env.OPENCREATOR_WHISPERCPP_CLI_ARCHIVE,
    name: 'Whisper.cpp CLI',
    urls: resolveWhisperCppExecutableUrls(process.env),
    sha256: whisperCppRelease.executable.archiveSha256,
    path: join(staging, 'whisper-bin-x64.zip'),
    proxy: input.proxy,
    signal: input.signal,
    onProgress: input.onProgress
  });
  const extracted = join(staging, 'cli');
  input.onProgress?.({ state: 'extracting', item: 'Whisper.cpp CLI' });
  await extractWhisperCppExecutableArchive(archive, extracted, input.signal);
  await verifyWhisperCppExecutableFiles(extracted);
  const version = await runCommand(join(extracted, 'whisper-cli.exe'), ['--version'], {
    cwd: extracted,
    signal: input.signal,
    captureStdout: true
  });
  if (!`${version.stdout}\n${version.stderr}`.includes(whisperCppRelease.executable.version)) {
    throw new Error(`Unexpected Whisper.cpp CLI version: ${version.stdout || version.stderr}`);
  }
  await writeFile(join(extracted, '.opencreator-runtime.json'), `${JSON.stringify({
    version: 1,
    cliVersion: whisperCppRelease.executable.version,
    archiveSha256: whisperCppRelease.executable.archiveSha256
  }, null, 2)}\n`, { mode: 0o600 });
  await mkdir(dirname(executableRoot), { recursive: true });
  await rm(executableRoot, { recursive: true, force: true });
  await promoteDependencyPath(extracted, executableRoot);
}

async function installWhisperCppModel(
  input: {
    root: string;
    proxy: string;
    model: WhisperCppModel;
    signal: AbortSignal;
  } & DownloadReporter,
  staging: string
): Promise<void> {
  const modelRoot = join(input.root, 'models', 'whispercpp');
  if (await isWhisperCppModelInstalled(modelRoot, input.model)) return;
  const release = whisperCppRelease.models[input.model];
  const stagedModel = join(staging, `ggml-${input.model}.bin`);
  const downloaded = await configuredOrDownloadedFile({
    configured: process.env[release.environment],
    name: `Whisper.cpp ${input.model} model`,
    urls: resolveWhisperCppModelUrls(input.model),
    sha256: release.sha256,
    path: stagedModel,
    proxy: input.proxy,
    signal: input.signal,
    onProgress: input.onProgress
  });
  const source = downloaded === stagedModel
    ? stagedModel
    : join(staging, `ggml-${input.model}.verified.bin`);
  if (source !== downloaded) {
    await pipeline(
      createReadStream(downloaded),
      createWriteStream(source, { flags: 'wx', mode: 0o600 }),
      { signal: input.signal }
    );
  }
  await verifyWhisperCppModelFile(source, input.model);
  await mkdir(modelRoot, { recursive: true });
  const model = join(modelRoot, `ggml-${input.model}.bin`);
  const marker = join(modelRoot, `.opencreator-${input.model}.json`);
  const backupModel = join(staging, `previous-${input.model}.bin`);
  const backupMarker = join(staging, `previous-${input.model}.json`);
  let movedModel = false;
  let movedMarker = false;
  let wroteMarker = false;
  try {
    movedMarker = await moveIfExists(marker, backupMarker);
    movedModel = await moveIfExists(model, backupModel);
    await promoteDependencyPath(source, model);
    wroteMarker = true;
    await writeFile(marker, `${JSON.stringify({
      version: 1,
      model: input.model,
      sha256: release.sha256,
      size: release.size
    }, null, 2)}\n`, { mode: 0o600 });
  } catch (cause) {
    if (wroteMarker) await rm(marker, { force: true });
    if (movedModel) await promoteDependencyPath(backupModel, model);
    if (movedMarker) await promoteDependencyPath(backupMarker, marker);
    throw cause;
  }
}

async function isWhisperCppInstalled(root: string, model: WhisperCppModel): Promise<boolean> {
  return await isWhisperCppExecutableInstalled(join(root, 'bin', 'whispercpp'))
    && await isWhisperCppModelInstalled(join(root, 'models', 'whispercpp'), model);
}

async function isWhisperCppExecutableInstalled(root: string): Promise<boolean> {
  try {
    const record = JSON.parse(await readFile(join(root, '.opencreator-runtime.json'), 'utf8')) as {
      archiveSha256?: unknown;
      cliVersion?: unknown;
    };
    if (
      record.archiveSha256 !== whisperCppRelease.executable.archiveSha256
      || record.cliVersion !== whisperCppRelease.executable.version
    ) return false;
    await verifyWhisperCppExecutableFiles(root);
    return true;
  } catch {
    return false;
  }
}

async function verifyWhisperCppExecutableFiles(root: string): Promise<void> {
  for (const [name, expectedSize] of whisperCppRelease.executable.files) {
    const path = join(root, name);
    const info = await stat(path);
    if (!info.isFile() || info.size !== expectedSize) {
      throw new Error(`Whisper.cpp CLI file is invalid: ${name}`);
    }
  }
  if (await hashFile(join(root, 'whisper-cli.exe')) !== whisperCppRelease.executable.binarySha256) {
    throw new Error('Whisper.cpp CLI executable hash mismatch');
  }
}

async function isWhisperCppModelInstalled(
  root: string,
  model: WhisperCppModel
): Promise<boolean> {
  try {
    const release = whisperCppRelease.models[model];
    const record = JSON.parse(await readFile(join(root, `.opencreator-${model}.json`), 'utf8')) as {
      model?: unknown;
      sha256?: unknown;
      size?: unknown;
    };
    if (
      record.model !== model
      || record.sha256 !== release.sha256
      || record.size !== release.size
    ) return false;
    const info = await stat(join(root, `ggml-${model}.bin`));
    return info.isFile() && info.size === release.size;
  } catch {
    return false;
  }
}

async function verifyWhisperCppModelFile(path: string, model: WhisperCppModel): Promise<void> {
  const release = whisperCppRelease.models[model];
  const info = await stat(path);
  if (!info.isFile() || info.size !== release.size) {
    throw new Error(`Whisper.cpp ${model} model size mismatch`);
  }
}

async function extractWhisperCppExecutableArchive(
  archive: string,
  destination: string,
  signal: AbortSignal
): Promise<void> {
  await mkdir(destination, { recursive: true, mode: 0o700 });
  const expected = new Map(whisperCppRelease.executable.files.map(([name, size]) => [
    `${whisperCppRelease.executable.archiveRoot}/${name}`,
    { name, size }
  ]));
  const extracted = new Set<string>();
  let zip: ZipFile | undefined;
  try {
    const { openPromise } = await import('yauzl');
    zip = await openPromise(archive, {
      autoClose: true,
      decodeStrings: true,
      strictFileNames: true,
      validateEntrySizes: true
    });
    for await (const entry of zip.eachEntry()) {
      if (signal.aborted) throw new Error('dependency_download_canceled');
      const descriptor = expected.get(entry.fileName);
      if (descriptor === undefined) continue;
      if (extracted.has(descriptor.name) || entry.uncompressedSize !== descriptor.size) {
        throw new Error(`Whisper.cpp archive entry is invalid: ${entry.fileName}`);
      }
      const stream = await zip.openReadStreamPromise(entry);
      await pipeline(
        stream,
        createWriteStream(join(destination, descriptor.name), { flags: 'wx', mode: 0o600 })
      );
      extracted.add(descriptor.name);
    }
  } finally {
    if (zip?.isOpen) zip.close();
  }
  const missing = whisperCppRelease.executable.files.find(([name]) => !extracted.has(name));
  if (missing !== undefined) {
    throw new Error(`Whisper.cpp archive file is missing: ${missing[0]}`);
  }
}

async function installWhisperKit(input: {
  root: string;
  proxy: string;
  signal: AbortSignal;
  onPhase(phase: 'cli' | 'model'): void;
  onProgress?(progress: DownloadProgress): void;
}): Promise<void> {
  await mkdir(input.root, { recursive: true, mode: 0o700 });
  await chmod(input.root, 0o700);
  const staging = join(input.root, `.whisperkit-${randomUUID()}`);
  await mkdir(staging, { recursive: true, mode: 0o700 });
  try {
    input.onPhase('cli');
    await installWhisperKitExecutable(input, staging);
    input.onPhase('model');
    await installWhisperKitModel(input, staging);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function installWhisperKitExecutable(
  input: { root: string; proxy: string; signal: AbortSignal } & DownloadReporter,
  staging: string
): Promise<void> {
  const executable = join(input.root, 'bin', 'whisperkit-cli');
  if (await isWhisperKitExecutableInstalled(executable)) return;
  await mkdir(join(input.root, 'bin'), { recursive: true });
  const archive = await configuredOrDownloadedFile({
    configured: process.env.OPENCREATOR_WHISPERKIT_CLI_ARCHIVE,
    name: 'WhisperKit CLI',
    urls: [whisperKitRelease.executable.archiveUrl],
    sha256: whisperKitRelease.executable.archiveSha256,
    path: join(staging, 'whisperkit-cli.tar.gz'),
    proxy: input.proxy,
    ghcrScope: whisperKitRelease.executable.ghcrScope,
    signal: input.signal,
    onProgress: input.onProgress
  });
  const extracted = join(staging, 'cli');
  input.onProgress?.({ state: 'extracting', item: 'WhisperKit CLI' });
  await mkdir(extracted, { recursive: true });
  await runCommand('tar', ['-xzf', archive, '-C', extracted], {
    cwd: staging,
    signal: input.signal
  });
  const source = join(extracted, whisperKitRelease.executable.archivePath);
  if (await hashFile(source) !== whisperKitRelease.executable.binarySha256) {
    throw new Error('WhisperKit CLI executable hash mismatch');
  }
  const temporary = `${executable}.${process.pid}.partial`;
  await rm(temporary, { force: true });
  try {
    await copyFile(source, temporary);
    await chmod(temporary, 0o755);
    const version = (await runCommand(temporary, ['--version'], {
      cwd: staging,
      signal: input.signal,
      captureStdout: true
    })).stdout.trim();
    if (version !== `v${whisperKitRelease.executable.version}`) {
      throw new Error(`Unexpected WhisperKit CLI version: ${version}`);
    }
    await rm(executable, { force: true });
    await promoteDependencyPath(temporary, executable);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function installWhisperKitModel(
  input: { root: string; proxy: string; signal: AbortSignal } & DownloadReporter,
  staging: string
): Promise<void> {
  const modelRoot = join(input.root, 'models', 'whisperkit');
  const model = join(modelRoot, 'openai_whisper-large-v2');
  const marker = join(modelRoot, '.opencreator-large-v2.json');
  if (await isWhisperKitModelInstalled(model, marker)) return;
  await mkdir(modelRoot, { recursive: true });
  const archive = await configuredOrDownloadedFile({
    configured: process.env.OPENCREATOR_WHISPERKIT_MODEL_ARCHIVE,
    name: 'WhisperKit large-v2 model',
    urls: [whisperKitRelease.model.archiveUrl],
    sha256: whisperKitRelease.model.archiveSha256,
    path: join(staging, 'whisperkit-model.zip'),
    proxy: input.proxy,
    signal: input.signal,
    onProgress: input.onProgress
  });
  const extracted = join(staging, 'model');
  input.onProgress?.({ state: 'extracting', item: 'WhisperKit large-v2 model' });
  await mkdir(extracted, { recursive: true });
  await runCommand('ditto', ['-x', '-k', archive, extracted], {
    cwd: staging,
    signal: input.signal
  });
  const source = join(extracted, whisperKitRelease.model.archiveRoot);
  await verifyWhisperKitModel(source);
  await rm(join(source, '.DS_Store'), { force: true });
  await rm(join(source, 'AudioEncoder.mlmodelc', '.DS_Store'), { force: true });
  await rm(model, { recursive: true, force: true });
  await promoteDependencyPath(source, model);
  await verifyWhisperKitModel(model);
  await writeFile(marker, `${JSON.stringify({
    version: 1,
    modelVersion: whisperKitRelease.model.version,
    archiveSha256: whisperKitRelease.model.archiveSha256
  }, null, 2)}\n`, { mode: 0o600 });
}

async function isWhisperKitInstalled(root: string): Promise<boolean> {
  const executable = join(root, 'bin', 'whisperkit-cli');
  const modelRoot = join(root, 'models', 'whisperkit');
  return await isWhisperKitExecutableInstalled(executable)
    && await isWhisperKitModelInstalled(
      join(modelRoot, 'openai_whisper-large-v2'),
      join(modelRoot, '.opencreator-large-v2.json')
    );
}

async function isWhisperKitExecutableInstalled(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
      && await hashFile(path) === whisperKitRelease.executable.binarySha256;
  } catch {
    return false;
  }
}

async function isWhisperKitModelInstalled(path: string, marker: string): Promise<boolean> {
  try {
    const record = JSON.parse(await readFile(marker, 'utf8')) as {
      archiveSha256?: unknown;
      modelVersion?: unknown;
    };
    if (
      record.archiveSha256 !== whisperKitRelease.model.archiveSha256
      || record.modelVersion !== whisperKitRelease.model.version
    ) return false;
    await verifyWhisperKitModel(path);
    return true;
  } catch {
    return false;
  }
}

async function verifyWhisperKitModel(root: string): Promise<void> {
  const required: Array<[string, number | undefined]> = [
    ['config.json', undefined],
    ['AudioEncoder.mlmodelc/weights/weight.bin', 1_273_605_760],
    ['MelSpectrogram.mlmodelc/weights/weight.bin', 354_080],
    ['TextDecoder.mlmodelc/weights/weight.bin', 1_813_199_154]
  ];
  for (const [relativePath, expectedSize] of required) {
    const info = await stat(join(root, relativePath));
    if (!info.isFile()) throw new Error(`WhisperKit model file is missing: ${relativePath}`);
    if (expectedSize !== undefined && info.size !== expectedSize) {
      throw new Error(`WhisperKit model file size is invalid: ${relativePath}`);
    }
  }
}

type DownloadProxyMode =
  | { kind: 'none' }
  | { kind: 'proxy'; proxy: string }
  | { kind: 'direct' };

export class CommandExecutionError extends Error {
  constructor(
    readonly command: string,
    readonly exitCode: number | null,
    readonly stderr: string,
    message: string
  ) {
    super(message);
    this.name = 'CommandExecutionError';
  }
}

export function isCurlProxyConnectionFailure(error: unknown): boolean {
  if (!(error instanceof CommandExecutionError) || error.command !== 'curl') return false;
  const stderr = error.stderr;
  if (/403|forbidden|407|proxy authentication|certificate|x509|ssl|tls/i.test(stderr)) return false;
  if (error.exitCode === 5 || error.exitCode === 7 || error.exitCode === 97) return true;
  return /could not connect to proxy|failed to connect to.*proxy|proxy connect aborted|unable to connect to proxy|couldn't resolve proxy/i.test(stderr);
}

export async function configuredOrDownloadedFile(input: {
  configured: string | undefined;
  name: string;
  url?: string;
  urls?: readonly string[];
  sha256: string;
  path: string;
  proxy: string;
  ghcrScope?: string;
  signal: AbortSignal;
  env?: NodeJS.ProcessEnv;
  resolveSystemProxy?: (options?: { targetUrl?: string }) => Promise<string | undefined>;
} & DownloadReporter): Promise<string> {
  if (input.configured !== undefined && input.configured.trim() !== '') {
    const configured = resolve(input.configured);
    if (!(await stat(configured)).isFile()) {
      throw new Error(`${input.name} archive is unavailable`);
    }
    input.onProgress?.({ state: 'verifying', item: input.name });
    await verifyHash(input.name, configured, input.sha256, input.signal);
    return configured;
  }
  const candidateUrls = [...new Set(
    (input.urls ?? (input.url ? [input.url] : []))
      .map(candidate => candidate.trim())
      .filter(candidate => candidate.length > 0)
  )];
  if (candidateUrls.length === 0) {
    throw new Error(`No download URL configured for ${input.name}`);
  }
  const env = input.env ?? process.env;
  const configuredOrEnvProxy = input.proxy.trim()
    || env.HTTPS_PROXY?.trim()
    || env.https_proxy?.trim()
    || env.ALL_PROXY?.trim()
    || '';
  const resolveOsProxy = input.resolveSystemProxy ?? resolveSystemProxy;
  const headersPath = `${input.path}.headers`;

  const cleanTemporaryFiles = async () => {
    await rm(input.path, { force: true });
    await rm(headersPath, { force: true });
  };

  const downloadFromUrl = async (targetUrl: string, proxyMode: DownloadProxyMode): Promise<string> => {
    await cleanTemporaryFiles();
    const args = [
      '--fail',
      '--location',
      '--retry', '3',
      '--connect-timeout', '20',
      '--output', input.path,
      '--dump-header', headersPath
    ];
    if (proxyMode.kind === 'proxy') args.push('--proxy', proxyMode.proxy);
    if (proxyMode.kind === 'direct') args.push('--noproxy', '*');
    if (input.ghcrScope !== undefined) {
      const tokenArgs = ['--fail', '--silent', '--show-error'];
      if (proxyMode.kind === 'proxy') tokenArgs.push('--proxy', proxyMode.proxy);
      if (proxyMode.kind === 'direct') tokenArgs.push('--noproxy', '*');
      tokenArgs.push(
        `https://ghcr.io/token?service=ghcr.io&scope=${encodeURIComponent(input.ghcrScope)}`
      );
      const tokenResponse = await runCommand('curl', tokenArgs, {
        cwd: dirname(input.path),
        signal: input.signal,
        env,
        captureStdout: true
      });
      const token = (JSON.parse(tokenResponse.stdout) as { token?: unknown }).token;
      if (typeof token !== 'string' || token.length === 0) {
        throw new Error(`Unable to obtain ${input.name} download token`);
      }
      args.push('--header', `Authorization: Bearer ${token}`);
    }
    args.push(targetUrl);
    let lastBytes = 0;
    let lastTime = Date.now();
    let lastDataAt = lastTime;
    let retrying = false;
    let polling = false;
    let transferring = true;
    const report = async () => {
      if (polling) return;
      polling = true;
      try {
        const downloadedBytes = await stat(input.path).then(info => info.size, () => 0);
        const headers = await readFile(headersPath, 'utf8').catch(() => '');
        if (!transferring) return;
        const responseHeaders = headers.trim().split(/\r?\n\r?\n/).at(-1) ?? '';
        const length = /(?:^|\n)content-length:\s*(\d+)/i.exec(responseHeaders)?.[1];
        const totalBytes = length === undefined ? null : Number(length);
        const now = Date.now();
        if (downloadedBytes > lastBytes) { lastDataAt = now; retrying = false; }
        const bytesPerSecond = Math.max(0, downloadedBytes - lastBytes) * 1000 / Math.max(1, now - lastTime);
        lastBytes = downloadedBytes;
        lastTime = now;
        input.onProgress?.({ state: 'downloading', item: input.name, downloadedBytes, totalBytes, bytesPerSecond,
          statusMessage: retrying ? 'The download connection failed temporarily. Retrying automatically. ' : now - lastDataAt > 10_000 ? 'Waiting for more data from the download server. The task is still running. ' : downloadedBytes === 0 ? 'Connecting to the download server. Transfer has not started yet. ' : undefined,
          remainingSeconds: totalBytes !== null && bytesPerSecond > 0 ? Math.max(0, totalBytes - downloadedBytes) / bytesPerSecond : null });
      } finally { polling = false; }
    };
    input.onProgress?.({ state: 'downloading', item: input.name, downloadedBytes: 0 });
    const timer = setInterval(() => { void report().catch(() => {}); }, 500);
    try {
      await runCommand('curl', args, { cwd: dirname(input.path), signal: input.signal, env, onStderr(text) { if (/retry/i.test(text)) retrying = true; } });
    } catch (error) {
      await cleanTemporaryFiles();
      throw error;
    } finally {
      transferring = false;
      clearInterval(timer);
    }
    input.onProgress?.({ state: 'verifying', item: input.name });
    try {
      await verifyHash(input.name, input.path, input.sha256, input.signal);
    } catch (error) {
      await cleanTemporaryFiles();
      throw error;
    }
    return input.path;
  };

  let directFallbackUsed = false;
  let lastError: unknown;
  for (const targetUrl of candidateUrls) {
    if (input.signal.aborted) throw new Error('dependency_download_canceled');
    let proxyMode: DownloadProxyMode;
    if (directFallbackUsed) {
      proxyMode = { kind: 'direct' };
    } else {
      const activeProxy = configuredOrEnvProxy
        || (await resolveOsProxy({ targetUrl }))?.trim()
        || '';
      proxyMode = activeProxy ? { kind: 'proxy', proxy: activeProxy } : { kind: 'none' };
    }
    try {
      return await downloadFromUrl(targetUrl, proxyMode);
    } catch (error) {
      if (input.signal.aborted) throw new Error('dependency_download_canceled');
      lastError = error;
      if (
        proxyMode.kind === 'proxy'
        && !directFallbackUsed
        && isCurlProxyConnectionFailure(error)
        && isLoopbackUnauthenticatedProxyUrl(proxyMode.proxy)
      ) {
        directFallbackUsed = true;
        try {
          return await downloadFromUrl(targetUrl, { kind: 'direct' });
        } catch (directError) {
          if (input.signal.aborted) throw new Error('dependency_download_canceled');
          lastError = directError;
        }
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Unable to download ${input.name}`);
}

async function verifyHash(
  name: string,
  path: string,
  expected: string,
  signal?: AbortSignal
): Promise<void> {
  const actual = await hashFile(path, signal);
  if (actual !== expected) {
    throw new Error(`${name} SHA-256 mismatch`);
  }
}

async function hashFile(path: string, signal?: AbortSignal): Promise<string> {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    if (signal?.aborted === true) throw new Error('dependency_download_canceled');
    digest.update(chunk as Buffer);
  }
  return digest.digest('hex');
}

function runCommand(
  command: string,
  args: string[],
  input: {
    cwd: string;
    signal: AbortSignal;
    env?: NodeJS.ProcessEnv;
    captureStdout?: boolean;
    onStderr?(text: string): void;
  }
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = spawnCreatorProcess(command, args, {
      cwd: input.cwd,
      env: dependencyEnvironment(input.env ?? process.env),
      stdio: ['ignore', 'pipe', 'pipe']
    }, input.signal);
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', chunk => {
      if (input.captureStdout) stdout = boundedAppend(stdout, String(chunk));
    });
    child.stderr?.on('data', chunk => {
      input.onStderr?.(String(chunk));
      stderr = boundedAppend(stderr, String(chunk));
    });
    child.once('error', reject);
    child.once('close', code => {
      if (input.signal.aborted) {
        reject(new Error('dependency_download_canceled'));
      } else if (code !== 0) {
        const trimmedStderr = stderr.trim();
        reject(new CommandExecutionError(
          command,
          code,
          trimmedStderr,
          trimmedStderr || `${command} exited with code ${code ?? 'unknown'}`
        ));
      } else {
        resolvePromise({ stdout, stderr });
      }
    });
  });
}

const dependencyRenameRetryDelays = [100, 200, 400, 800, 1_000, 1_000, 1_000] as const;

export async function promoteDependencyPath(
  source: string,
  destination: string,
  input: {
    renamePath?: (source: string, destination: string) => Promise<void>;
    wait?: (milliseconds: number) => Promise<void>;
  } = {}
): Promise<void> {
  const renamePath = input.renamePath ?? rename;
  const wait = input.wait ?? (milliseconds => new Promise(resolvePromise => {
    setTimeout(resolvePromise, milliseconds);
  }));
  for (let attempt = 0; ; attempt += 1) {
    try {
      await renamePath(source, destination);
      return;
    } catch (error) {
      const retryDelay = dependencyRenameRetryDelays[attempt];
      if (retryDelay === undefined || !isTransientRenameError(error)) throw error;
      await wait(retryDelay);
    }
  }
}

async function moveIfExists(source: string, destination: string): Promise<boolean> {
  try {
    await promoteDependencyPath(source, destination);
    return true;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

function isTransientRenameError(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false;
  return ['EACCES', 'EBUSY', 'EPERM'].includes(String(error.code));
}

function dependencyEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform === 'win32') {
    const names = [
      'SystemRoot',
      'SystemDrive',
      'WINDIR',
      'ComSpec',
      'TEMP',
      'TMP',
      'USERPROFILE',
      'LOCALAPPDATA',
      'APPDATA',
      'HTTP_PROXY',
      'HTTPS_PROXY',
      'ALL_PROXY',
      'NO_PROXY',
      'SSL_CERT_FILE',
      'SSL_CERT_DIR'
    ];
    const executablePath = env.Path ?? env.PATH ?? (
      env.SystemRoot === undefined ? '' : join(env.SystemRoot, 'System32')
    );
    return {
      ...Object.fromEntries(names.flatMap(name => env[name] === undefined ? [] : [[name, env[name]]])),
      PATH: executablePath,
      Path: executablePath
    };
  }
  const names = ['HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];
  return {
    ...Object.fromEntries(names.flatMap(name => env[name] === undefined ? [] : [[name, env[name]]])),
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin'
  };
}

function normalizedProvider(config: CreatorServicesConfig): string {
  if (config.transcription.provider === 'faster-whisper') return 'fasterwhisper';
  if (config.transcription.provider === 'whisper.cpp') return 'whispercpp';
  return config.transcription.provider;
}

function boundedAppend(current: string, chunk: string): string {
  const combined = current + chunk;
  return combined.length <= 8_000 ? combined : combined.slice(-8_000);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
