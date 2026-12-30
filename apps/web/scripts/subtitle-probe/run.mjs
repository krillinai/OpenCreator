import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, webkit } from '@playwright/test';
import { build } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = resolve(root, '../../../../.runtime/subtitle-probe');
const cwd = resolve(root, '../../../../runtime/krillinai');
const env = { ...process.env, GOOS: 'js', GOARCH: 'wasm' };
const go = (...args) => execFileSync('go', args, { cwd, env, encoding: 'utf8' }).trim();
const command = './cmd/web-subtitle-wasm';
const deps = go('list', '-deps', command).split('\n');
const forbidden = deps.filter(name => /^(net\/http|crypto\/tls|os\/exec)(\/|$)|\/(gse|aliyun[^/]*|[^/]*sqlite[^/]*|gin|gin-gonic|zap)(\/|$)/i.test(name));
console.log({ go: go('version'), dependencies: deps.length, forbidden });
if (forbidden.length) throw new Error('unexpected dependencies');
await build({ root, configFile: false, publicDir: false, worker: { format: 'es' }, build: { outDir, emptyOutDir: true } });
go('build', '-ldflags=-s -w', '-o', resolve(outDir, 'krillin-subtitle.wasm'), command);
copyFileSync(resolve(go('env', 'GOROOT'), 'lib/wasm/wasm_exec.js'), resolve(outDir, 'wasm_exec.js'));
const files = readdirSync(outDir, { recursive: true }).filter(file => /\.(js|html|wasm)$/.test(file));
for (const file of files) {
  const path = resolve(outDir, file);
  console.log(file, readFileSync(path).length, execFileSync('gzip', ['-9nc', path], { maxBuffer: 16e6 }).length);
}
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'";
const server = createServer((req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!files.includes(file)) return res.writeHead(404).end();
  res.setHeader('Content-Security-Policy', csp);
  res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'text/html');
  res.end(readFileSync(resolve(outDir, file)));
});

async function verify(engine) {
  const chrome = engine === chromium;
  const browser = await engine.launch(chrome ? { args: ['--enable-precise-memory-info'], channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome' } : {});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('console', msg => {
      if (msg.type() === 'error' || /content security policy/i.test(msg.text())) errors.push(msg.text());
    });
    page.on('response', res => { if (res.status() >= 400) errors.push(res.url()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => !!window.probe);
    const session = chrome && await browser.newBrowserCDPSession();
    async function memory() {
      const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
      if (!session || process.platform === 'win32') return { heap, rss: null };
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      const ids = processInfo.filter(p => p.type === 'renderer').map(p => p.id);
      const rss = execFileSync('ps', ['-o', 'rss=', '-p', ids.join(',')], { encoding: 'utf8' }).trim().split(/\s+/)
        .reduce((sum, entry) => sum + Number(entry) * 1024, 0);
      return { heap, rss };
    }
    const before = await memory();
    const peak = { ...before };
    function recordPeak(current) {
      for (const key of ['heap', 'rss']) if (current[key]) peak[key] = Math.max(peak[key], current[key]);
    }
    async function checkTerminated() {
      if (!session) return;
      const { targetInfos } = await session.send('Target.getTargets');
      const workers = targetInfos.filter(target => target.type === 'worker');
      console.log({ remainingWorkers: workers.length });
      if (workers.length) throw new Error('retained worker');
    }
    console.log(engine.name(), browser.version(), { before });
    for (let round = 1; round <= 2; round++) {
      let running = true;
      const task = page.evaluate(() => window.probe.round()).finally(() => { running = false; });
      const sample = async () => {
        while (running) {
          recordPeak(await memory());
          await delay(15);
        }
      };
      const [result] = await Promise.all([task, sample()]);
      await delay(350);
      await checkTerminated();
      const after = await memory();
      recordPeak(after);
      console.log({ round, ...result, peak, after });
    }
    console.log(await page.evaluate(() => window.probe.additional()));
    await delay(200);
    await checkTerminated();
    console.log({ errors });
    if (errors.length) throw new Error(errors.join('\n'));
  } finally {
    await browser.close();
  }
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
try {
  await verify(chromium);
  if (existsSync(webkit.executablePath())) await verify(webkit);
  else console.log('WebKit unavailable');
} finally {
  server.close();
  server.closeAllConnections();
}
