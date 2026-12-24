import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyCreatorRuntime } from '../scripts/creator-runtime-contract.mjs';
import { verifyCreatorRuntimeBuild } from '../scripts/creator-runtime-build.mjs';
import { createKrillinBuildFixture, runtimeBuildMetadata } from './helpers/krillinai-build.mjs';
import {
  signDaemonRuntimeBundle,
  signCreatorRuntimeBundle,
  updateManifestHashes
} from '../scripts/sign-creator-runtime-after-pack.mjs';

const temporaryDirectories = [];

afterEach(() => {
  for (const path of temporaryDirectories.splice(0)) {
    rmSync(path, { recursive: true, force: true });
  }
});

describe('Creator Runtime Developer ID signing', () => {
  it('verifies the input, signs binaries and records their final hashes', async () => {
    const fixture = createFixture();
    const verifyRuntime = vi.fn(verifyCreatorRuntime);
    const signBinary = vi.fn(path => {
      writeFileSync(path, Buffer.concat([
        readFileSync(path),
        Buffer.from('-developer-id-signature')
      ]));
    });

    await signCreatorRuntimeBundle({
      electronPlatformName: 'darwin',
      appOutDir: fixture.appOutDir,
      packager: {
        appInfo: { productFilename: 'OpenCreator' },
        codeSigningInfo: {
          value: Promise.resolve({ keychainFile: '/tmp/release.keychain' })
        }
      }
    }, {
      ...fixture.build,
      env: {
        OPENCREATOR_APPLE_TEAM_ID: 'NVRH5R5DJ5',
        OPENCREATOR_DESKTOP_TARGET_ARCH: 'arm64'
      },
      findIdentity: () => (
        'Developer ID Application: Junxi YIN (NVRH5R5DJ5)'
      ),
      findBinaries: () => fixture.binaryPaths,
      signBinary,
      verifyRuntime
    });

    expect(verifyRuntime).toHaveBeenCalledTimes(2);
    expect(signBinary).toHaveBeenCalledTimes(fixture.binaryPaths.length);
    expect(signBinary).toHaveBeenCalledWith(
      fixture.binaryPaths[0],
      'Developer ID Application: Junxi YIN (NVRH5R5DJ5)',
      '/tmp/release.keychain'
    );
    expect(() => verifyCreatorRuntime(
      fixture.runtimeRoot,
      'darwin',
      'arm64'
    )).not.toThrow();
    const manifest = JSON.parse(readFileSync(
      join(fixture.runtimeRoot, 'manifest.json'),
      'utf8'
    ));
    expect(manifest.cliSigning).toEqual({
      unsignedSha256: fixture.build.manifest.binaries['krillinai-cli'].sha256,
      signedSha256: hashFile(fixture.binaryPaths[0])
    });
    expect(() => verifyCreatorRuntimeBuild(fixture.runtimeRoot, 'darwin', 'arm64', {
      ...fixture.build, allowSigned: true
    })).not.toThrow();
    expect(() => verifyCreatorRuntimeBuild(fixture.runtimeRoot, 'darwin', 'arm64', fixture.build)).toThrow('signing record');
    for (const path of fixture.binaryPaths) {
      const relativePath = relative(fixture.runtimeRoot, path)
        .replaceAll('\\', '/');
      const resource = manifest.resources.find(
        candidate => candidate.path === relativePath
      );
      expect(resource.sha256).toBe(hashFile(path));
    }
  });

  it('rejects signed binaries that are absent from the manifest', () => {
    const fixture = createFixture();
    const undeclared = join(fixture.runtimeRoot, 'bin', 'undeclared');
    writeFileSync(undeclared, 'binary');

    expect(() => updateManifestHashes(
      fixture.runtimeRoot,
      [undeclared]
    )).toThrow(/absent from its manifest/i);
  });

  it('grants V8 JIT permissions only to the bundled Node executable', async () => {
    const fixture = createFixture({ javascriptRuntime: true });
    const signBinary = vi.fn();
    await signCreatorRuntimeBundle(createContext(fixture.appOutDir), {
      ...fixture.build,
      env: signingEnv(), findIdentity: () => 'Developer ID Application: Junxi YIN (NVRH5R5DJ5)',
      findBinaries: () => fixture.binaryPaths, signBinary
    });
    for (const call of signBinary.mock.calls) {
      if (call[0] === join(fixture.runtimeRoot, 'bin', 'node')) {
        expect(readFileSync(call[3], 'utf8')).toMatch(/com\.apple\.security\.cs\.allow-jit<\/key>\s*<true\/>/);
      } else {
        expect(call).toHaveLength(3);
      }
    }
  });

  it('signs native dependencies in the packaged Daemon', async () => {
    const root = mkdtempSync(join(tmpdir(), 'opencreator-daemon-signing-'));
    temporaryDirectories.push(root);
    const appOutDir = join(root, 'mac-arm64');
    const daemonRoot = join(
      appOutDir,
      'OpenCreator.app',
      'Contents',
      'Resources',
      'daemon'
    );
    const binaryPaths = [
      join(daemonRoot, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node'),
      join(daemonRoot, 'node_modules', '@img', 'sharp', 'libvips.dylib')
    ];
    for (const path of binaryPaths) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'binary');
    }
    const signBinary = vi.fn();

    await signDaemonRuntimeBundle(createContext(appOutDir), {
      env: signingEnv(),
      findIdentity: () => 'Developer ID Application: Junxi YIN (NVRH5R5DJ5)',
      findBinaries: () => binaryPaths,
      signBinary
    });

    expect(signBinary).toHaveBeenCalledTimes(binaryPaths.length);
    expect(signBinary).toHaveBeenCalledWith(
      binaryPaths[0],
      'Developer ID Application: Junxi YIN (NVRH5R5DJ5)',
      '/tmp/release.keychain'
    );
  });
});

function createContext(appOutDir) {
  return {
    electronPlatformName: 'darwin',
    appOutDir,
    packager: {
      appInfo: { productFilename: 'OpenCreator' },
      codeSigningInfo: {
        value: Promise.resolve({ keychainFile: '/tmp/release.keychain' })
      }
    }
  };
}

function signingEnv() {
  return {
    OPENCREATOR_APPLE_TEAM_ID: 'NVRH5R5DJ5',
    OPENCREATOR_DESKTOP_TARGET_ARCH: 'arm64'
  };
}

function createFixture(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'opencreator-runtime-signing-'));
  temporaryDirectories.push(root);
  const build = createKrillinBuildFixture(root);
  const metadata = runtimeBuildMetadata(build.manifest);
  const appOutDir = join(root, 'mac-arm64');
  const runtimeRoot = join(
    appOutDir,
    'OpenCreator.app',
    'Contents',
    'Resources',
    'creator-runtime',
    'krillinai'
  );
  const portablePython = 'yt-dlp-runtime/python/bin/python3.13';
  const files = {
    'bin/krillinai-cli': 'krillin',
    'bin/ffmpeg': 'ffmpeg',
    'bin/ffprobe': 'ffprobe',
    [portablePython]: 'python3.13',
    'yt-dlp-runtime/yt-dlp': '#!/usr/bin/env python3\n',
    'yt-dlp-runtime/cacert.pem': '-----BEGIN CERTIFICATE-----\n',
    ...(options.javascriptRuntime ? { 'bin/node': 'node' } : {}),
    'build-record.json': JSON.stringify({ version: 1, ...metadata }),
    'subtitle-style.json': '{"version":1}'
  };
  for (const [relativePath, contents] of Object.entries(files)) {
    const path = join(runtimeRoot, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  const resources = Object.keys(files).map(path => ({
    path,
    sha256: hashFile(join(runtimeRoot, path)),
    kind: path.startsWith('bin/') || path === portablePython ? 'executable' : 'asset'
  }));
  const manifest = {
    version: 1,
    runtimeMode: 'cli',
    cliVersion: 'test',
    sourceCommit: 'test',
    sourceSha256: 'b'.repeat(64),
    ...metadata,
    integrationPatchSha256: 'a'.repeat(64),
    platform: 'darwin',
    arch: 'arm64',
    ytDlp: {
      mode: 'python',
      version: 'test',
      pythonVersion: '3.13.3',
      executable: portablePython,
      script: 'yt-dlp-runtime/yt-dlp',
      certificateBundle: 'yt-dlp-runtime/cacert.pem',
      ...(options.javascriptRuntime ? { javascriptRuntime: {
        name: 'node', version: '22.23.2', executable: 'bin/node'
      } } : {})
    },
    resources
  };
  writeFileSync(
    join(runtimeRoot, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  return {
    build,
    appOutDir,
    runtimeRoot,
    binaryPaths: [
      join(runtimeRoot, 'bin', 'krillinai-cli'),
      join(runtimeRoot, 'bin', 'ffmpeg'),
      join(runtimeRoot, 'bin', 'ffprobe'),
      join(runtimeRoot, 'yt-dlp-runtime', 'python', 'bin', 'python3.13'),
      ...(options.javascriptRuntime ? [join(runtimeRoot, 'bin', 'node')] : [])
    ]
  };
}

function hashFile(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
