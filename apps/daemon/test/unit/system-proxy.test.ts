import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock('node:child_process', () => ({ execFile: mocks.execFile }));

import {
  isLoopbackUnauthenticatedProxyUrl,
  parseMacOsSystemProxy,
  parseWindowsSystemProxy,
  resolveCreatorProxy,
  resolveSystemProxy
} from '../../src/gateway/system-proxy.js';

afterEach(() => {
  mocks.execFile.mockReset();
});

describe('isLoopbackUnauthenticatedProxyUrl', () => {
  it.each([
    'http://127.0.0.1:7897',
    'https://127.0.0.1:7897',
    'http://localhost:7897',
    'http://LOCALHOST:10809',
    'http://[::1]:7897',
    'http://127.0.0.2:8080',
    'http://127.255.255.254:8080',
    'socks5://127.0.0.1:7897',
    'socks5h://localhost:1080'
  ])('returns true for unauthenticated loopback proxy %s', url => {
    expect(isLoopbackUnauthenticatedProxyUrl(url)).toBe(true);
  });

  it.each([
    '',
    '   ',
    '127.0.0.1:7897',
    'not a url',
    'ftp://127.0.0.1:7897',
    'http://user:pass@127.0.0.1:7897',
    'http://user@127.0.0.1:7897',
    'http://:pass@127.0.0.1:7897',
    'http://@127.0.0.1:7897',
    'http://user:pass@localhost:7897',
    'http://user:pass@[::1]:7897',
    'http://proxy.corp.internal:8080',
    'http://10.0.0.1:8080',
    'http://192.168.1.10:7897',
    'http://172.16.0.1:3128',
    'http://198.51.100.1:8080',
    'http://127.evil.com:7897',
    'http://127.0.0.1.nip.io:7897',
    'http://0.0.0.0:7897',
    'http://[::]:7897'
  ])('returns false for non-loopback, authenticated, or invalid proxy %s', url => {
    expect(isLoopbackUnauthenticatedProxyUrl(url)).toBe(false);
  });
});

describe('resolveSystemProxy', () => {
  it('parses macOS scutil --proxy output and refreshes dynamically without stale cached ports', async () => {
    mocks.execFile
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, '<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 7897\n}\n');
      })
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, '<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 10809\n}\n');
      })
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, '<dictionary> {\n  HTTPSEnable : 0\n  HTTPEnable : 0\n}\n');
      });

    await expect(resolveSystemProxy({ platform: 'darwin' })).resolves.toBe('http://127.0.0.1:7897');
    await expect(resolveSystemProxy({ platform: 'darwin' })).resolves.toBe('http://127.0.0.1:10809');
    await expect(resolveSystemProxy({ platform: 'darwin' })).resolves.toBeUndefined();
    expect(mocks.execFile).toHaveBeenCalledTimes(3);
    expect(mocks.execFile).toHaveBeenCalledWith(
      '/usr/sbin/scutil',
      ['--proxy'],
      { encoding: 'utf8', timeout: 1_000 },
      expect.any(Function)
    );
  });

  it('respects macOS ExceptionsList when targetUrl is provided', () => {
    const output = [
      '<dictionary> {',
      '  ExceptionsList : <array> {',
      '    0 : 127.0.0.1',
      '    1 : localhost',
      '    2 : *.local',
      '  }',
      '  HTTPSEnable : 1',
      '  HTTPSProxy : 127.0.0.1',
      '  HTTPSPort : 7897',
      '}'
    ].join('\n');
    expect(parseMacOsSystemProxy(output, 'http://127.0.0.1:43210/model')).toBeUndefined();
    expect(parseMacOsSystemProxy(output, 'https://huggingface.co/model.bin')).toBe('http://127.0.0.1:7897');
  });

  it('parses Windows registry ProxyEnable and ProxyServer (single and per-protocol)', async () => {
    mocks.execFile
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, [
          'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '    ProxyEnable    REG_DWORD    0x1',
          '    ProxyServer    REG_SZ    127.0.0.1:7897'
        ].join('\r\n'));
      })
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, [
          'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '    ProxyEnable    REG_DWORD    0x1',
          '    ProxyServer    REG_SZ    http=127.0.0.1:7890;https=127.0.0.1:7891'
        ].join('\r\n'));
      })
      .mockImplementationOnce((_file, _args, _options, callback) => {
        callback(null, [
          'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '    ProxyEnable    REG_DWORD    0x0',
          '    ProxyServer    REG_SZ    127.0.0.1:7897'
        ].join('\r\n'));
      });

    await expect(resolveSystemProxy({ platform: 'win32' })).resolves.toBe('http://127.0.0.1:7897');
    await expect(resolveSystemProxy({ platform: 'win32' })).resolves.toBe('http://127.0.0.1:7891');
    await expect(resolveSystemProxy({ platform: 'win32' })).resolves.toBeUndefined();
    expect(mocks.execFile).toHaveBeenCalledWith(
      'reg.exe',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { encoding: 'utf8', timeout: 1_000 },
      expect.any(Function)
    );
  });

  it('respects Windows ProxyOverride when targetUrl is provided', () => {
    const output = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
      '    ProxyEnable    REG_DWORD    0x1',
      '    ProxyServer    REG_SZ    127.0.0.1:7897',
      '    ProxyOverride    REG_SZ    localhost;127.*;<local>'
    ].join('\r\n');
    expect(parseWindowsSystemProxy(output, 'http://127.0.0.1:12345/model')).toBeUndefined();
    expect(parseWindowsSystemProxy(output, 'https://github.com/ggml-org/whisper.cpp')).toBe('http://127.0.0.1:7897');
  });

  it('returns undefined safely when OS commands fail or on unsupported platforms', async () => {
    mocks.execFile.mockImplementation((_file, _args, _options, callback) => {
      callback(new Error('command failed'), '');
    });
    await expect(resolveSystemProxy({ platform: 'darwin' })).resolves.toBeUndefined();
    await expect(resolveSystemProxy({ platform: 'win32' })).resolves.toBeUndefined();
    await expect(resolveSystemProxy({ platform: 'linux' })).resolves.toBeUndefined();
  });

  it('resolves creator proxy in order: explicit config -> env proxy -> OS system proxy', async () => {
    const osResolver = vi.fn(async () => 'http://127.0.0.1:7897');
    await expect(
      resolveCreatorProxy(' http://127.0.0.1:8888 ', 'https://www.instagram.com/reel/abc/', {
        env: { HTTPS_PROXY: 'http://127.0.0.1:9999' },
        resolveOsProxy: osResolver
      })
    ).resolves.toBe('http://127.0.0.1:8888');
    expect(osResolver).not.toHaveBeenCalled();

    await expect(
      resolveCreatorProxy('', 'https://www.instagram.com/reel/abc/', {
        env: { HTTPS_PROXY: 'http://127.0.0.1:9999' },
        resolveOsProxy: osResolver
      })
    ).resolves.toBe('http://127.0.0.1:9999');
    expect(osResolver).not.toHaveBeenCalled();

    await expect(
      resolveCreatorProxy('', 'https://www.instagram.com/reel/abc/', {
        env: {},
        resolveOsProxy: osResolver
      })
    ).resolves.toBe('http://127.0.0.1:7897');
    expect(osResolver).toHaveBeenCalledWith({ targetUrl: 'https://www.instagram.com/reel/abc/' });
  });
});
