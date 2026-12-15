import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = 19861;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const launcher = resolve(root, 'scripts/start-web-mode.mjs');

if (!existsSync(launcher)) {
  throw new Error(`OpenCreator launcher was not found: ${launcher}`);
}

const listeners = findListeners();
for (const listener of listeners) {
  if (!isOpenCreatorProcess(listener.command)) {
    throw new Error(
      `Refusing to stop PID ${listener.pid} on 127.0.0.1:${port}: ${listener.command}`
    );
  }
  stopProcess(listener.pid, listener.command);
}

waitForPortToBeFree();
console.log(`Starting OpenCreator local Web with ${process.env.HOME ?? '~'}/.opencreator`);

const child = spawn(process.execPath, [launcher, 'local'], {
  cwd: root,
  env: process.env,
  stdio: 'inherit'
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => child.kill(signal));
}

child.once('error', error => {
  console.error(error);
  process.exitCode = 1;
});
child.once('close', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1);
});

function findListeners() {
  if (process.platform === 'win32') {
    const output = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
    return output
      .split(/\r?\n/)
      .map(line => line.trim().split(/\s+/))
      .filter(parts => parts[0] === 'TCP' && parts[1]?.endsWith(`:${port}`) && parts[3] === 'LISTENING')
      .map(parts => ({ pid: Number(parts[4]), command: processCommand(Number(parts[4])) }))
      .filter(listener => Number.isInteger(listener.pid) && listener.pid > 0);
  }

  let output = '';
  try {
    output = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { encoding: 'utf8' });
  } catch (error) {
    if (error?.status === 1) return [];
    throw error;
  }
  return [...new Set(output.split(/\r?\n/).map(value => Number(value.trim())).filter(pid => Number.isInteger(pid) && pid > 0))]
    .map(pid => ({ pid, command: processCommand(pid) }));
}

function processCommand(pid) {
  if (process.platform === 'win32') {
    try {
      return execFileSync('wmic', ['process', 'where', `ProcessId=${pid}`, 'get', 'CommandLine', '/value'], { encoding: 'utf8' }).trim();
    } catch {
      return `PID ${pid}`;
    }
  }
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim();
  } catch {
    return `PID ${pid}`;
  }
}

function isOpenCreatorProcess(command) {
  return command.includes(root) && (command.includes('vite') || command.includes('pnpm'));
}

function stopProcess(pid, command) {
  console.log(`Stopping OpenCreator Web PID ${pid}: ${command}`);
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'inherit' });
    return;
  }

  const processGroup = Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim());
  if (Number.isInteger(processGroup) && processGroup > 0 && processGroup !== process.pid) {
    process.kill(-processGroup, 'SIGTERM');
  } else {
    process.kill(pid, 'SIGTERM');
  }
}

function waitForPortToBeFree() {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!hasListeners()) return;
    const waitUntil = Date.now() + 100;
    while (Date.now() < waitUntil) {}
  }
  throw new Error(`Timed out waiting for 127.0.0.1:${port} to become available`);
}

function hasListeners() {
  try {
    return findListeners().length > 0;
  } catch (error) {
    if (error?.status === 1) return false;
    throw error;
  }
}
