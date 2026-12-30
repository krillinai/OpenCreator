import { execFile } from 'node:child_process';
import { isIP } from 'node:net';

const ALLOWED_PROXY_SCHEMES = new Set([
  'http:',
  'https:',
  'socks:',
  'socks4:',
  'socks4a:',
  'socks5:',
  'socks5h:'
]);

const WINDOWS_INTERNET_SETTINGS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

export function isLoopbackUnauthenticatedProxyUrl(proxyUrl: string): boolean {
  const trimmed = proxyUrl.trim();
  if (!trimmed || /[\s\r\n]/.test(trimmed)) return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (!ALLOWED_PROXY_SCHEMES.has(parsed.protocol)) return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  const schemeSeparator = trimmed.indexOf('://');
  if (schemeSeparator === -1) return false;
  const afterScheme = trimmed.slice(schemeSeparator + 3);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (authority.includes('@')) return false;
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '::1') return true;
  return isIP(host) === 4 && host.startsWith('127.');
}

function normalizeHttpProxyUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || /[\s\r\n]/.test(trimmed)) return undefined;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
  if (!parsed.hostname) return undefined;
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) return undefined;
  return candidate.replace(/\/+$/, '');
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.replace(/^\[|\]$/g, '').toLowerCase();
  return normalized === 'localhost'
    || normalized === '::1'
    || (isIP(normalized) === 4 && normalized.startsWith('127.'));
}

function hostMatchesException(host: string, rawPattern: string): boolean {
  const pattern = rawPattern.trim().toLowerCase();
  if (!pattern) return false;
  if (pattern === '<local>') {
    return !host.includes('.') || isLoopbackHost(host);
  }
  if (pattern === host) return true;
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1);
    return host.endsWith(suffix) && host.length > suffix.length;
  }
  if (pattern.includes('*')) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
    return new RegExp(`^${escaped}$`).test(host);
  }
  return false;
}

function targetHost(targetUrl: string | undefined): string | undefined {
  if (!targetUrl) return undefined;
  try {
    return new URL(targetUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return undefined;
  }
}

export function parseMacOsSystemProxy(stdout: string, targetUrl?: string): string | undefined {
  const target = targetHost(targetUrl);
  if (target) {
    const exceptionsBlock = /ExceptionsList\s*:\s*<array>\s*\{([\s\S]*?)\}/m.exec(stdout)?.[1];
    if (exceptionsBlock) {
      const entries = [...exceptionsBlock.matchAll(/^\s*\d+\s*:\s*(.+?)\s*$/gm)].map(match => match[1]!);
      if (entries.some(entry => hostMatchesException(target, entry))) return undefined;
    }
  }
  const field = (name: string) => new RegExp(`^\\s*${name}\\s*:\\s*(\\S+)\\s*$`, 'm').exec(stdout)?.[1];
  const resolveEntry = (enableKey: string, hostKey: string, portKey: string): string | undefined => {
    if (field(enableKey) !== '1') return undefined;
    const rawHost = field(hostKey);
    const port = Number(field(portKey));
    if (!rawHost || !Number.isInteger(port) || port <= 0 || port > 65535) return undefined;
    const bareHost = rawHost.replace(/^\[|\]$/g, '');
    const formattedHost = isIP(bareHost) === 6
      ? `[${bareHost}]`
      : (/^[a-zA-Z0-9.-]+$/.test(bareHost) ? bareHost : undefined);
    if (!formattedHost) return undefined;
    return normalizeHttpProxyUrl(`http://${formattedHost}:${port}`);
  };
  return resolveEntry('HTTPSEnable', 'HTTPSProxy', 'HTTPSPort')
    ?? resolveEntry('HTTPEnable', 'HTTPProxy', 'HTTPPort');
}

export function parseWindowsSystemProxy(stdout: string, targetUrl?: string): string | undefined {
  const enableMatch = /^\s*ProxyEnable\s+REG_DWORD\s+(0x[0-9a-fA-F]+|\d+)\s*$/m.exec(stdout);
  if (!enableMatch || Number(enableMatch[1]) !== 1) return undefined;
  const target = targetHost(targetUrl);
  if (target) {
    const overrideMatch = /^\s*ProxyOverride\s+REG_SZ\s+(.+?)\s*$/m.exec(stdout);
    if (overrideMatch) {
      const overrides = overrideMatch[1]!.split(';');
      if (overrides.some(entry => hostMatchesException(target, entry))) return undefined;
    }
  }
  const serverMatch = /^\s*ProxyServer\s+REG_SZ\s+(.+?)\s*$/m.exec(stdout);
  if (!serverMatch) return undefined;
  const rawServer = serverMatch[1]!.trim();
  if (!rawServer) return undefined;
  if (rawServer.includes('=')) {
    const byProtocol = new Map<string, string>();
    for (const part of rawServer.split(';')) {
      const separator = part.indexOf('=');
      if (separator <= 0) continue;
      const protocol = part.slice(0, separator).trim().toLowerCase();
      const address = part.slice(separator + 1).trim();
      if (protocol && address) byProtocol.set(protocol, address);
    }
    const selected = byProtocol.get('https') ?? byProtocol.get('http');
    return selected ? normalizeHttpProxyUrl(selected) : undefined;
  }
  return normalizeHttpProxyUrl(rawServer);
}

export async function resolveSystemProxy(options: {
  platform?: NodeJS.Platform;
  targetUrl?: string;
} = {}): Promise<string | undefined> {
  const platform = options.platform ?? process.platform;
  if (platform === 'darwin') {
    return new Promise<string | undefined>(resolve => {
      try {
        execFile('/usr/sbin/scutil', ['--proxy'], { encoding: 'utf8', timeout: 1_000 }, (error, stdout) => {
          resolve(error ? undefined : parseMacOsSystemProxy(stdout, options.targetUrl));
        });
      } catch {
        resolve(undefined);
      }
    });
  }
  if (platform === 'win32') {
    return new Promise<string | undefined>(resolve => {
      try {
        execFile('reg.exe', ['query', WINDOWS_INTERNET_SETTINGS_KEY], { encoding: 'utf8', timeout: 1_000 }, (error, stdout) => {
          resolve(error ? undefined : parseWindowsSystemProxy(stdout, options.targetUrl));
        });
      } catch {
        resolve(undefined);
      }
    });
  }
  return undefined;
}

function readEnvProxy(env: NodeJS.ProcessEnv, targetUrl?: string): string {
  const isHttp = targetUrl ? /^http:/i.test(targetUrl) : false;
  const candidates = isHttp
    ? [env.HTTP_PROXY, env.http_proxy, env.HTTPS_PROXY, env.https_proxy, env.ALL_PROXY, env.all_proxy]
    : [env.HTTPS_PROXY, env.https_proxy, env.HTTP_PROXY, env.http_proxy, env.ALL_PROXY, env.all_proxy];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

export async function resolveCreatorProxy(
  configuredProxy: string | undefined,
  targetUrl?: string,
  options: {
    env?: NodeJS.ProcessEnv;
    resolveOsProxy?: (input?: { targetUrl?: string }) => Promise<string | undefined>;
  } = {}
): Promise<string> {
  const explicit = configuredProxy?.trim();
  if (explicit) return explicit;
  const envProxy = readEnvProxy(options.env ?? process.env, targetUrl);
  if (envProxy) return envProxy;
  const osResolver = options.resolveOsProxy ?? resolveSystemProxy;
  const osProxy = await osResolver(targetUrl ? { targetUrl } : {});
  return osProxy?.trim() ?? '';
}
