import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const cwd = join(root, '../../runtime/krillinai');
const output = join(root, 'dist-web');
const temp = mkdtempSync(join(tmpdir(), 'subtitle-'));
const asset = (name, bytes, ext) => {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  return `assets/${name}-${hash}.${ext}`;
};

try {
  const file = join(temp, 'subtitle.wasm');
  const sdk = execFileSync('go', ['env', 'GOROOT'], { cwd, encoding: 'utf8' }).trim();
  execFileSync('go', ['build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-o', file, './cmd/web-subtitle-wasm'], {
    cwd, stdio: 'inherit', env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' }
  });
  const wasm = readFileSync(file);
  const runtime = readFileSync(join(sdk, 'lib/wasm/wasm_exec.js'));
  const subtitle = { wasm: asset('krillin-subtitle', wasm, 'wasm'), runtime: asset('wasm-exec', runtime, 'js') };
  process.env.VITE_APP_TARGET = 'web';
  process.env.VITE_SUBTITLE_WASM = subtitle.wasm;
  process.env.VITE_SUBTITLE_EXEC = subtitle.runtime;
  await build({ root, base: '/app/', build: { outDir: output } });
  copyFileSync(join(root, 'src/web/assets/fonts/OFL.txt'), join(output, 'assets/OFL.txt'));
  writeFileSync(join(output, subtitle.wasm), wasm);
  writeFileSync(join(output, subtitle.runtime), runtime);
  const path = join(output, 'web-build-manifest.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, `${JSON.stringify({ ...manifest, subtitle }, null, 2)}\n`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
