import assert from 'node:assert/strict';
import { test } from 'vitest';
import { creatorRuntimeReleases } from '../scripts/creator-runtime-releases.mjs';

test('Linux x64 release accepts the version reported by the pinned media binaries', () => {
  const release = creatorRuntimeReleases()['linux-x64'];
  for (const name of ['ffmpeg', 'ffprobe']) {
    assert.match(`${name} version 7.0.2-static https://johnvansickle.com/ffmpeg/`, release[name].expected);
    assert.equal(release[name].version, '7.0.2');
  }
});
