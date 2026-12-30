import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function verifyStagedCreatorRuntimeSmoke(runtimeRoot, options = {}) {
  const platform = options.platform ?? process.platform;
  const suffix = platform === 'win32' ? '.exe' : '';
  const cliPath = options.cliPath ?? join(runtimeRoot, 'bin', `krillinai-cli${suffix}`);
  if (!existsSync(cliPath)) {
    throw new Error(`KrillinAI CLI is missing for offline smoke check: ${cliPath}`);
  }
  for (const forbidden of ['bin/yt-dlp', 'bin/yt-dlp.exe', 'bin/edge-tts', 'bin/edge-tts.exe']) {
    const candidate = join(runtimeRoot, forbidden);
    if (existsSync(candidate)) {
      throw new Error(`Staged Creator Runtime must not contain legacy binary: ${forbidden}`);
    }
  }

  const tempHome = mkdtempSync(join(tmpdir(), 'oc-runtime-smoke-home-'));
  const tempCwd = mkdtempSync(join(tmpdir(), 'oc-runtime-smoke-cwd-'));
  const tempTmp = mkdtempSync(join(tmpdir(), 'oc-runtime-smoke-tmp-'));
  const env = buildOfflineSmokeEnv(runtimeRoot, tempHome, tempTmp, platform);
  const timeoutMs = options.timeoutMs ?? 20_000;
  const run = options.execFileSync ?? execFileSync;

  try {
    const helpOutput = runCli(run, cliPath, ['--help'], tempCwd, env, timeoutMs);
    if (!/\bspeech\b/.test(helpOutput) || !/\bvoices\b/.test(helpOutput)) {
      throw new Error(`krillinai-cli --help did not list speech and voices: ${helpOutput}`);
    }

    const speechOutput = runCli(
      run,
      cliPath,
      ['speech', '--provider', 'edge-tts', '--check-deps'],
      tempCwd,
      env,
      timeoutMs
    );
    assertNoLegacyDependencyError(speechOutput, 'speech --check-deps');
    const speechResult = parseSmokeJson(speechOutput, 'speech --check-deps');
    if (speechResult?.ok !== true) {
      throw new Error(`krillinai-cli speech --check-deps failed: ${speechOutput}`);
    }

    const voicesOutput = runCli(
      run,
      cliPath,
      ['voices', '--provider', 'openai'],
      tempCwd,
      env,
      timeoutMs
    );
    assertNoLegacyDependencyError(voicesOutput, 'voices --provider openai');
    const voicesResult = parseSmokeJson(voicesOutput, 'voices --provider openai');
    if (
      voicesResult?.ok !== true
      || !Array.isArray(voicesResult.voices)
      || voicesResult.voices.length === 0
    ) {
      throw new Error(`krillinai-cli voices --provider openai returned invalid catalog: ${voicesOutput}`);
    }

    return {
      ok: true,
      runtimeRoot,
      checks: {
        help: true,
        speechProvider: speechResult.inputs?.provider ?? 'edge-tts',
        voicesCount: voicesResult.voices.length
      }
    };
  } finally {
    rmSync(tempHome, { recursive: true, force: true });
    rmSync(tempCwd, { recursive: true, force: true });
    rmSync(tempTmp, { recursive: true, force: true });
  }
}

function buildOfflineSmokeEnv(runtimeRoot, tempHome, tempTmp, platform) {
  if (platform === 'win32') {
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    return {
      SystemRoot: systemRoot,
      WINDIR: systemRoot,
      PATH: `${systemRoot}\\System32`,
      USERPROFILE: tempHome,
      LOCALAPPDATA: tempHome,
      TEMP: tempTmp,
      TMP: tempTmp,
      KRILLINAI_OFFLINE_DEPENDENCIES: '1',
      KRILLINAI_RESOURCE_ROOT: runtimeRoot
    };
  }
  return {
    HOME: tempHome,
    TMPDIR: tempTmp,
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    KRILLINAI_OFFLINE_DEPENDENCIES: '1',
    KRILLINAI_RESOURCE_ROOT: runtimeRoot
  };
}

function runCli(run, cliPath, args, cwd, env, timeoutMs) {
  try {
    return String(run(cliPath, args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
      windowsHide: true
    })).trim();
  } catch (error) {
    const stdout = error && typeof error === 'object' && 'stdout' in error ? String(error.stdout ?? '') : '';
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr ?? '') : '';
    const detail = [stdout, stderr, error instanceof Error ? error.message : String(error)]
      .filter(Boolean)
      .join('\n')
      .trim()
      .slice(-2_000);
    throw new Error(`Offline krillinai-cli smoke failed (${args.join(' ')}): ${detail}`);
  }
}

function assertNoLegacyDependencyError(output, label) {
  if (/dependency_not_packaged|bin\/yt-dlp|edge_tts_binary_missing/i.test(output)) {
    throw new Error(`Offline krillinai-cli ${label} hit legacy missing dependency error: ${output}`);
  }
}

function parseSmokeJson(output, label) {
  const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const lastLine = lines.at(-1) ?? '';
  try {
    return JSON.parse(lastLine);
  } catch {
    throw new Error(`Offline krillinai-cli ${label} returned invalid JSON: ${output}`);
  }
}
