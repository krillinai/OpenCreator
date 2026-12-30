import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { vi } from 'vitest';
import { DubbingCore, type DubbingMethod } from './client.js';

// jsdom lacks module workers. Run the actual Go exports in an isolated JS realm.
const cwd = join(process.cwd(), '../../runtime/krillinai');
const temp = mkdtempSync(join(tmpdir(), 'dubbing-test-'));
const file = join(temp, 'dubbing.wasm');
const sdk = execFileSync('go', ['env', 'GOROOT'], { cwd, encoding: 'utf8' }).trim();
const runtime = runInNewContext(`${readFileSync(join(sdk, 'lib/wasm/wasm_exec.js'), 'utf8')}\nglobalThis`,
  { crypto, TextEncoder, TextDecoder, performance, console, WebAssembly, setTimeout, clearTimeout, Uint8Array, DataView });
try {
  execFileSync('go', ['build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-o', file, './cmd/web-subtitle-wasm'],
    { cwd, env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' } });
  const go = new runtime.Go();
  void go.run(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)), go.importObject));
} finally { rmSync(temp, { recursive: true, force: true }); }

export function installDubbingRuntime() {
  vi.spyOn(DubbingCore.prototype, 'call').mockImplementation(async function(this: DubbingCore, method: DubbingMethod, input) {
    return JSON.parse(await runtime[method](JSON.stringify({ language: this['language'], ...input })));
  });
}
