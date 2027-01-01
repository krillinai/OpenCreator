import {
  createDefaultCreatorServicesConfig,
  defaultVolcengineTtsCluster,
  defaultVolcengineTtsVoiceId,
  gatewayPublicModelId
} from '@opencreator/protocol';
import { parse } from '@iarna/toml';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CreatorExecutorInput } from '../../src/creator/executor.js';
import { createKrillinConfigToml } from '../../src/creator/krillin/config-bridge.js';
import {
  prepareCliResourceRoot,
  recoverWindowsHorizontalAssRender,
  runKrillinCli
} from '../../src/creator/krillin/cli-runner.js';
import { KrillinCliError } from '../../src/creator/krillin/cli-runner.js';
import { failureDiagnosticFromError } from '../../src/telemetry/diagnostic.js';
import { createGatewayCreatorSource } from '../../src/gateway/creator-service-source.js';
import type { KrillinRuntimeManifest } from '../../src/creator/krillin/manifest.js';

let tempDir = '';

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = '';
});

describe('KrillinAI CLI runner', () => {
  it.skipIf(process.platform === 'win32')('preserves only valid failed transcription positions from a CLI response', async () => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'creator-krillin-transcription-')));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job', 'subtitle');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    const manifest: KrillinRuntimeManifest = { version: 1, platform: process.platform, arch: process.arch,
      resources: [{ path: 'bin/krillinai-cli', sha256: 'a'.repeat(64), kind: 'executable' }] };
    const stage = {
      stageRun: { id: 'subtitle', stageId: 'subtitle', progress: {} },
      job: { id: 'job', templateId: 'video-translation', templateVersion: 2, state: {} },
      workdir, signal: new AbortController().signal, reportProgress() {}
    } as unknown as CreatorExecutorInput;
    for (const [transcription, expected] of [
      [{ segment_number: 2, attempt_number: 3, file: '/private/audio.mp3' }, { segment_number: 2, attempt_number: 3 }],
      [{ segment_number: 2, attempt_number: -1 }, undefined],
      [undefined, undefined]
    ] as const) {
      const response = JSON.stringify({ ok: false, stage: 'subtitle', error: {
        code: 'audio_transcription_pending', kind: 'retryable', message: 'fixture pending', retryable: true, transcription
      } });
      writeFileSync(cli, `#!${process.execPath}\nconsole.log(${JSON.stringify(response)}); process.exitCode = 1;`, { mode: 0o755 });
      const error = await runKrillinCli({ resourceRoot, jobsRoot, dependencyRoot, manifest, stage,
        config: createDefaultCreatorServicesConfig(), artifacts: [], options: { sourceType: 'url', originLanguage: 'en', targetLanguage: 'zh_cn' },
        source: 'https://example.test/fixture' }).then(() => undefined, failure => failure);
      expect(error).toMatchObject({ code: 'audio_transcription_pending', retryable: true });
      const diagnostic = failureDiagnosticFromError(error, 'krillinai.subtitle');
      expect(diagnostic).toMatchObject({ operation: 'krillinai.subtitle', process: { exit_code: 1 } });
      expect(diagnostic).not.toHaveProperty('file');
      expect(Reflect.get(diagnostic!, 'transcription')).toEqual(expected);
    }
  });

  it.skipIf(process.platform === 'win32')('shares dubbing checkpoints only across compatible unsuccessful attempts', async () => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'creator-krillin-dubbing-')));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    const subtitle = join(tempDir, 'target.srt');
    mkdirSync(dirname(cli), { recursive: true });
    writeFileSync(cli, `#!${process.execPath}\n${FAKE_CLI}`);
    chmodSync(cli, 0o755);
    writeFileSync(subtitle, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
    const manifest: KrillinRuntimeManifest = { version: 1, platform: process.platform, arch: process.arch,
      resources: [{ path: 'bin/krillinai-cli', sha256: 'a'.repeat(64), kind: 'executable' }] };
    const config = createDefaultCreatorServicesConfig();
    const stages: CreatorExecutorInput['job']['stages'] = [];
    const attempt = async (id: string, { voiceCode = 'voice-a', ttsModel = 'model-a', subtitleId = 'target', ttsProvider = 'openai', fail = true } = {}) => {
      const workdir = join(jobsRoot, 'job', id);
      mkdirSync(workdir, { recursive: true });
      if (fail) writeFileSync(join(workdir, 'fail-dubbing'), '');
      const stage = {
        stageRun: { id, stageId: 'tts', status: 'running', progress: {} },
        job: { id: 'job', templateId: 'video-translation', templateVersion: 1, state: {}, stages: [...stages] },
        inputArtifacts: [], workdir, signal: new AbortController().signal,
        reportProgress(progress: Record<string, unknown>) { Object.assign(stage.stageRun.progress, progress); }
      } as unknown as CreatorExecutorInput;
      const output = runKrillinCli({ resourceRoot, jobsRoot, dependencyRoot, manifest, config, stage,
        artifacts: [{ id: subtitleId, kind: 'target_subtitle', path: subtitle }],
        options: { audioOnly: true, targetLanguage: 'en', voiceCode, ttsProvider, ttsModel } });
      if (fail) {
        await expect(output).rejects.toMatchObject({ code: 'generate_speech_failed' });
        stage.stageRun.status = 'failed';
      } else {
        expect(await output).toContainEqual(expect.objectContaining({ kind: 'dubbed_audio', relativePath: `job/${id}/dubbed_audio.wav` }));
        stage.stageRun.status = 'succeeded';
      }
      stages.push(stage.stageRun);
      return readFileSync(join(workdir, 'observed-dubbing-cache.txt'), 'utf8');
    };

    const original = await attempt('first');
    expect(original).toContain(join(jobsRoot, 'job', 'first'));
    expect(await attempt('retry')).toBe(original);
    expect(await attempt('new-model', { ttsModel: 'model-b' })).not.toBe(original);
    expect(await attempt('new-subtitle', { subtitleId: 'edited' })).not.toBe(original);
    expect(await attempt('new-provider', { ttsProvider: 'minimax' })).not.toBe(original);
    expect(await attempt('new-voice', { voiceCode: 'voice-b' })).not.toBe(original);
    expect(await attempt('success', { fail: false })).toBe(original);
    expect(await attempt('regenerate', { fail: false })).not.toBe(original);
  });

  it.skipIf(process.platform === 'win32')('registers every clip listed by the KrillinAI result index', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-clips-'));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job-1', 'clip-stage');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(cli, `#!${process.execPath}\n${FAKE_CLI}`);
    chmodSync(cli, 0o755);
    const manifest: KrillinRuntimeManifest = {
      version: 1, platform: process.platform, arch: process.arch,
      resources: [{ path: 'bin/krillinai-cli', sha256: 'a'.repeat(64), kind: 'executable' }]
    };
    const config = createDefaultCreatorServicesConfig();
    config.llm.apiKey = 'fixture-llm-key';
    const stage = {
      stageRun: { id: 'clip-stage', stageId: 'clip', progress: {} },
      job: { id: 'job-1', templateId: 'auto-clip', templateVersion: 3, state: {} },
      inputArtifacts: [], workdir, signal: new AbortController().signal,
      reportProgress() {}
    } as unknown as CreatorExecutorInput;

    const artifacts = await runKrillinCli({
      resourceRoot, jobsRoot, dependencyRoot, manifest, stage, config, artifacts: [],
      options: { sourceType: 'url', sourceUrl: 'https://www.youtube.com/watch?v=fixture', clipCount: 2, duration: '30-60', reasonLocale: 'fr-FR' }
    });

    expect(artifacts.map(artifact => artifact.kind)).toEqual(['clip_index', 'auto_clip_video', 'auto_clip_video']);
    const clips = artifacts.filter(artifact => artifact.kind === 'auto_clip_video');
    expect(clips.map(artifact => artifact.metadata))
      .toEqual([expect.objectContaining({ candidateId: 'clip-01', start: 0, end: 30, score: 0.8,
        selectionReason: { text: 'Un exemple illustre le propos.', offsetMs: 12000, locale: 'fr-FR' } }),
        expect.objectContaining({ candidateId: 'clip-02', start: 30, end: 60 })]);
    expect(clips[1]?.metadata).not.toHaveProperty('selectionReason');
  });
  it.runIf(process.platform === 'win32')('mounts packaged executable files without requiring symlink privileges', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-windows-file-overlay-'));
    const resourceRoot = join(tempDir, 'runtime');
    const dependencyRoot = join(tempDir, 'dependencies');
    const launcherRoot = join(tempDir, 'launcher');
    const ytDlp = join(tempDir, 'managed-yt-dlp.exe');
    mkdirSync(join(resourceRoot, 'bin'), { recursive: true });
    mkdirSync(launcherRoot, { recursive: true });
    writeFileSync(join(resourceRoot, 'bin', 'ffmpeg.exe'), 'fixture-ffmpeg');
    writeFileSync(ytDlp, 'fixture-yt-dlp');

    await expect(prepareCliResourceRoot({
      resourceRoot,
      dependencyRoot,
      launcherRoot,
      ytDlpRuntime: {
        version: 'test',
        executable: ytDlp,
        prefixArgs: [],
        env: {}
      }
    })).resolves.toBe(launcherRoot);

    expect(readFileSync(join(launcherRoot, 'bin', 'ffmpeg.exe'), 'utf8'))
      .toBe('fixture-ffmpeg');
    writeFileSync(join(launcherRoot, 'bin', 'yt-dlp.exe'), 'updated-by-krillin');
    expect(readFileSync(ytDlp, 'utf8')).toBe('fixture-yt-dlp');
  });

  it('mounts the on-demand Whisper.cpp directory in the KrillinAI v2 layout', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-whispercpp-overlay-'));
    const resourceRoot = join(tempDir, 'runtime');
    const dependencyRoot = join(tempDir, 'dependencies');
    const whisperCpp = join(dependencyRoot, 'bin', 'whispercpp');
    const models = join(dependencyRoot, 'models');
    const launcherRoot = join(tempDir, 'launcher');
    mkdirSync(join(resourceRoot, 'bin'), { recursive: true });
    mkdirSync(whisperCpp, { recursive: true });
    mkdirSync(join(models, 'whispercpp'), { recursive: true });
    mkdirSync(launcherRoot, { recursive: true });
    writeFileSync(join(whisperCpp, 'whisper-cli.exe'), 'fixture-whispercpp');
    writeFileSync(join(models, 'whispercpp', 'ggml-tiny.bin'), 'fixture-model');

    await prepareCliResourceRoot({
      resourceRoot,
      dependencyRoot,
      launcherRoot,
      onDemandTranscriptionProvider: 'whisper.cpp',
      onDemandTranscriptionModel: 'tiny'
    });

    expect(realpathSync(join(launcherRoot, 'bin', 'whispercpp')))
      .toBe(realpathSync(whisperCpp));
    expect(existsSync(join(launcherRoot, 'bin', 'whispercpp', 'whisper-cli.exe'))).toBe(true);
    expect(existsSync(join(launcherRoot, 'models', 'whispercpp', 'ggml-tiny.bin'))).toBe(true);
    expect(readFileSync(join(launcherRoot, 'models', 'whispercpp', 'ggml-large-v2.bin'), 'utf8'))
      .toBe('fixture-model');
  });

  it('passes the configured OSS region and endpoint through to the runtime TOML', () => {
    const config = createDefaultCreatorServicesConfig();
    config.transcription.aliyun.oss.region = 'ap-southeast-1';
    config.transcription.aliyun.oss.endpoint = 'https://oss-ap-southeast-1.aliyuncs.com';
    const value = parse(createKrillinConfigToml(config)) as {
      transcribe: { aliyun: { oss: { region: string; endpoint: string } } };
    };
    expect(value.transcribe.aliyun.oss).toMatchObject({
      region: 'ap-southeast-1', endpoint: 'https://oss-ap-southeast-1.aliyuncs.com'
    });
  });

  it('bridges the selected Whisper.cpp weights to the KrillinAI 2.1 model label', () => {
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    config.transcription.whisperCpp.model = 'tiny';

    const value = parse(createKrillinConfigToml(config)) as {
      transcribe: { provider: string; whispercpp: { model: string } };
    };

    expect(value.transcribe).toMatchObject({
      provider: 'whispercpp',
      whispercpp: { model: 'large-v2' }
    });
  });

  it('can route Krillin LLM calls through the local Codex gateway', () => {
    const config = createDefaultCreatorServicesConfig();
    const value = parse(createKrillinConfigToml(config, {
      baseUrl: 'http://127.0.0.1:4321/internal/krillin-llm/v1',
      apiKey: 'task-token',
      model: 'codex'
    })) as { llm: Record<string, unknown> };

    expect(value.llm).toEqual({
      base_url: 'http://127.0.0.1:4321/internal/krillin-llm/v1',
      api_key: 'task-token',
      model: 'codex',
      json: false
    });
  });

  it('bridges Volcengine ASR and TTS credentials into KrillinAI config', () => {
    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'volcengine';
    config.transcription.volcengine.appId = 'asr-app';
    config.transcription.volcengine.accessToken = 'asr-token';
    config.tts.provider = 'volcengine';
    config.tts.volcengine.appId = 'tts-app';
    config.tts.volcengine.accessToken = 'tts-token';

    const value = parse(createKrillinConfigToml(config)) as {
      transcribe: { provider: string; volcengine: Record<string, string> };
      tts: { provider: string; volcengine: Record<string, string> };
    };

    expect(value.transcribe).toMatchObject({
      provider: 'volcengine',
      volcengine: {
        app_id: 'asr-app',
        access_token: 'asr-token',
        resource_id: 'volc.seedasr.auc'
      }
    });
    expect(value.tts).toMatchObject({
      provider: 'volcengine',
      volcengine: {
        app_id: 'tts-app',
        access_token: 'tts-token',
        // Assert the bridge copies whatever cluster/voice the service config
        // holds, instead of pinning a literal that goes stale on every TTS
        // catalogue migration (this pair was `volcano_tts`/`BV001_streaming`
        // before the Doubao 2.0 move).
        cluster: config.tts.volcengine.model,
        default_voice_id: config.tts.volcengine.defaultVoiceId
      }
    });
    // And the shipped defaults really are the Doubao 2.0 pair from the protocol,
    // so a drift between the two is caught here rather than in production.
    expect(config.tts.volcengine.model).toBe(defaultVolcengineTtsCluster);
    expect(config.tts.volcengine.defaultVoiceId).toBe(defaultVolcengineTtsVoiceId);
  });

  it('recovers only the known Windows ASS drive-letter failure with the auto-video relative-path command', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-windows-ass-'));
    const resourceRoot = join(tempDir, 'runtime');
    const workdir = join(tempDir, 'jobs', 'job-1', 'render-run');
    const source = join(tempDir, 'jobs', 'job-1', 'clean.mp4');
    const ffmpeg = join(resourceRoot, 'bin', 'ffmpeg.exe');
    mkdirSync(dirname(ffmpeg), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(ffmpeg, 'fixture-ffmpeg');
    writeFileSync(source, 'fixture-video');
    writeFileSync(join(workdir, 'formatted_horizontal_bilingual.ass'), 'fixture-ass');
    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: 'win32',
      arch: 'x64',
      resources: [{
        path: relative(resourceRoot, ffmpeg).replaceAll('\\', '/'),
        sha256: 'f'.repeat(64),
        kind: 'executable'
      }]
    };
    const runProcess = vi.fn(async (input: { args: string[] }) => {
      writeFileSync(input.args.at(-1)!, 'recovered-video');
    });
    const progress: Array<Record<string, unknown>> = [];
    const knownFailure = new KrillinCliError(
      'render_video_failed',
      '[Parsed_ass_0] Unable to parse option value "/project/formatted_horizontal_bilingual.ass" as image size\n'
        + "Error applying option 'original_size' to filter 'ass': Invalid argument"
    );

    const recovered = await recoverWindowsHorizontalAssRender({
      platform: 'win32',
      resourceRoot,
      manifest,
      stageId: 'bilingual-render',
      workdir,
      artifacts: [{ id: 'clean', kind: 'source_video', path: source }],
      signal: new AbortController().signal,
      error: knownFailure,
      reportProgress(value) { progress.push(value); },
      runProcess
    });

    const invocation = runProcess.mock.calls[0]![0];
    const filterIndex = invocation.args.indexOf('-vf');
    expect(invocation).toMatchObject({ executable: ffmpeg, cwd: workdir });
    expect(invocation.args[filterIndex + 1]).toBe('ass=formatted_horizontal_bilingual.ass');
    expect(invocation.args).toEqual(expect.arrayContaining([
      '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264',
      '-preset', 'medium', '-crf', '23', '-c:a', 'aac', '-b:a', '128k'
    ]));
    expect(invocation.args.some(value => value.includes('/project/formatted_horizontal_bilingual.ass'))).toBe(false);
    expect(recovered).toMatchObject({
      ok: true,
      outputs: { horizontal_video: join(workdir, 'horizontal_bilingual.mp4') }
    });
    expect(readFileSync(recovered!.outputs!.horizontal_video!, 'utf8')).toBe('recovered-video');
    expect(JSON.parse(readFileSync(join(workdir, 'opencreator-windows-ass-recovery.json'), 'utf8')))
      .toMatchObject({
        reason: 'krillinai-2.1.0-windows-absolute-ass-path',
        assFile: 'formatted_horizontal_bilingual.ass',
        outputVideo: join(workdir, 'horizontal_bilingual.mp4')
      });
    expect(basename(invocation.args.at(-1)!)).toBe('.horizontal_bilingual.opencreator-recovery.mp4');
    expect(progress).toEqual([expect.objectContaining({ phase: 'rendering_subtitles', percent: 95 })]);

    runProcess.mockClear();
    await expect(recoverWindowsHorizontalAssRender({
      platform: 'win32',
      resourceRoot,
      manifest,
      stageId: 'bilingual-render',
      workdir,
      artifacts: [{ id: 'clean', kind: 'source_video', path: source }],
      signal: new AbortController().signal,
      error: new KrillinCliError('render_video_failed', 'unrelated render failure'),
      reportProgress() {},
      runProcess
    })).resolves.toBeUndefined();
    expect(runProcess).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform === 'win32').each(['manual', 'official-flash', 'official-other'])('writes private config, invokes the CLI, and enables Flash failover only for another official model (%s)', async mode => {
    const official = mode !== 'manual';
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-cli-'));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job-1', 'stage-run-1');
    const source = join(jobsRoot, 'job-1', 'imports', 'source.mp4');
    const cli = join(resourceRoot, 'bin', process.platform === 'win32' ? 'krillinai-cli.exe' : 'krillinai-cli');
    const ffmpeg = join(resourceRoot, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    const ytDlp = join(tempDir, "managed yt'dlp");
    const cookieFile = join(tempDir, "YouTube cookie's.txt");
    const whisperKit = join(
      dependencyRoot,
      'bin',
      process.platform === 'win32' ? 'whisperkit-cli.exe' : 'whisperkit-cli'
    );
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(dirname(whisperKit), { recursive: true });
    mkdirSync(dirname(source), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(source, 'fixture-video');
    writeFileSync(cookieFile, '# Netscape HTTP Cookie File\n', { mode: 0o600 });
    writeFileSync(cli, `#!${process.execPath}\n${FAKE_CLI}`);
    writeFileSync(ffmpeg, 'fixture-ffmpeg');
    writeFileSync(
      ytDlp,
      "process.stdout.write('2026.08.31.120000\\n');\n",
      { mode: 0o600 }
    );
    writeFileSync(whisperKit, 'fixture-whisperkit');
    if (process.platform !== 'win32') chmodSync(cli, 0o755);

    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [{
        path: relative(resourceRoot, cli).replaceAll('\\', '/'),
        sha256: 'a'.repeat(64),
        kind: 'executable'
      }]
    };
    const manual = createDefaultCreatorServicesConfig();
    const flashName = 'deepseek-v4.1-flash';
    const flashId = gatewayPublicModelId(`88api/${flashName}`);
    const modelName = mode === 'official-other' ? 'gpt-6-luna' : flashName;
    const textModel = `88api/${modelName}`;
    const officialSource = createGatewayCreatorSource({
      account: {
        peekState: () => ({ source: 'gateway', authState: 'signed_in', activationState: 'ready', activationError: null, models: [],
          account: { id: 'test-user', email: 'test@example.test', verified: true }, bindingVersion: 'test-binding' }),
        modelCredentials: async () => ({ accountId: 'test-user', transport: 'gateway', modelKey: 'test-token', keyVersion: '1', bindingVersion: 'test-binding',
          baseUrl: 'https://gateway.example/v1', defaults: { text: textModel, transcription: 'test-asr' },
          models: [{ id: gatewayPublicModelId(textModel), name: modelName, modality: 'text', capabilities: ['chat'], textOptions: { maxOutputTokens: 4096 } },
            ...(mode === 'official-other' ? [{ id: flashId, name: flashName, modality: 'text' as const, capabilities: ['chat'] }] : [])] })
      },
      manual: { read: async () => manual, write: async value => value, reset: async () => manual },
      getLocalOrigin: () => 'http://127.0.0.1:39999'
    });
    const config = official ? await officialSource.store.read() : manual;
    config.llm.apiKey = 'llm-test-secret';
    config.transcription.provider = 'whisperkit';
    config.transcription.openai.apiKey = 'transcription-test-secret';
    const progress: Array<Record<string, unknown>> = [];
    const stage = {
      stageRun: {
        id: 'stage-run-1',
        stageId: 'subtitle',
        progress: {}
      },
      job: {
        id: 'job-1',
        templateId: 'video-translation',
        state: {}
      },
      inputArtifacts: [],
      workdir,
      signal: new AbortController().signal,
      reportProgress(value: Record<string, unknown>) {
        progress.push(value);
      }
    } as unknown as CreatorExecutorInput;

    const artifacts = await runKrillinCli({
      resourceRoot,
      jobsRoot,
      dependencyRoot,
      manifest,
      stage,
      config,
      artifacts: [{ id: 'source-1', kind: 'source_video', path: source }],
      options: {
        originLanguage: 'en',
        targetLanguage: 'zh_cn',
        captionSource: 'any',
        bilingualTop: false
      },
      ytDlpRuntime: {
        version: '2026.08.31.120000',
        executable: process.execPath,
        prefixArgs: [ytDlp, '--cookies', cookieFile],
        env: { SSL_CERT_FILE: '/tmp/opencreator-cacert.pem' },
        script: ytDlp
      }
    });

    expect(artifacts.map(artifact => artifact.kind)).toEqual([
      'source_video',
      'source_subtitle',
      'target_subtitle',
      'bilingual_subtitle',
      'vertical_subtitle'
    ]);
    expect(artifacts.find(artifact => artifact.kind === 'target_subtitle')?.metadata).toMatchObject({
      translationStatus: 'complete', translationFailedCount: 0, translationFailures: []
    });
    expect(artifacts.find(artifact => artifact.kind === 'source_subtitle')?.metadata).toBeUndefined();
    expect(JSON.parse(readFileSync(join(workdir, 'observed-args.json'), 'utf8'))).toEqual(expect.arrayContaining([
      'subtitle',
      '--prepare-video',
      `local:${source}`,
      '--origin-lang',
      'en',
      '--target-lang',
      'zh_cn',
      '--bilingual-top=false'
    ]));
    expect(readFileSync(join(workdir, 'observed-config.toml'), 'utf8')).toContain('transcription-test-secret');
    const observed = parse(readFileSync(join(workdir, 'observed-config.toml'), 'utf8')) as { llm: Record<string, unknown> };
    expect(observed.llm).not.toHaveProperty('max_output_tokens');
    if (official) expect(observed.llm).toMatchObject({ model: textModel, model_name: modelName });
    else expect(observed.llm).not.toHaveProperty('model_name');
    if (mode === 'official-other') expect(observed).toMatchObject({ llm_fallback: {
      model: flashId, model_name: flashName, api_key: expect.stringMatching(/^oclocal_/),
      base_url: 'http://127.0.0.1:39999/internal/krillin-llm/gateway/v1'
    } });
    else expect(observed).not.toHaveProperty('llm_fallback');
    expect(JSON.parse(readFileSync(join(workdir, 'observed-dependencies.json'), 'utf8'))).toEqual({
      resourceRoot: join(workdir, '.krillin-cli'),
      offline: '1',
      bin: join(realpathSync(workdir), '.krillin-cli', 'bin'),
      models: realpathSync(join(dependencyRoot, 'models')),
      ffmpeg: realpathSync(ffmpeg),
      whisperKit: realpathSync(whisperKit),
      ytDlp: join(realpathSync(workdir), '.krillin-cli', 'bin', 'yt-dlp'),
      ytDlpMode: 0o700,
      ytDlpVersion: '2026.08.31.120000',
      ytDlpPrefixArgs: [ytDlp, '--cookies', cookieFile]
    });
    expect(existsSync(join(workdir, '.krillin-cli'))).toBe(false);
    expect(existsSync(join(dependencyRoot, 'bin', '.yt-dlp-last-check'))).toBe(true);
    expect(existsSync(join(dependencyRoot, 'models'))).toBe(true);
    expect(progress).toContainEqual(expect.objectContaining({
      phase: 'fallback_to_transcription',
      providerStatus: 'running',
      message: 'Platform captions could not be processed. Switching to audio transcription.'
    }));
    const runningPercents = progress
      .filter(value => value.providerStatus === 'running' && typeof value.percent === 'number')
      .map(value => value.percent as number);
    expect(runningPercents).toEqual([...runningPercents].sort((left, right) => left - right));
    expect(progress.at(-1)).toMatchObject({
      krillinMode: 'cli',
      providerStatus: 'succeeded',
      percent: 100
    });
    for (const completed of [0, 3]) {
      expect(progress).toContainEqual(expect.objectContaining({
        phase: 'translating_subtitles', completed, total: 6,
        krillinEventPayload: expect.objectContaining({ completed, total: 6 })
      }));
    }
  });

  it.skipIf(process.platform === 'win32')('overrides the configured TTS provider and model from the job snapshot', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-cli-tts-'));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job-tts', 'stage-run-tts');
    const subtitle = join(jobsRoot, 'job-tts', 'artifacts', 'target.srt');
    const sourceSubtitle = join(jobsRoot, 'job-tts', 'artifacts', 'source.srt');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(dirname(subtitle), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(subtitle, '1\n00:00:00,000 --> 00:00:01,000\n你好\n');
    writeFileSync(sourceSubtitle, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
    writeFileSync(cli, `#!${process.execPath}\n${FAKE_CLI}`);
    chmodSync(cli, 0o755);

    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [{
        path: relative(resourceRoot, cli).replaceAll('\\', '/'),
        sha256: 'b'.repeat(64),
        kind: 'executable'
      }]
    };
    const config = createDefaultCreatorServicesConfig();
    config.tts.provider = 'openai';
    config.tts.openai.model = 'gpt-4o-mini-tts';
    config.tts.aliyun.apiKey = 'dashscope-key';
    const progress: Array<Record<string, unknown>> = [];
    const stage = {
      stageRun: {
        id: 'stage-run-tts',
        stageId: 'tts',
        progress: {}
      },
      job: {
        id: 'job-tts',
        state: {}
      },
      inputArtifacts: [],
      workdir,
      signal: new AbortController().signal,
      reportProgress(value: Record<string, unknown>) {
        progress.push(value);
      }
    } as unknown as CreatorExecutorInput;

    const artifacts = await runKrillinCli({
      resourceRoot,
      jobsRoot,
      dependencyRoot,
      manifest,
      stage,
      config,
      artifacts: [
        { id: 'subtitle-1', kind: 'target_subtitle', path: subtitle },
        { id: 'source-1', kind: 'source_subtitle', path: sourceSubtitle }
      ],
      options: {
        ttsProvider: 'aliyun',
        ttsModel: 'qwen3-tts-instruct-flash',
        voiceCode: 'Cherry'
      }
    });

    expect(artifacts.map(artifact => artifact.kind)).toEqual([
      'source_subtitle', 'target_subtitle', 'bilingual_subtitle', 'dubbed_audio'
    ]);
    expect(readFileSync(sourceSubtitle, 'utf8')).toContain('Hello');
    expect(readFileSync(subtitle, 'utf8')).toContain('你好');
    expect(readFileSync(join(workdir, 'origin_language_srt.srt'), 'utf8')).toContain('Hello');
    expect(readFileSync(join(workdir, 'target_language_srt.srt'), 'utf8')).toContain('配音文案');
    expect(readFileSync(join(workdir, 'bilingual_srt.srt'), 'utf8')).toContain('配音文案\nHello');
    expect(progress).toContainEqual(expect.objectContaining({ phase: 'generating_voice', percent: 48, completed: 4, total: 10, message: '已生成配音 4/10 段' }));
    expect(JSON.parse(readFileSync(join(workdir, 'observed-args.json'), 'utf8'))).toEqual([
      'tts',
      '--workdir',
      workdir,
      '--task-id',
      'stage-run-tts',
      '--input-srt',
      join(workdir, 'target_language_srt.srt'),
      '--line-mode',
      'target-only',
      '--voice',
      'Cherry'
    ]);
    const observed = parse(readFileSync(join(workdir, 'observed-config.toml'), 'utf8')) as {
      tts: {
        provider: string;
        openai: { model: string };
        aliyun: { api_key: string; model: string };
      };
    };
    expect(observed.tts).toMatchObject({
      provider: 'aliyun',
      openai: { model: 'gpt-4o-mini-tts' },
      aliyun: {
        api_key: 'dashscope-key',
        model: 'qwen3-tts-instruct-flash'
      }
    });

    progress.length = 0;
    const failure = await runKrillinCli({
      resourceRoot,
      jobsRoot,
      dependencyRoot,
      manifest,
      stage,
      config,
      artifacts: [{ id: 'subtitle-1', kind: 'target_subtitle', path: subtitle }],
      options: {
        ttsProvider: 'aliyun',
        ttsModel: 'qwen3-tts-instruct-flash',
        voiceCode: 'FAIL'
      }
    }).then(() => undefined, error => error);
    expect(failure).toMatchObject({
      code: 'generate_speech_failed',
      message: 'fixture TTS failed'
    });
    expect(failureDiagnosticFromError(failure, 'krillinai.tts')).toMatchObject({
      operation: 'krillinai.tts', process: { tool: 'krillinai', exit_code: 1 }
    });
    expect(progress).toEqual([
      {
        krillinMode: 'cli',
        providerStatus: 'running',
        percent: 5
      },
      {
        krillinMode: 'cli',
        providerStatus: 'running',
        percent: 64,
        phase: 'generating_voice',
        message: 'generating',
        krillinEventPayload: {
          percent: 64,
          phase: 'generating_voice',
          message: 'generating'
        }
      },
      {
        krillinMode: 'cli',
        providerStatus: 'failed',
        phase: 'failed',
        krillinEventPayload: {
          phase: 'failed',
          message: 'fixture TTS failed'
        }
      }
    ]);
  });

  it.skipIf(process.platform === 'win32').each(['top', 'bottom'])('preserves bilingual document text and subtitle selection with translation on %s', async subtitlePosition => {
    tempDir = mkdtempSync(join(tmpdir(), 'creator-krillin-cli-render-'));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    const source = join(jobsRoot, 'job-render', 'artifacts', 'source.mp4');
    const target = join(jobsRoot, 'job-render', 'artifacts', 'target.srt');
    const original = join(jobsRoot, 'job-render', 'artifacts', 'original.srt');
    const bilingual = join(jobsRoot, 'job-render', 'artifacts', 'bilingual.srt');
    const vertical = join(jobsRoot, 'job-render', 'artifacts', 'vertical.srt');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(dirname(source), { recursive: true });
    writeFileSync(cli, `#!${process.execPath}\n${FAKE_CLI}`);
    writeFileSync(source, 'fixture-video');
    writeFileSync(target, '1\n00:00:00,000 --> 00:00:01,000\n目标字幕\n');
    writeFileSync(original, '1\n00:00:00,000 --> 00:00:01,000\nSource subtitle\n');
    writeFileSync(bilingual, '1\n00:00:00,000 --> 00:00:01,000\n目标字幕\nSource subtitle\n');
    writeFileSync(vertical, '1\n00:00:00,000 --> 00:00:01,000\n竖屏短字幕\n');
    chmodSync(cli, 0o755);

    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [{
        path: relative(resourceRoot, cli).replaceAll('\\', '/'),
        sha256: 'c'.repeat(64),
        kind: 'executable'
      }]
    };
    const config = createDefaultCreatorServicesConfig();
    const artifacts = [
      { id: 'source-1', kind: 'source_video', path: source },
      { id: 'original-1', kind: 'source_subtitle', path: original },
      { id: 'vertical-1', kind: 'vertical_subtitle', path: vertical },
      { id: 'target-1', kind: 'target_subtitle', path: target },
      { id: 'bilingual-1', kind: 'bilingual_subtitle', path: bilingual }
    ];
    const run = async (
      stageId: 'render-horizontal' | 'render-vertical',
      stageRunId: string,
      inputs = artifacts,
      dubbed = false
    ) => {
      const workdir = join(jobsRoot, 'job-render', stageRunId);
      mkdirSync(workdir, { recursive: true });
      const stage = {
        stageRun: {
          id: stageRunId,
          stageId,
          progress: {}
        },
        job: {
          id: 'job-render',
          state: {}
        },
        inputArtifacts: inputs.map(artifact => ({ ...artifact, metadata: {
          cues: artifact.kind === 'target_subtitle' || artifact.kind === 'source_subtitle' || artifact.kind === 'vertical_subtitle'
            ? [{ start: '00:00:00,000', end: '00:00:01,000', text: artifact.kind === 'target_subtitle'
              ? '目标字幕' : artifact.kind === 'source_subtitle' ? 'Source subtitle' : '竖屏短字幕' }]
            : []
        } })),
        workdir,
        signal: new AbortController().signal,
        reportProgress() {}
      } as unknown as CreatorExecutorInput;
      await runKrillinCli({
        resourceRoot,
        jobsRoot,
        dependencyRoot,
        manifest,
        stage,
        config,
        artifacts: inputs,
        options: { bilingual: true, bilingualTop: subtitlePosition === 'top', dubbed }
      });
      return JSON.parse(readFileSync(join(workdir, 'observed-args.json'), 'utf8')) as string[];
    };
    const selectedSubtitle = (args: string[]) => args[args.indexOf('--subtitle') + 1];

    expect(selectedSubtitle(await run('render-vertical', 'stage-run-vertical'))).toBe(vertical);
    expect(selectedSubtitle(await run(
      'render-vertical',
      'stage-run-vertical-fallback',
      artifacts.filter(artifact => artifact.kind !== 'vertical_subtitle')
    ))).toBe(bilingual);
    expect(selectedSubtitle(await run('render-horizontal', 'stage-run-horizontal'))).toBe(bilingual);
    const dubbedVideo = join(jobsRoot, 'job-render', 'artifacts', 'dubbed.mp4');
    writeFileSync(dubbedVideo, 'fixture-dubbed-video');
    expect(selectedSubtitle(await run('render-vertical', 'stage-run-dubbed-vertical', [
      ...artifacts,
      { id: 'dubbed-1', kind: 'dubbed_video', path: dubbedVideo }
    ], true))).toBe(bilingual);
    expect(JSON.parse(readFileSync(join(jobsRoot, 'job-render', 'stage-run-dubbed-vertical', 'observed-subtitle-document.json'), 'utf8')))
      .toMatchObject({ cues: [{ startMs: 0, endMs: 1000, text: '目标字幕', sourceText: 'Source subtitle' }] });
    for (const stageRunId of ['stage-run-horizontal', 'stage-run-vertical-fallback']) {
      expect(JSON.parse(readFileSync(join(jobsRoot, 'job-render', stageRunId, 'observed-subtitle-document.json'), 'utf8')))
        .toMatchObject({ bilingual: true, subtitlePosition, cues: [{ startMs: 0, endMs: 1000, text: '目标字幕', sourceText: 'Source subtitle' }] });
    }
  });

  it.skipIf(process.platform === 'win32')('drains split multibyte UTF-8 response after 99% progress frame on close and succeeds', async () => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'creator-krillin-utf8-close-')));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job-utf8', '横屏成片');
    const source = join(jobsRoot, 'job-utf8', 'imports', 'source.mp4');
    const subtitle = join(jobsRoot, 'job-utf8', 'imports', 'target.srt');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(dirname(source), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(source, 'fixture-video');
    writeFileSync(subtitle, '1\n00:00:00,000 --> 00:00:01,000\n你好\n');
    const script = [
      `#!${process.execPath}`,
      "const { writeFileSync } = require('node:fs');",
      "const { join } = require('node:path');",
      'const args = process.argv.slice(2);',
      "const workdir = args[args.indexOf('--workdir') + 1];",
      "const output = join(workdir, '横屏成片-测试.mp4');",
      "writeFileSync(output, 'video');",
      "process.stdout.write(JSON.stringify({ type: 'progress', phase: 'collecting_outputs', percent: 99, message: 'done' }) + '\\n');",
      "const payload = Buffer.from(JSON.stringify({ ok: true, stage: 'render-horizontal', outputs: { horizontal_video: output } }) + '\\n', 'utf8');",
      "const marker = Buffer.from('横', 'utf8');",
      'const splitAt = payload.indexOf(marker) + 1;',
      'process.stdout.write(payload.subarray(0, splitAt), () => {',
      '  setTimeout(() => {',
      '    process.stdout.write(payload.subarray(splitAt));',
      '    process.exit(0);',
      '  }, 20);',
      '});'
    ].join('\n') + '\n';
    writeFileSync(cli, script, { mode: 0o755 });
    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [{ path: 'bin/krillinai-cli', sha256: 'a'.repeat(64), kind: 'executable' }]
    };
    const progressEvents: Array<Record<string, unknown>> = [];
    const stage = {
      stageRun: { id: 'render-utf8', stageId: 'render-horizontal', progress: {} },
      job: { id: 'job-utf8', templateId: 'video-translation', templateVersion: 2, state: {} },
      inputArtifacts: [],
      workdir,
      signal: new AbortController().signal,
      reportProgress(progress: Record<string, unknown>) { progressEvents.push(progress); }
    } as unknown as CreatorExecutorInput;

    const config = createDefaultCreatorServicesConfig();
    config.transcription.provider = 'whisper.cpp';
    // Missing whisper.cpp model directory must NOT fail render-horizontal.
    config.transcription.whisperCpp.model = undefined as never;

    const artifacts = await runKrillinCli({
      resourceRoot,
      jobsRoot,
      dependencyRoot,
      manifest,
      stage,
      config,
      artifacts: [
        { id: 'src', kind: 'source_video', path: source },
        { id: 'sub', kind: 'target_subtitle', path: subtitle }
      ],
      options: { bilingual: false, embedSubtitles: true }
    });

    expect(artifacts).toContainEqual(expect.objectContaining({
      kind: 'horizontal_video',
      relativePath: 'job-utf8/横屏成片/横屏成片-测试.mp4'
    }));
    expect(progressEvents).toContainEqual(expect.objectContaining({ percent: 99 }));
    expect(progressEvents).toContainEqual(expect.objectContaining({ percent: 100 }));
  });

  it.skipIf(process.platform === 'win32')('rejects exit 0 with only 99% progress frame and benign transcriber stderr without misclassifying as transcription config missing', async () => {
    tempDir = realpathSync(mkdtempSync(join(tmpdir(), 'creator-krillin-no-response-')));
    const resourceRoot = join(tempDir, 'runtime');
    const jobsRoot = join(tempDir, 'jobs');
    const dependencyRoot = join(tempDir, 'dependencies');
    const workdir = join(jobsRoot, 'job-missing-resp', 'render-horizontal');
    const source = join(jobsRoot, 'job-missing-resp', 'imports', 'source.mp4');
    const subtitle = join(jobsRoot, 'job-missing-resp', 'imports', 'target.srt');
    const cli = join(resourceRoot, 'bin', 'krillinai-cli');
    mkdirSync(dirname(cli), { recursive: true });
    mkdirSync(dirname(source), { recursive: true });
    mkdirSync(workdir, { recursive: true });
    writeFileSync(source, 'fixture-video');
    writeFileSync(subtitle, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
    const script = [
      `#!${process.execPath}`,
      `process.stderr.write('2026-12-31T11:48:59Z\\tINFO\\tservice/init.go:68\\t当前选择的转录源： \\t{"transcriber": "openai"}\\n');`,
      "process.stdout.write(JSON.stringify({ type: 'progress', phase: 'collecting_outputs', percent: 99, message: '视频编码完成，正在整理输出文件' }) + '\\n');",
      'process.exit(0);'
    ].join('\n') + '\n';
    writeFileSync(cli, script, { mode: 0o755 });
    const manifest: KrillinRuntimeManifest = {
      version: 1,
      platform: process.platform,
      arch: process.arch,
      resources: [{ path: 'bin/krillinai-cli', sha256: 'a'.repeat(64), kind: 'executable' }]
    };
    const stage = {
      stageRun: { id: 'render-missing', stageId: 'render-horizontal', progress: {} },
      job: { id: 'job-missing-resp', templateId: 'video-translation', templateVersion: 2, state: {} },
      inputArtifacts: [],
      workdir,
      signal: new AbortController().signal,
      reportProgress() {}
    } as unknown as CreatorExecutorInput;

    let caught: unknown;
    try {
      await runKrillinCli({
        resourceRoot,
        jobsRoot,
        dependencyRoot,
        manifest,
        stage,
        config: createDefaultCreatorServicesConfig(),
        artifacts: [
          { id: 'src', kind: 'source_video', path: source },
          { id: 'sub', kind: 'target_subtitle', path: subtitle }
        ],
        options: { bilingual: false, embedSubtitles: true }
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(KrillinCliError);
    const cliError = caught as KrillinCliError;
    expect(cliError.code).toBe('krillin_cli_failed');
    expect(cliError.message).toMatch(/without emitting a structured JSON response/i);
    expect(cliError.message).not.toContain('transcriber');
    const { normalizeKrillinFailure } = await import('../../src/creator/krillin/adapter.js');
    expect(normalizeKrillinFailure({
      code: cliError.code,
      kind: cliError.kind,
      message: cliError.message,
      stageType: 'render-horizontal'
    } as never).code).toBe('krillin_cli_failed');
  });
});

const FAKE_CLI = String.raw`
const { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const args = process.argv.slice(2);
const workdir = args[args.indexOf('--workdir') + 1];
mkdirSync(workdir, { recursive: true });
writeFileSync(join(workdir, 'observed-args.json'), JSON.stringify(args));
if (args.includes('--subtitle-document')) {
  writeFileSync(join(workdir, 'observed-subtitle-document.json'), readFileSync(args[args.indexOf('--subtitle-document') + 1]));
}
writeFileSync(
  join(workdir, 'observed-config.toml'),
  readFileSync(join(process.cwd(), 'config', 'config.toml'))
);
const voiceIndex = args.indexOf('--voice');
if (args[0] === 'tts') writeFileSync(join(workdir, 'observed-dubbing-cache.txt'), process.env.OPENCREATOR_KRILLIN_DUBBING_CACHE || '');
const shouldFail = args[0] === 'tts' && (existsSync(join(workdir, 'fail-dubbing')) || (voiceIndex >= 0 && args[voiceIndex + 1] === 'FAIL'));
if (shouldFail) {
  process.stdout.write(JSON.stringify({
    type: 'progress',
    phase: 'generating_voice',
    percent: 64,
    message: 'generating'
  }) + '\n');
  process.stdout.write(JSON.stringify({
    ok: false,
    stage: 'tts',
    error: {
      code: 'generate_speech_failed',
      message: 'fixture TTS failed',
      retryable: true
    }
  }) + '\n');
  process.exitCode = 1;
  return;
}
let outputs;
if (args[0] === 'tts') {
  process.stdout.write(JSON.stringify({ type: 'progress', phase: 'generating_voice', percent: 48, completed: 4, total: 10, message: '已生成配音 4/10 段' }) + '\n');
  outputs = {
    target_srt: join(workdir, 'target_language_srt.srt'),
    tts_audio: join(workdir, 'dubbed_audio.wav')
  };
  writeFileSync(outputs.target_srt, '1\n00:00:00,000 --> 00:00:01,000\n配音文案\n');
  const originSrt = join(workdir, 'origin_language_srt.srt');
  if (existsSync(originSrt)) {
    outputs.origin_srt = originSrt;
    outputs.bilingual_srt = join(workdir, 'bilingual_srt.srt');
    writeFileSync(outputs.bilingual_srt, '1\n00:00:00,000 --> 00:00:01,000\n配音文案\nHello\n');
  }
  writeFileSync(outputs.tts_audio, 'audio');
} else if (args[0] === 'render-horizontal') {
  outputs = {
    horizontal_video: join(workdir, 'horizontal_video.mp4')
  };
  writeFileSync(outputs.horizontal_video, 'video');
} else if (args[0] === 'render-vertical') {
  outputs = {
    vertical_video: join(workdir, 'vertical_video.mp4')
  };
  writeFileSync(outputs.vertical_video, 'video');
} else if (args[0] === 'clip') {
  mkdirSync(join(workdir, 'clips'), { recursive: true });
  const clips = [1, 2].map(number => {
    const file = 'clips/clip-0' + number + '.mp4';
    writeFileSync(join(workdir, file), 'video');
    return { id: 'clip-0' + number, file, start_ms: (number - 1) * 30000,
      end_ms: number * 30000, score: 0.8, selection_reason: {
        text: 'Un exemple illustre le propos.', offset_ms: number === 1 ? 12000 : 30000,
        locale: process.env.OPENCREATOR_CLIP_REASON_LOCALE
      } };
  });
  outputs = { clip_index: join(workdir, 'clips.json') };
  writeFileSync(outputs.clip_index, JSON.stringify({ schema_version: 1,
    caption_source: 'youtube_vtt', requested_count: 2, clips }));
} else {
  process.stdout.write(JSON.stringify({
    type: 'progress',
    phase: 'fallback_to_transcription',
    percent: 25,
    message: 'Platform captions could not be processed. Switching to audio transcription.'
  }) + '\n');
  for (const completed of [0, 3]) {
    process.stdout.write(JSON.stringify({ type: 'progress', phase: 'translating_subtitles', percent: 5 + completed * 15, completed, total: 6 }) + '\n');
  }
  const ytDlpPath = join(
    process.env.KRILLINAI_RESOURCE_ROOT,
    'bin',
    process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
  );
  const ytDlpResult = spawnSync(ytDlpPath, ['--version'], { encoding: 'utf8' });
  if (ytDlpResult.error || ytDlpResult.status !== 0) {
    throw ytDlpResult.error || new Error(ytDlpResult.stderr || 'yt-dlp failed');
  }
  writeFileSync(join(workdir, 'observed-dependencies.json'), JSON.stringify({
    resourceRoot: process.env.KRILLINAI_RESOURCE_ROOT,
    offline: process.env.KRILLINAI_OFFLINE_DEPENDENCIES,
    bin: realpathSync(join(process.cwd(), 'bin')),
    models: realpathSync(join(process.cwd(), 'models')),
    ffmpeg: realpathSync(join(process.env.KRILLINAI_RESOURCE_ROOT, 'bin', 'ffmpeg')),
    whisperKit: realpathSync(join(process.env.KRILLINAI_RESOURCE_ROOT, 'bin', 'whisperkit-cli')),
    ytDlp: realpathSync(ytDlpPath),
    ytDlpMode: statSync(ytDlpPath).mode & 0o777,
    ytDlpVersion: ytDlpResult.stdout.trim(),
    ytDlpPrefixArgs: JSON.parse(process.env.KRILLINAI_YT_DLP_PREFIX_ARGS || '[]')
  }));
  outputs = {
    origin_video: join(workdir, 'origin_video.mp4'),
    origin_srt: join(workdir, 'origin_language_srt.srt'),
    target_srt: join(workdir, 'target_language_srt.srt'),
    bilingual_srt: join(workdir, 'bilingual_srt.srt'),
    short_origin_mixed_srt: join(workdir, 'short_origin_mixed_srt.srt')
  };
  writeFileSync(outputs.origin_video, 'video');
  writeFileSync(outputs.origin_srt, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
  writeFileSync(outputs.target_srt, '1\n00:00:00,000 --> 00:00:01,000\n你好\n');
  writeFileSync(outputs.bilingual_srt, '1\n00:00:00,000 --> 00:00:01,000\n你好\nHello\n');
  writeFileSync(outputs.short_origin_mixed_srt, '1\n00:00:00,000 --> 00:00:01,000\nHello\n');
}
process.stdout.write(JSON.stringify({ ok: true, stage: args[0], outputs }) + '\n');
`;
