import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { creatorRuntimeReleases } from '../scripts/creator-runtime-releases.mjs';

test('Linux x64 release accepts the version reported by the pinned media binaries', () => {
  const release = creatorRuntimeReleases()['linux-x64'];
  for (const name of ['ffmpeg', 'ffprobe']) {
    assert.match(`${name} version 7.0.2-static https://johnvansickle.com/ffmpeg/`, release[name].expected);
    assert.equal(release[name].version, '7.0.2');
  }
});

test('Linux package names its executable as the package verifier expects', () => {
  const config = readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8');
  assert.match(config, /^linux:\s*\n(?:  [^\n]*\n)*?  executableName: opencreator\s*$/m);
});
