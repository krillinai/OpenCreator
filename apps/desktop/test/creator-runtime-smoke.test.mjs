import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyStagedCreatorRuntimeSmoke } from '../scripts/creator-runtime-smoke.mjs';

const tempDirs = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function stageFakeRuntime(cliBody) {
  const root = mkdtempSync(join(tmpdir(), 'oc-smoke-test-'));
  tempDirs.push(root);
  const cliPath = join(root, 'bin', 'krillinai-cli');
  const ffmpegPath = join(root, 'bin', 'ffmpeg');
  mkdirSync(dirname(cliPath), { recursive: true });
  writeFileSync(cliPath, cliBody);
  chmodSync(cliPath, 0o755);
  writeFileSync(ffmpegPath, 'fake-ffmpeg');
  chmodSync(ffmpegPath, 0o755);
  return root;
}

describe('offline staged Creator Runtime smoke check', () => {
  it('passes with only bin/ffmpeg and no bin/yt-dlp or bin/edge-tts', () => {
    const root = stageFakeRuntime(`#!/bin/sh
if [ "$1" = "--help" ]; then
  echo "Commands: speech voices"
  exit 0
fi
if [ "$1" = "speech" ]; then
  if [ "$KRILLINAI_OFFLINE_DEPENDENCIES" != "1" ] || [ -z "$KRILLINAI_RESOURCE_ROOT" ]; then
    echo '{"ok":false,"error":{"code":"env_missing"}}'
    exit 1
  fi
  echo '{"ok":true,"stage":"speech","inputs":{"provider":"edge-tts","mode":"check-deps"}}'
  exit 0
fi
if [ "$1" = "voices" ]; then
  echo '{"ok":true,"stage":"voices","voices":[{"id":"alloy"}]}'
  exit 0
fi
exit 2
`);

    expect(verifyStagedCreatorRuntimeSmoke(root, { platform: 'darwin' })).toEqual({
      ok: true,
      runtimeRoot: root,
      checks: {
        help: true,
        speechProvider: 'edge-tts',
        voicesCount: 1
      }
    });
  });

  it('rejects a staged runtime containing legacy bin/yt-dlp', () => {
    const root = stageFakeRuntime('#!/bin/sh\nexit 0\n');
    writeFileSync(join(root, 'bin', 'yt-dlp'), 'legacy');

    expect(() => verifyStagedCreatorRuntimeSmoke(root, { platform: 'darwin' }))
      .toThrow(/bin\/yt-dlp/);
  });

  it('rejects dependency_not_packaged and edge_tts_binary_missing responses', () => {
    for (const code of ['dependency_not_packaged: bin/yt-dlp', 'edge_tts_binary_missing']) {
      const root = stageFakeRuntime(`#!/bin/sh
if [ "$1" = "--help" ]; then
  echo "Commands: speech voices"
  exit 0
fi
echo '{"ok":false,"error":{"code":"${code}"}}'
`);
      expect(() => verifyStagedCreatorRuntimeSmoke(root, { platform: 'darwin' }))
        .toThrow(/legacy missing dependency error|speech --check-deps/);
    }
  });
});
