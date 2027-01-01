import { describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import type { DesktopLogger } from '../src/main/logger.js';
import type { SettingsStore } from '../src/main/settings-store.js';
import {
  createTelemetryStore,
  resolveTelemetryEndpoint,
  startDesktopTelemetry,
  type TelemetryPersistence
} from '../src/main/telemetry.js';
import type { DesktopSettings } from '../src/shared/types.js';

function decodeRequestJson(init?: RequestInit): Record<string, unknown> {
  const headers = new Headers(init?.headers);
  const body = init?.body;
  if (headers.get('content-encoding') === 'gzip') {
    const buffer = body instanceof Uint8Array
      ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
      : Buffer.from(String(body));
    return JSON.parse(gunzipSync(buffer).toString('utf8')) as Record<string, unknown>;
  }
  return JSON.parse(String(body)) as Record<string, unknown>;
}

function memoryPersistence(initial = '') {
  let contents = initial;
  return {
    persistence: {
      read: () => {
        if (contents === '') throw new Error('missing');
        return contents;
      },
      writeAtomic: (_path: string, value: string) => {
        contents = value;
      }
    },
    read: () => contents
  };
}

function memorySettings(
  initial: Partial<DesktopSettings> = {}
): SettingsStore {
  let settings: DesktopSettings = {
    closeBehavior: 'hide',
    notificationsEnabled: true,
    telemetryEnabled: true,
    ...initial
  };
  return {
    read: () => structuredClone(settings),
    update: patch => {
      settings = { ...settings, ...patch };
      return structuredClone(settings);
    },
    flush: () => undefined
  };
}

function logger(): DesktopLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    warnRateLimited: vi.fn(),
    flush: vi.fn(async () => undefined)
  };
}

function daemonEvent() {
  return {
    event_id: '9d9dd73e-b27f-4f0f-a5ef-0f5763d04c1a',
    event_type: 'task_finished',
    occurred_at: '2026-09-07T02:00:00.000Z',
    task_id: 'creator_job_1',
    attempt_id: 'creator_stage_run_1',
    feature: 'smart-dubbing',
    outcome: 'failed',
    auth_state: 'signed_out',
    recharge_state: 'unknown',
    account_state_observed_at: '2026-09-07T02:00:00.000Z',
    user_id: 'account-123',
    app_version: 'daemon-must-not-win',
    failure: {
      stage: 'tts',
      error_code: 'creator_stage_failed',
      upstream_code: 'connection_refused',
      request_id: `ocreq_${'a'.repeat(48)}`,
      user_message: 'Creator stage failed.',
      technicalDetail: 'must-not-send',
      detail: { prompt: 'must-not-send' }
    }
  };
}

describe('desktop telemetry', () => {
  it('records both observed login states on a day with activity but without another launch', () => {
    const memory = memoryPersistence();
    const store = createTelemetryStore('/virtual/telemetry.json', memory.persistence);
    store.incrementLaunch('2026-11-18');
    store.incrementActiveMinute('2026-11-19');
    store.observeAuth('2026-11-19', 'signed_out');
    store.observeAuth('2026-11-19', 'signed_in');
    expect(store.readDays('2026-11-19')).toEqual([
      { date: '2026-11-18', launchCount: 1, activeMinutes: 0 },
      { date: '2026-11-19', launchCount: 0, activeMinutes: 1, seenSignedOut: true, seenSignedIn: true }
    ]);
  });

  it('sends daily reports without the new fields when an older server rejects them', async () => {
    const reports: Array<Record<string, unknown>> = [];
    const memory = memoryPersistence(JSON.stringify({ days: [{ date: '2026-11-19', launchCount: 1, activeMinutes: 1, seenSignedIn: true }] }));
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings: memorySettings(), logger: logger(), appVersion: '3.3.4',
      isOfficialBuild: false, endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage', isWindowActive: () => false,
      now: () => new Date('2026-11-19T02:00:00.000Z'), persistence: memory.persistence,
      fetchImpl: async (_url, init) => {
        const report = JSON.parse(String(init?.body));
        reports.push(report);
        return Response.json({ error: report.seen_signed_in ? 1001 : 0 });
      }
    });
    try {
      await vi.waitFor(() => expect(reports).toHaveLength(2));
      expect(reports[0]).toMatchObject({ seen_signed_in: true, launch_count: 2 });
      expect(reports[1]).not.toHaveProperty('seen_signed_in');
      expect(reports[1]).toMatchObject({ launch_count: 2 });
    } finally {
      controller.dispose();
    }
  });

  it('keeps reporting launches when an older server cannot accept an activity-only day', async () => {
    const reports: Array<{ usage_date: string; launch_count: number }> = [];
    const memory = memoryPersistence(JSON.stringify({ days: [{ date: '2026-11-18', launchCount: 0, activeMinutes: 1 }] }));
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings: memorySettings(), logger: logger(), appVersion: '3.3.4',
      isOfficialBuild: false, endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage', isWindowActive: () => false,
      now: () => new Date('2026-11-19T02:00:00.000Z'), persistence: memory.persistence,
      fetchImpl: async (_url, init) => {
        const report = JSON.parse(String(init?.body));
        reports.push(report);
        return Response.json({ error: report.launch_count === 0 ? 1001 : 0 });
      }
    });
    try {
      await controller.reportNow();
      expect(reports).toContainEqual(expect.objectContaining({ usage_date: '2026-11-19', launch_count: 1 }));
      expect(memory.read()).toContain('2026-11-18');
    } finally {
      controller.dispose();
    }
  });

  it('keeps daily launch and active-minute counters', () => {
    const memory = memoryPersistence();
    const store = createTelemetryStore(
      '/virtual/telemetry.json',
      memory.persistence as TelemetryPersistence
    );

    store.incrementLaunch('2026-09-07');
    store.incrementActiveMinute('2026-09-07');
    store.incrementActiveMinute('2026-09-07');

    expect(JSON.parse(memory.read())).toEqual({
      days: [{ date: '2026-09-07', launchCount: 1, activeMinutes: 2 }]
    });
  });

  it('reports only the anonymous daily usage contract', async () => {
    const telemetryMemory = memoryPersistence();
    const settings = memorySettings();
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      requests.push({
        url: String(url),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>
      });
      return new Response('{}', { status: 200 });
    };
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings,
      logger: logger(),
      appVersion: '3.0.1',
      isOfficialBuild: false,
      endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      platform: 'darwin',
      architecture: 'arm64',
      now: () => new Date('2026-09-07T02:00:00Z'),
      isWindowActive: () => false,
      fetchImpl,
      persistence: telemetryMemory.persistence as TelemetryPersistence
    });

    await controller.reportNow();
    controller.dispose();

    expect(requests.length).toBeGreaterThan(0);
    expect(requests.at(-1)?.url).toBe(
      'http://127.0.0.1:8790/api/v1/public/desktop-usage'
    );
    expect(requests.at(-1)?.body).toMatchObject({
      usage_date: '2026-09-07',
      launch_count: 1,
      active_minutes: 0,
      app_version: '3.0.1',
      operating_system: 'darwin',
      architecture: 'arm64'
    });
    expect(requests.at(-1)?.body.install_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(requests.at(-1)?.body).not.toHaveProperty('source_ip');
    expect(requests.at(-1)?.body).not.toHaveProperty('project');
    expect(requests.at(-1)?.body).not.toHaveProperty('conversation');
  });

  it('uses the production endpoint only for official builds', () => {
    expect(resolveTelemetryEndpoint('https://admin.example.com/report', false))
      .toBe('https://admin.example.com/report');
    expect(resolveTelemetryEndpoint('http://127.0.0.1:8790/report', false))
      .toBe('http://127.0.0.1:8790/report');
    expect(resolveTelemetryEndpoint('http://public.example.com/report', false))
      .toBeUndefined();
    expect(resolveTelemetryEndpoint(undefined, false)).toBeUndefined();
    expect(resolveTelemetryEndpoint(undefined, true))
      .toBe('https://admin.clawee.work/api/v1/public/desktop-usage');
  });

  it('sends the report through a real local HTTP connection', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const server = createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', chunk => {
        body += chunk;
      });
      request.on('end', () => {
        bodies.push(JSON.parse(body) as Record<string, unknown>);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"accepted":true}');
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    const telemetryMemory = memoryPersistence();
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.0.1',
      isOfficialBuild: false,
      endpointOverride: `http://127.0.0.1:${address.port}/api/v1/public/desktop-usage`,
      now: () => new Date('2026-09-07T02:00:00Z'),
      isWindowActive: () => false,
      persistence: telemetryMemory.persistence as TelemetryPersistence
    });

    try {
      await controller.reportNow();
    } finally {
      controller.dispose();
      await new Promise<void>((resolve, reject) => {
        server.close(error => error === undefined ? resolve() : reject(error));
      });
    }

    expect(bodies.at(-1)).toMatchObject({
      usage_date: '2026-09-07',
      launch_count: 1,
      active_minutes: 0,
      app_version: '3.0.1'
    });
  });

  it('does not create an identifier or send while telemetry is disabled', async () => {
    const telemetryMemory = memoryPersistence();
    const settings = memorySettings({ telemetryEnabled: false });
    const fetchImpl = vi.fn<typeof fetch>();
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings,
      logger: logger(),
      appVersion: '3.0.1',
        isOfficialBuild: true,
      isWindowActive: () => true,
      fetchImpl,
      persistence: telemetryMemory.persistence as TelemetryPersistence
    });

    await controller.reportNow();
    controller.dispose();

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(settings.read().telemetryInstallId).toBeUndefined();
    expect(telemetryMemory.read()).toBe('');
  });

  it('removes reported history while retaining the current daily counters', async () => {
    const telemetryMemory = memoryPersistence(JSON.stringify({
      days: [
        { date: '2026-09-06', launchCount: 1, activeMinutes: 20 },
        { date: '2026-09-07', launchCount: 1, activeMinutes: 5 }
      ]
    }));
    const reportedDates: string[] = [];
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.0.1',
      isOfficialBuild: true,
      now: () => new Date('2026-09-07T02:00:00Z'),
      isWindowActive: () => false,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { usage_date: string };
        reportedDates.push(body.usage_date);
        return new Response('{}', { status: 200 });
      },
      persistence: telemetryMemory.persistence as TelemetryPersistence
    });

    await controller.reportNow();
    controller.dispose();

    expect(reportedDates).toEqual([
      '2026-09-06',
      '2026-09-07'
    ]);
    expect(JSON.parse(telemetryMemory.read())).toEqual({
      days: [{ date: '2026-09-07', launchCount: 2, activeMinutes: 5, appVersion: '3.0.1' }]
    });
  });

  it('persists active minutes without reporting again while stopping', async () => {
    vi.useFakeTimers();
    try {
      const telemetryMemory = memoryPersistence();
      const requests: Array<Record<string, unknown>> = [];
      const controller = startDesktopTelemetry({
        path: '/virtual/telemetry.json',
        settings: memorySettings(),
        logger: logger(),
        appVersion: '3.0.1',
      isOfficialBuild: true,
        isWindowActive: () => true,
        now: () => new Date('2026-09-07T02:00:00Z'),
        fetchImpl: async (_url, init) => {
          requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return new Response('{}', { status: 200 });
        },
        persistence: telemetryMemory.persistence as TelemetryPersistence,
        activeIntervalMs: 10,
        reportIntervalMs: 100_000
      });
      await controller.reportNow();
      requests.length = 0;

      await vi.advanceTimersByTimeAsync(10);
      await controller.stop();

      expect(requests).toHaveLength(0);
      expect(JSON.parse(telemetryMemory.read())).toEqual({
        days: [{ date: '2026-09-07', launchCount: 1, activeMinutes: 1, appVersion: '3.0.1' }]
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('resumes timers after a failed update without counting another launch or reporting on exit', async () => {
    vi.useFakeTimers();
    const telemetryMemory = memoryPersistence();
    const fetchImpl = vi.fn(async () => new Response('{}'));
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.0.1',
      isOfficialBuild: true,
      isWindowActive: () => true,
      now: () => new Date('2026-09-07T02:00:00Z'),
      fetchImpl,
      persistence: telemetryMemory.persistence as TelemetryPersistence,
      activeIntervalMs: 10,
      reportIntervalMs: 100_000
    });
    try {
      await controller.reportNow();
      await vi.advanceTimersByTimeAsync(10);
      fetchImpl.mockClear();

      await controller.stop();
      await controller.reportNow();
      await vi.advanceTimersByTimeAsync(100);
      expect(fetchImpl).not.toHaveBeenCalled();

      controller.resume();
      controller.resume();
      await vi.advanceTimersByTimeAsync(20);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(JSON.parse(telemetryMemory.read())).toEqual({
        days: [{ date: '2026-09-07', launchCount: 1, activeMinutes: 3, appVersion: '3.0.1' }]
      });
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it('aborts an in-flight report without waiting for the network while stopping', async () => {
    let requestSignal: AbortSignal | undefined;
    let markRequestStarted: () => void = () => undefined;
    const requestStarted = new Promise<void>(resolve => {
      markRequestStarted = resolve;
    });
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.0.1',
      isOfficialBuild: true,
      now: () => new Date('2026-09-07T02:00:00Z'),
      isWindowActive: () => false,
      fetchImpl: vi.fn(async (_url, init) => {
        requestSignal = init?.signal ?? undefined;
        markRequestStarted();
        return await new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          }, { once: true });
        });
      }),
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });

    await requestStarted;
    await controller.stop();

    expect(requestSignal?.aborted).toBe(true);
  });

  it('delivers daemon events with desktop metadata and acknowledges only accepted batches', async () => {
    const requests: Array<{ url: string; body?: Record<string, unknown> }> = [];
    let pending = true;
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.2.9',
      isOfficialBuild: false,
      endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      platform: 'darwin',
      architecture: 'arm64',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false,
      fetchImpl: async (url, init) => {
        const target = String(url);
        requests.push({
          url: target,
          ...(init?.body === undefined ? {} : { body: decodeRequestJson(init) })
        });
        if (target.includes('/telemetry/events?')) {
          return Response.json({ events: pending ? [daemonEvent()] : [] });
        }
        if (target.endsWith('/telemetry/events/ack')) {
          pending = false;
          return Response.json({ acknowledged: 1 });
        }
        return Response.json({});
      },
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });

    await controller.reportNow();
    controller.dispose();

    const delivered = requests.find(request => request.url.endsWith('/desktop-usage/events'));
    expect(delivered?.body).toMatchObject({ install_id: expect.any(String) });
    const events = delivered?.body?.events as Array<Record<string, unknown>>;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event_id: daemonEvent().event_id,
      user_id: 'account-123',
      app_version: '3.2.9',
      operating_system: 'darwin',
      architecture: 'arm64'
    });
    expect(events[0]!.failure).toEqual({
      stage: 'tts', error_code: 'creator_stage_failed', upstream_code: 'connection_refused',
      request_id: `ocreq_${'a'.repeat(48)}`,
      user_message: 'Creator stage failed.'
    });
    expect(JSON.stringify(delivered?.body)).not.toContain('must-not-send');
    expect(requests.some(request => request.url.endsWith('/telemetry/events/ack'))).toBe(true);
  });

  it('drops arbitrary diagnostic content and retries the base event when diagnostics are rejected', async () => {
    const posted: Array<Record<string, unknown>> = [];
    let acknowledged = false;
    const event = daemonEvent();
    event.failure = {
      ...event.failure,
      diagnostic: {
        version: 1, operation: 'yt-dlp.probe', causes: [{ name: 'CreatorExecutorError', code: 'network_unavailable' }],
        network: { route: 'proxy', peer: 'proxy', proxy_scope: 'loopback', proxy_port: 7890 },
        evidence: ['connection_refused', 'https://private.test/secret'], raw_log: 'Bearer secret'
      }
    } as typeof event.failure;
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings: memorySettings(), logger: logger(), appVersion: '3.3.1',
      isOfficialBuild: false, endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false,
      fetchImpl: async (url, init) => {
        const target = String(url);
        if (target.includes('/telemetry/events?')) return Response.json({ events: acknowledged ? [] : [event] });
        if (target.endsWith('/telemetry/events/ack')) {
          acknowledged = true;
          return Response.json({ acknowledged: 1 });
        }
        if (target.endsWith('/desktop-usage/events')) {
          posted.push(decodeRequestJson(init));
          return Response.json({}, { status: posted.length === 1 ? 400 : 200 });
        }
        return Response.json({});
      },
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });
    await controller.reportNow();
    controller.dispose();
    expect(posted).toHaveLength(2);
    expect(JSON.stringify(posted[0])).not.toMatch(/private\.test|raw_log|Bearer secret/);
    const first = (posted[0]!.events as Array<{ failure: Record<string, unknown> }>)[0]!.failure;
    expect(first.diagnostic).toMatchObject({ operation: 'yt-dlp.probe', evidence: ['connection_refused'] });
    const second = (posted[1]!.events as Array<{ failure: Record<string, unknown> }>)[0]!.failure;
    expect(second.diagnostic).toBeUndefined();
    expect(acknowledged).toBe(true);
  });

  it('serializes rapid telemetry setting changes on the local daemon', async () => {
    const settings = memorySettings({ telemetryEnabled: false });
    const observed: boolean[] = [];
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings, logger: logger(), appVersion: '3.3.1',
      isOfficialBuild: false, isWindowActive: () => false,
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      fetchImpl: async (_url, init) => {
        observed.push((JSON.parse(String(init?.body)) as { enabled: boolean }).enabled);
        return Response.json({});
      },
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });
    const disabled = controller.setEnabled(false);
    const enabled = controller.setEnabled(true);
    await Promise.all([disabled, enabled]);
    controller.dispose();
    expect(observed).toEqual([false, true]);
  });

  it('retries without ack after a non-2xx event response', async () => {
    let accepted = false;
    let acknowledgments = 0;
    let posts = 0;
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.2.9',
      isOfficialBuild: false,
      endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false,
      fetchImpl: async url => {
        const target = String(url);
        if (target.includes('/telemetry/events?')) return Response.json({ events: [daemonEvent()] });
        if (target.endsWith('/telemetry/events/ack')) {
          acknowledgments += 1;
          return Response.json({ acknowledged: 1 });
        }
        if (target.endsWith('/desktop-usage/events')) {
          posts += 1;
          return Response.json({}, { status: accepted ? 200 : 503 });
        }
        return Response.json({});
      },
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });

    await controller.reportNow();
    expect(posts).toBeGreaterThan(0);
    expect(acknowledgments).toBe(0);
    accepted = true;
    await controller.reportNow();
    controller.dispose();
    expect(acknowledgments).toBe(1);
  });

  it('resends task events after HTTP rejection and timeout, and acknowledges only the delivered subset', async () => {
    const deliveredID = '821526e6-e9a7-4c91-8ec4-72e869673511';
    const pendingID = '821526e6-e9a7-4c91-8ec4-72e869673512';
    const sent: string[][] = [];
    const acknowledgments: string[][] = [];
    let accepted = false;
    let timedOut = false;
    const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => nativeTimeout(30));
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings: memorySettings(), logger: logger(), appVersion: '3.3.3',
      isOfficialBuild: false, endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false, eventReportIntervalMs: 10, persistence: memoryPersistence().persistence,
      fetchImpl: async (url, request) => {
        const target = String(url);
        if (target.startsWith('http://127.0.0.1:31234/telemetry/task-events?')) {
          return Response.json({ events: [deliveredID, pendingID].map(event_id => ({ event_id })) });
        }
        if (target.endsWith('/telemetry/task-events/ack')) {
          acknowledgments.push(JSON.parse(String(request?.body)).event_ids);
          return Response.json({ acknowledged: 1 });
        }
        if (target.endsWith('/desktop-usage/task-events')) {
          expect(new Headers(request?.headers).has('Authorization')).toBe(false);
          sent.push((decodeRequestJson(request).events as Array<{ event_id: string }>).map(event => event.event_id));
          if (sent.length === 1) return Response.json({}, { status: 503 });
          if (!accepted) {
            const signal = request?.signal;
            if (!signal) throw new Error('Missing request timeout');
            return new Promise<Response>((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                timedOut = true;
                reject(signal.reason);
              }, { once: true });
            });
          }
          return Response.json({ error: 0, data: { acknowledged_event_ids: [deliveredID, 'not-from-this-batch'] } });
        }
        return Response.json({});
      }
    });
    try {
      await vi.waitFor(() => expect(timedOut).toBe(true));
      expect(acknowledgments).toEqual([]);
      accepted = true;
      await vi.waitFor(() => expect(acknowledgments.length).toBeGreaterThan(0));
      expect(sent.every(ids => ids.join(',') === `${deliveredID},${pendingID}`)).toBe(true);
      expect(acknowledgments.every(ids => ids.length === 1 && ids[0] === deliveredID)).toBe(true);
    } finally {
      controller.dispose();
      timeout.mockRestore();
    }
  });

  it('keeps sending task events when an older receiver rejects the translation source field', async () => {
    const eventId = '821526e6-e9a7-4c91-8ec4-72e869673511';
    const event = { event_id: eventId, event_type: 'task_started', translation_source: 'youtube' };
    const payloads: unknown[] = [];
    const acknowledgments: unknown[] = [];
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json', settings: memorySettings(), logger: logger(), appVersion: '3.3.3',
      isOfficialBuild: false, endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false, eventReportIntervalMs: 10, persistence: memoryPersistence().persistence,
      fetchImpl: async (url, request) => {
        const target = String(url);
        if (target.includes('/telemetry/task-events?')) return Response.json({ events: acknowledgments.length ? [] : [event] });
        if (target.endsWith('/telemetry/task-events/ack')) acknowledgments.push(JSON.parse(String(request?.body)).event_ids);
        if (target.endsWith('/desktop-usage/task-events')) {
          const events = decodeRequestJson(request).events as Array<Record<string, unknown>>;
          payloads.push(events);
          if (Object.hasOwn(events[0]!, 'translation_source')) return Response.json({}, { status: 400 });
          return Response.json({ error: 0, data: { acknowledged_event_ids: [eventId] } });
        }
        return Response.json({});
      }
    });
    try {
      await vi.waitFor(() => expect(acknowledgments).toEqual([[eventId]]));
      expect(payloads).toEqual([[event], [{ event_id: eventId, event_type: 'task_started' }]]);
    } finally {
      controller.dispose();
    }
  });

  it('does not pull or deliver daemon events while disabled', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings({ telemetryEnabled: false }),
      logger: logger(),
      appVersion: '3.2.9',
      isOfficialBuild: true,
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false,
      fetchImpl,
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });

    await controller.reportNow();
    controller.dispose();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('pulls, delivers and acknowledges events over real local HTTP connections', async () => {
    const delivered: Array<Record<string, unknown>> = [];
    let acknowledged = 0;
    let pending = true;
    const daemon = createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        if (request.url?.startsWith('/telemetry/events?')) {
          response.end(JSON.stringify({ events: pending ? [daemonEvent()] : [] }));
        } else if (request.url === '/telemetry/events/ack') {
          acknowledged = (JSON.parse(body) as { event_ids: string[] }).event_ids.length;
          pending = false;
          response.end(JSON.stringify({ acknowledged }));
        } else if (request.url?.startsWith('/telemetry/task-events')) {
          response.end(JSON.stringify({ events: [] }));
        } else {
          response.end('{}');
        }
      });
    });
    const admin = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      request.on('end', () => {
        const raw = Buffer.concat(chunks);
        const decoded = request.headers['content-encoding'] === 'gzip'
          ? gunzipSync(raw).toString('utf8')
          : raw.toString('utf8');
        if (request.url?.endsWith('/events')) delivered.push(JSON.parse(decoded) as Record<string, unknown>);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{}');
      });
    });
    await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    })));
    const daemonPort = (daemon.address() as AddressInfo).port;
    const adminPort = (admin.address() as AddressInfo).port;
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.2.9',
      isOfficialBuild: false,
      endpointOverride: `http://127.0.0.1:${adminPort}/api/v1/public/desktop-usage`,
      getDaemonConnection: () => ({ address: `http://127.0.0.1:${daemonPort}`, token: 'local-token' }),
      isWindowActive: () => false,
      persistence: memoryPersistence().persistence as TelemetryPersistence
    });
    try {
      await controller.reportNow();
    } finally {
      controller.dispose();
      await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
        server.close(error => error === undefined ? resolve() : reject(error));
      })));
    }
    expect(delivered).toHaveLength(1);
    expect(acknowledged).toBe(1);
  });

  it('preserves historical day.appVersion, refreshes same-day appVersion on active increments, and preserves daemon event app_version', async () => {
    const storage = memoryPersistence();
    storage.persistence.writeAtomic('/virtual/telemetry.json', JSON.stringify({
      days: [
        { date: '2026-12-25', launchCount: 2, activeMinutes: 15, appVersion: '3.3.8' },
        { date: '2026-12-26', launchCount: 1, activeMinutes: 3, appVersion: '3.3.8' }
      ]
    }));
    const usageBodies: Array<Record<string, unknown>> = [];
    const eventBodies: Array<Record<string, unknown>> = [];
    const oldEvent = { ...daemonEvent(), app_version: '3.3.8' };
    const { app_version: _omitted, ...baseDaemonEvent } = daemonEvent();
    const missingVersionEvent = { ...baseDaemonEvent, event_id: '821526e6-e9a7-4c91-8ec4-72e869673599' };
    let eventsPulled = false;

    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.3.10',
      isOfficialBuild: false,
      endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      getDaemonConnection: () => ({ address: 'http://127.0.0.1:31234', token: 'local-token' }),
      isWindowActive: () => false,
      now: () => new Date('2026-12-26T06:00:00.000Z'),
      persistence: storage.persistence as TelemetryPersistence,
      fetchImpl: async (url, init) => {
        const target = String(url);
        if (target === 'http://127.0.0.1:8790/api/v1/public/desktop-usage') {
          usageBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return Response.json({ error: 0 });
        }
        if (target.includes('/telemetry/events?')) {
          const out = eventsPulled ? [] : [oldEvent, missingVersionEvent];
          eventsPulled = true;
          return Response.json({ events: out });
        }
        if (target.endsWith('/desktop-usage/events')) {
          eventBodies.push(decodeRequestJson(init));
          return Response.json({ error: 0 });
        }
        if (target.endsWith('/telemetry/events/ack')) {
          return Response.json({ acknowledged: 2 });
        }
        return Response.json({});
      }
    });

    await controller.reportNow();
    controller.dispose();

    const hist = usageBodies.find(body => body.usage_date === '2026-12-25');
    const today = usageBodies.find(body => body.usage_date === '2026-12-26');
    expect(hist?.app_version).toBe('3.3.8');
    expect(today?.app_version).toBe('3.3.10');

    expect(eventBodies).toHaveLength(1);
    const events = eventBodies[0]!.events as Array<{ event_id: string; app_version: string }>;
    expect(events.find(item => item.event_id === oldEvent.event_id)?.app_version).toBe('3.3.8');
    expect(events.find(item => item.event_id === missingVersionEvent.event_id)?.app_version).toBe('3.3.10');
  });

  it('reports dirty daily usage only on changes, supports inactive flush, and flushes dirty state within 2s on quit', async () => {
    const usagePosts: Array<Record<string, unknown>> = [];
    let currentTime = new Date('2026-12-31T02:00:00.000Z');
    let focused = false;
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      request.on('end', () => {
        if (request.url === '/api/v1/public/desktop-usage') {
          usagePosts.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"error":0}');
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const memory = memoryPersistence();
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.3.11',
      isOfficialBuild: false,
      endpointOverride: `http://127.0.0.1:${port}/api/v1/public/desktop-usage`,
      isWindowActive: () => focused,
      getSystemIdleTimeSeconds: () => 0,
      now: () => currentTime,
      activeIntervalMs: 30,
      reportIntervalMs: 60_000,
      inactiveFlushDebounceMs: 40,
      persistence: memory.persistence
    });
    try {
      // Initial launch produces 1 report.
      await controller.reportNow();
      expect(usagePosts).toHaveLength(1);
      expect(usagePosts[0]).toMatchObject({ usage_date: '2026-12-31', launch_count: 1, active_minutes: 0 });

      // Calling reportNow() again with zero changes sends 0 requests.
      await controller.reportNow();
      expect(usagePosts).toHaveLength(1);

      // Become active for one tick, then trigger debounced hide/blur flush -> 1 dirty report.
      focused = true;
      await vi.waitFor(() => {
        expect(JSON.parse(memory.read()).days[0].activeMinutes).toBeGreaterThanOrEqual(1);
      });
      focused = false;
      const beforeHide = usagePosts.length;
      controller.scheduleInactiveFlush();
      await vi.waitFor(() => expect(usagePosts.length).toBe(beforeHide + 1));
      expect(usagePosts.at(-1)?.active_minutes).toBeGreaterThanOrEqual(1);

      // One more active tick, then flushBeforeQuit() flushes the final change within <= 2s.
      const prevMinutes = Number(usagePosts.at(-1)?.active_minutes ?? 0);
      focused = true;
      await vi.waitFor(() => {
        expect(JSON.parse(memory.read()).days[0].activeMinutes).toBeGreaterThan(prevMinutes);
      });
      focused = false;
      const quitStart = Date.now();
      await controller.flushBeforeQuit(1_800);
      const quitElapsed = Date.now() - quitStart;
      expect(quitElapsed).toBeLessThanOrEqual(2_000);
      expect(Number(usagePosts.at(-1)?.active_minutes)).toBeGreaterThan(prevMinutes);
    } finally {
      controller.dispose();
      await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
  });

  it('bounds flushBeforeQuit by hard timeout and aborts hung in-flight requests without stalling quit', async () => {
    let aborted = false;
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.3.11',
      isOfficialBuild: false,
      endpointOverride: 'http://127.0.0.1:8790/api/v1/public/desktop-usage',
      isWindowActive: () => false,
      fetchImpl: async (_url, init) => await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        }, { once: true });
      }),
      persistence: memoryPersistence().persistence
    });
    const started = Date.now();
    await controller.flushBeforeQuit(250);
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(1_500);
    expect(aborted).toBe(true);
  });

  it('ignores idle >= 120s, counts background has_running_stage, handles cross-midnight DAU, and uploads auth immediately on daemon connect / login change', async () => {
    let currentTime = new Date('2026-12-31T15:58:00.000Z'); // 23:58 UTC+8 (2026-12-31)
    let focused = true;
    let idleSeconds = 180; // >= 120s -> must NOT count foreground active minute
    let daemonAuthState: 'signed_in' | 'signed_out' = 'signed_out';
    let hasRunningStage = false;
    const usagePosts: Array<Record<string, unknown>> = [];

    const daemon = createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      if (request.url === '/telemetry/activity-auth') {
        response.end(JSON.stringify({ auth_state: daemonAuthState, has_running_stage: hasRunningStage }));
      } else if (request.url?.startsWith('/telemetry/events') || request.url?.startsWith('/telemetry/task-events')) {
        response.end(JSON.stringify({ events: [] }));
      } else {
        response.end('{}');
      }
    });
    const admin = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      request.on('end', () => {
        if (request.url === '/api/v1/public/desktop-usage') {
          usagePosts.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"error":0}');
      });
    });
    await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    })));
    const daemonPort = (daemon.address() as AddressInfo).port;
    const adminPort = (admin.address() as AddressInfo).port;
    const memory = memoryPersistence();
    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.3.11',
      isOfficialBuild: false,
      endpointOverride: `http://127.0.0.1:${adminPort}/api/v1/public/desktop-usage`,
      getDaemonConnection: () => ({ address: `http://127.0.0.1:${daemonPort}`, token: 'local-token' }),
      isWindowActive: () => focused,
      getSystemIdleTimeSeconds: () => idleSeconds,
      now: () => currentTime,
      activeIntervalMs: 35,
      reportIntervalMs: 60_000,
      authChangeDebounceMs: 20,
      dirtyReportDebounceMs: 20,
      persistence: memory.persistence
    });

    try {
      await controller.reportNow();
      // Wait a couple ticks while idle >= 120s and no running stage -> activeMinutes must stay 0.
      await new Promise(resolve => setTimeout(resolve, 110));
      expect(JSON.parse(memory.read()).days[0].activeMinutes).toBe(0);

      // Daemon connects while signed_in -> immediately observes and reports seen_signed_in = true.
      daemonAuthState = 'signed_in';
      await controller.onDaemonConnected();
      await vi.waitFor(() => {
        expect(usagePosts.some(post => post.usage_date === '2026-12-31' && post.seen_signed_in === true)).toBe(true);
      });

      // Cross midnight to 2027-01-01 (00:05 UTC+8), window hidden/unfocused, background stage running.
      currentTime = new Date('2026-12-31T16:05:00.000Z');
      focused = false;
      idleSeconds = 300;
      hasRunningStage = true;

      await vi.waitFor(() => {
        const stored = JSON.parse(memory.read()) as { days: Array<{ date: string; launchCount: number; activeMinutes: number; seenSignedIn?: boolean }> };
        const nextDay = stored.days.find(day => day.date === '2027-01-01');
        expect(nextDay).toBeDefined();
        expect(nextDay!.launchCount).toBe(0);
        expect(nextDay!.activeMinutes).toBeGreaterThanOrEqual(1);
        expect(nextDay!.seenSignedIn).toBe(true);
      });

      await controller.reportNow();
      expect(usagePosts).toContainEqual(expect.objectContaining({
        usage_date: '2027-01-01',
        launch_count: 0,
        seen_signed_in: true
      }));
    } finally {
      controller.dispose();
      await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
        server.close(err => err ? reject(err) : resolve());
      })));
    }
  });

  it('drains 60 task events in 20-event gzip batches over real HTTP even with an 8s remote latency per batch', async () => {
    const queue = Array.from({ length: 60 }, (_, index) => ({
      event_id: `821526e6-e9a7-4c91-8ec4-${String(index + 1).padStart(12, '0')}`,
      event_type: 'stage_finished',
      occurred_at: '2026-12-31T02:00:00.000Z',
      task_id: `creator_job_${Math.floor(index / 3) + 1}`,
      stage_id: 'subtitle',
      attempt_id: `stage_run_${index + 1}`,
      feature: 'video-translation',
      execution_mode: 'official_gateway',
      outcome: 'succeeded',
      duration_ms: 1200
    }));
    const remaining = new Map(queue.map(event => [event.event_id, event]));
    const receivedBatches: Array<{ size: number; gzipped: boolean; ids: string[] }> = [];
    const seenEventIds = new Set<string>();
    let duplicateCount = 0;

    const daemon = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      request.on('end', () => {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        if (request.url?.startsWith('/telemetry/task-events?')) {
          const url = new URL(request.url, 'http://127.0.0.1');
          const limit = Number(url.searchParams.get('limit') ?? '50');
          response.end(JSON.stringify({ events: [...remaining.values()].slice(0, limit) }));
        } else if (request.url === '/telemetry/task-events/ack') {
          const { event_ids } = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { event_ids: string[] };
          let count = 0;
          for (const id of event_ids) {
            if (remaining.delete(id)) count += 1;
          }
          response.end(JSON.stringify({ acknowledged: count }));
        } else if (request.url?.startsWith('/telemetry/events?')) {
          response.end(JSON.stringify({ events: [] }));
        } else {
          response.end('{}');
        }
      });
    });

    const admin = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', chunk => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); });
      request.on('end', () => {
        if (request.url === '/api/v1/public/desktop-usage/task-events') {
          const raw = Buffer.concat(chunks);
          const gzipped = request.headers['content-encoding'] === 'gzip';
          const decoded = gzipped ? gunzipSync(raw).toString('utf8') : raw.toString('utf8');
          const payload = JSON.parse(decoded) as { events: Array<{ event_id: string }> };
          const ids = payload.events.map(event => event.event_id);
          for (const id of ids) {
            if (seenEventIds.has(id)) duplicateCount += 1;
            seenEventIds.add(id);
          }
          receivedBatches.push({ size: ids.length, gzipped, ids });
          // Simulate 8s public network latency per batch (> old 5s timeout deadlock).
          setTimeout(() => {
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify({ error: 0, data: { acknowledged_event_ids: ids } }));
          }, 8_000);
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"error":0}');
      });
    });

    await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    })));
    const daemonPort = (daemon.address() as AddressInfo).port;
    const adminPort = (admin.address() as AddressInfo).port;

    const controller = startDesktopTelemetry({
      path: '/virtual/telemetry.json',
      settings: memorySettings(),
      logger: logger(),
      appVersion: '3.3.11',
      isOfficialBuild: false,
      endpointOverride: `http://127.0.0.1:${adminPort}/api/v1/public/desktop-usage`,
      getDaemonConnection: () => ({ address: `http://127.0.0.1:${daemonPort}`, token: 'local-token' }),
      isWindowActive: () => false,
      eventReportIntervalMs: 60_000,
      reportIntervalMs: 60_000,
      persistence: memoryPersistence().persistence
    });

    try {
      await controller.reportNow();
      expect(remaining.size).toBe(0);
      expect(receivedBatches).toHaveLength(3);
      expect(receivedBatches.map(batch => batch.size)).toEqual([20, 20, 20]);
      expect(receivedBatches.every(batch => batch.gzipped)).toBe(true);
      expect(seenEventIds.size).toBe(60);
      expect(duplicateCount).toBe(0);
    } finally {
      controller.dispose();
      await Promise.all([daemon, admin].map(server => new Promise<void>((resolve, reject) => {
        server.close(err => err ? reject(err) : resolve());
      })));
    }
  }, 40_000);
});
