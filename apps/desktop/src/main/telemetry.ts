import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { DesktopLogger } from './logger.js';
import type { SettingsStore } from './settings-store.js';

const DEFAULT_TELEMETRY_URL = 'https://admin.clawee.work/api/v1/public/desktop-usage';
const ACTIVE_INTERVAL_MS = 60_000;
const REPORT_INTERVAL_MS = 60_000;
const EVENT_REPORT_INTERVAL_MS = 60_000;
const LOCAL_DAEMON_TIMEOUT_MS = 3_000;
const REMOTE_REPORT_TIMEOUT_MS = 25_000;
const QUIT_FLUSH_TIMEOUT_MS = 1_800;
const INACTIVE_FLUSH_DEBOUNCE_MS = 30_000;
const AUTH_CHANGE_DEBOUNCE_MS = 500;
const DIRTY_REPORT_DEBOUNCE_MS = 500;
const SYSTEM_IDLE_THRESHOLD_SECONDS = 120;
const EVENT_BATCH_SIZE = 20;
const MAX_TASK_TRACE_BATCHES_PER_RUN = 5;
const TASK_TRACE_DRAIN_BUDGET_MS = 45_000;
const GZIP_MIN_BYTES = 512;

type TelemetryDay = {
  date: string;
  launchCount: number;
  activeMinutes: number;
  appVersion?: string;
  seenSignedIn?: true;
  seenSignedOut?: true;
};

type ReportedDaySnapshot = {
  launchCount: number;
  activeMinutes: number;
  seenSignedIn: boolean;
  seenSignedOut: boolean;
  appVersion: string;
};

type TelemetryState = {
  days: TelemetryDay[];
};

export type TelemetryPersistence = {
  read(path: string): string;
  writeAtomic(path: string, contents: string): void;
};

export type DesktopTelemetryController = {
  enable(): Promise<void>;
  setEnabled(enabled: boolean): Promise<void>;
  onDaemonConnected(): Promise<void>;
  notifyAuthStateChanged(): void;
  scheduleInactiveFlush(): void;
  reportNow(): Promise<void>;
  flushBeforeQuit(timeoutMs?: number): Promise<void>;
  stop(): Promise<void>;
  resume(): void;
  dispose(): void;
};

export function startDesktopTelemetry(input: {
  path: string;
  settings: SettingsStore;
  logger: DesktopLogger;
  appVersion: string;
  isOfficialBuild: boolean;
  isWindowActive(): boolean;
  getSystemIdleTimeSeconds?(): number;
  getDaemonConnection?(): { address: string; token: string } | undefined;
  endpointOverride?: string;
  platform?: NodeJS.Platform;
  architecture?: string;
  now?(): Date;
  fetchImpl?: typeof fetch;
  persistence?: TelemetryPersistence;
  activeIntervalMs?: number;
  reportIntervalMs?: number;
  eventReportIntervalMs?: number;
  localTimeoutMs?: number;
  remoteTimeoutMs?: number;
  inactiveFlushDebounceMs?: number;
  authChangeDebounceMs?: number;
  dirtyReportDebounceMs?: number;
  quitFlushTimeoutMs?: number;
  taskTraceMaxBatches?: number;
  taskTraceDrainBudgetMs?: number;
  gzipMinBytes?: number;
}): DesktopTelemetryController {
  const now = input.now ?? (() => new Date());
  const store = createTelemetryStore(input.path, input.persistence);
  const endpoint = resolveTelemetryEndpoint(input.endpointOverride, input.isOfficialBuild);
  const eventsEndpoint = endpoint === undefined ? undefined : resolveTelemetryEventsEndpoint(endpoint);
  const fetchImpl = input.fetchImpl ?? fetch;
  const localTimeoutMs = input.localTimeoutMs ?? LOCAL_DAEMON_TIMEOUT_MS;
  const remoteTimeoutMs = input.remoteTimeoutMs ?? REMOTE_REPORT_TIMEOUT_MS;
  const inactiveFlushDebounceMs = input.inactiveFlushDebounceMs ?? INACTIVE_FLUSH_DEBOUNCE_MS;
  const authChangeDebounceMs = input.authChangeDebounceMs ?? AUTH_CHANGE_DEBOUNCE_MS;
  const dirtyReportDebounceMs = input.dirtyReportDebounceMs ?? DIRTY_REPORT_DEBOUNCE_MS;
  const quitFlushTimeoutMs = input.quitFlushTimeoutMs ?? QUIT_FLUSH_TIMEOUT_MS;
  const taskTraceMaxBatches = Math.max(1, input.taskTraceMaxBatches ?? MAX_TASK_TRACE_BATCHES_PER_RUN);
  const taskTraceDrainBudgetMs = Math.max(1_000, input.taskTraceDrainBudgetMs ?? TASK_TRACE_DRAIN_BUDGET_MS);
  const gzipMinBytes = input.gzipMinBytes ?? GZIP_MIN_BYTES;
  let launchRecorded = false;
  let stopped = false;
  let dailyReportQueue = Promise.resolve();
  let eventReportQueue = Promise.resolve();
  let settingQueue = Promise.resolve();
  const inFlightControllers = new Set<AbortController>();
  const lastReportedSnapshots = new Map<string, ReportedDaySnapshot>();
  let activeTimer: NodeJS.Timeout | undefined;
  let reportTimer: NodeJS.Timeout | undefined;
  let eventReportTimer: NodeJS.Timeout | undefined;
  let inactiveFlushTimer: NodeJS.Timeout | undefined;
  let authChangeTimer: NodeJS.Timeout | undefined;
  let dirtyReportTimer: NodeJS.Timeout | undefined;
  let traceReport: AbortController | undefined;
  let traceReportWork: Promise<void> | undefined;
  let authSample: AbortController | undefined;
  let authResamplePending = false;

  const installId = () => {
    const existing = input.settings.read().telemetryInstallId;
    if (existing !== undefined) return existing;
    const created = randomUUID();
    input.settings.update({ telemetryInstallId: created });
    return created;
  };
  const readSystemIdleSeconds = (): number => {
    if (input.getSystemIdleTimeSeconds === undefined) return 0;
    try {
      const value = input.getSystemIdleTimeSeconds();
      return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
    } catch {
      return 0;
    }
  };
  const isForegroundActive = (): boolean => (
    input.isWindowActive() && readSystemIdleSeconds() < SYSTEM_IDLE_THRESHOLD_SECONDS
  );
  const snapshotForDay = (day: TelemetryDay): ReportedDaySnapshot => ({
    launchCount: day.launchCount,
    activeMinutes: day.activeMinutes,
    seenSignedIn: day.seenSignedIn === true,
    seenSignedOut: day.seenSignedOut === true,
    appVersion: day.appVersion ?? input.appVersion
  });
  const isDayDirty = (day: TelemetryDay, today: string): boolean => {
    if (day.date < today) return true;
    const previous = lastReportedSnapshots.get(day.date);
    if (previous === undefined) return true;
    const current = snapshotForDay(day);
    return previous.launchCount !== current.launchCount
      || previous.activeMinutes !== current.activeMinutes
      || previous.seenSignedIn !== current.seenSignedIn
      || previous.seenSignedOut !== current.seenSignedOut
      || previous.appVersion !== current.appVersion;
  };
  const encodeRemoteJsonPayload = (value: unknown): { body: BodyInit; headers: Record<string, string> } => {
    const raw = JSON.stringify(value);
    const rawBuffer = Buffer.from(raw, 'utf8');
    if (rawBuffer.byteLength >= gzipMinBytes) {
      const compressed = gzipSync(rawBuffer);
      if (compressed.byteLength < rawBuffer.byteLength) {
        return {
          body: Uint8Array.from(compressed),
          headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }
        };
      }
    }
    return { body: raw, headers: { 'Content-Type': 'application/json' } };
  };
  const fetchWithTimeout = async (
    url: string | URL,
    init: RequestInit,
    timeoutMs: number,
    parentController?: AbortController
  ): Promise<Response> => {
    const controller = new AbortController();
    inFlightControllers.add(controller);
    const onParentAbort = () => controller.abort(parentController?.signal.reason);
    if (parentController !== undefined) {
      if (parentController.signal.aborted) controller.abort(parentController.signal.reason);
      else parentController.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([controller.signal, timeoutSignal]);
    try {
      return await fetchImpl(url, { ...init, signal });
    } finally {
      if (parentController !== undefined) {
        parentController.signal.removeEventListener('abort', onParentAbort);
      }
      inFlightControllers.delete(controller);
    }
  };
  const abortInFlight = () => {
    for (const controller of inFlightControllers) controller.abort();
    inFlightControllers.clear();
    traceReport?.abort();
    authSample?.abort();
  };
  const recordLaunch = () => {
    if (launchRecorded || !input.settings.read().telemetryEnabled) return;
    launchRecorded = true;
    store.incrementLaunch(usageDate(now()), input.appVersion);
  };
  const scheduleDirtyReport = (delayMs = dirtyReportDebounceMs) => {
    if (stopped || !input.settings.read().telemetryEnabled || endpoint === undefined) return;
    if (dirtyReportTimer !== undefined) clearTimeout(dirtyReportTimer);
    dirtyReportTimer = setTimeout(() => {
      dirtyReportTimer = undefined;
      void sendDailyReportsQueued();
    }, delayMs);
    dirtyReportTimer.unref();
  };
  const sampleActivityAuth = async (
    date: string,
    options: { countRunningStage?: boolean; triggerDirtyReport?: boolean } = {}
  ): Promise<void> => {
    if (!endpoint || stopped) return;
    if (authSample) {
      authResamplePending = true;
      return;
    }
    const connection = input.getDaemonConnection?.();
    if (!connection || !input.settings.read().telemetryEnabled) return;
    const controller = new AbortController();
    authSample = controller;
    inFlightControllers.add(controller);
    try {
      const response = await fetchWithTimeout(
        `${connection.address.replace(/\/+$/, '')}/telemetry/activity-auth`,
        { headers: { Authorization: `Bearer ${connection.token}` } },
        localTimeoutMs,
        controller
      );
      if (!response.ok) return;
      const payload = await response.json() as {
        auth_state?: unknown;
        has_running_stage?: unknown;
        last_task_activity_at?: unknown;
      };
      if (stopped || controller.signal.aborted || !input.settings.read().telemetryEnabled) return;
      const currentDate = usageDate(now());
      let mutated = false;
      if (options.countRunningStage && payload.has_running_stage === true) {
        store.incrementActiveMinute(currentDate, input.appVersion);
        mutated = true;
      } else if (
        typeof payload.last_task_activity_at === 'string'
        && !Number.isNaN(Date.parse(payload.last_task_activity_at))
        && usageDate(new Date(payload.last_task_activity_at)) === currentDate
      ) {
        if (store.ensureActiveDay(currentDate, input.appVersion)) {
          mutated = true;
        }
      }
      const state = payload.auth_state;
      if (state === 'signed_in' || state === 'signed_out') {
        const targetDate = currentDate === date ? date : currentDate;
        if (store.observeAuth(targetDate, state)) {
          mutated = true;
        }
      }
      if (mutated && options.triggerDirtyReport) {
        scheduleDirtyReport();
      }
    } catch { /* Telemetry must not affect activity. */ }
    finally {
      inFlightControllers.delete(controller);
      if (authSample === controller) authSample = undefined;
      if (authResamplePending && !stopped && input.settings.read().telemetryEnabled) {
        authResamplePending = false;
        void sampleActivityAuth(usageDate(now()), { triggerDirtyReport: true });
      }
    }
  };
  const sendReports = async () => {
    if (stopped || !input.settings.read().telemetryEnabled || endpoint === undefined) return;
    const currentInstallId = installId();
    const today = usageDate(now());
    const days = store.readDays(today);
    const activeDates = new Set(days.map(day => day.date));
    for (const knownDate of lastReportedSnapshots.keys()) {
      if (!activeDates.has(knownDate)) lastReportedSnapshots.delete(knownDate);
    }
    for (const day of days) {
      if (stopped) return;
      if (!isDayDirty(day, today)) continue;
      const controller = new AbortController();
      inFlightControllers.add(controller);
      try {
        const report = {
          install_id: currentInstallId, usage_date: day.date, launch_count: day.launchCount,
          active_minutes: day.activeMinutes, app_version: day.appVersion ?? input.appVersion,
          operating_system: input.platform ?? process.platform, architecture: input.architecture ?? process.arch
        };
        const identity = { ...(day.seenSignedIn ? { seen_signed_in: true } : {}), ...(day.seenSignedOut ? { seen_signed_out: true } : {}) };
        const send = (body: typeof report) => fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(body)
        }, remoteTimeoutMs, controller);
        let response = await send({ ...report, ...identity });
        let invalidPayload = await invalidTelemetryPayload(response);
        if (day.launchCount === 0 && invalidPayload) continue;
        if ((day.seenSignedIn || day.seenSignedOut) && invalidPayload && !controller.signal.aborted) {
          response = await send(report);
          invalidPayload = await invalidTelemetryPayload(response);
        }
        if (!response.ok || invalidPayload) {
          input.logger.warnRateLimited(
            'desktop-telemetry-report',
            'Desktop telemetry report was rejected',
            { status: response.status },
            REPORT_INTERVAL_MS
          );
          return;
        }
        if (day.date < today) {
          store.removeReportedHistory(day.date, today);
          lastReportedSnapshots.delete(day.date);
        } else {
          lastReportedSnapshots.set(day.date, snapshotForDay(day));
        }
      } catch (error) {
        if (stopped) return;
        input.logger.warnRateLimited(
          'desktop-telemetry-report',
          'Desktop telemetry report failed',
          { message: error instanceof Error ? error.message : String(error) },
          REPORT_INTERVAL_MS
        );
        return;
      } finally {
        inFlightControllers.delete(controller);
      }
    }
  };
  const sendEventReports = async () => {
    const connection = input.getDaemonConnection?.();
    if (stopped || !input.settings.read().telemetryEnabled || eventsEndpoint === undefined || connection === undefined) return;
    const daemonBase = connection.address.replace(/\/+$/, '');
    try {
      const pulled = await fetchWithTimeout(
        `${daemonBase}/telemetry/events?limit=${EVENT_BATCH_SIZE}`,
        { headers: { Accept: 'application/json', Authorization: `Bearer ${connection.token}` } },
        localTimeoutMs
      );
      if (!pulled.ok || stopped || !input.settings.read().telemetryEnabled) return;
      const payload = await pulled.json() as unknown;
      if (!isRecord(payload) || !Array.isArray(payload.events)) return;
      const events = payload.events.slice(0, EVENT_BATCH_SIZE).flatMap(event => {
        const sanitized = sanitizeDaemonTelemetryEvent(event, {
          installId: installId(),
          appVersion: input.appVersion,
          platform: input.platform ?? process.platform,
          architecture: input.architecture ?? process.arch
        });
        return sanitized === undefined ? [] : [sanitized];
      });
      if (events.length === 0 || stopped || !input.settings.read().telemetryEnabled) return;
      const postEvents = (batchEvents: Array<Record<string, unknown>>) => {
        const encoded = encodeRemoteJsonPayload({ install_id: installId(), events: batchEvents });
        return fetchWithTimeout(eventsEndpoint, {
          method: 'POST',
          headers: { Accept: 'application/json', ...encoded.headers },
          body: encoded.body
        }, remoteTimeoutMs);
      };
      let sent = await postEvents(events);
      if (!sent.ok && [400, 413, 422].includes(sent.status) && events.some(event => (
        isRecord(event.failure) && event.failure.diagnostic !== undefined
      ))) {
        const basicEvents = events.map(event => {
          if (!isRecord(event.failure)) return event;
          const { diagnostic: _discarded, ...failure } = event.failure;
          return { ...event, failure };
        });
        sent = await postEvents(basicEvents);
      }
      if (!sent.ok || stopped || !input.settings.read().telemetryEnabled) return;
      const acknowledged = await fetchWithTimeout(`${daemonBase}/telemetry/events/ack`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${connection.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ event_ids: events.map(event => event.event_id) })
      }, localTimeoutMs);
      if (!acknowledged.ok) {
        input.logger.warnRateLimited(
          'desktop-telemetry-events',
          'Desktop telemetry event acknowledgment was rejected',
          { status: acknowledged.status },
          EVENT_REPORT_INTERVAL_MS
        );
      }
    } catch (error) {
      if (stopped) return;
      input.logger.warnRateLimited(
        'desktop-telemetry-events',
        'Desktop telemetry event delivery failed',
        { message: error instanceof Error ? error.message : String(error) },
        EVENT_REPORT_INTERVAL_MS
      );
    }
  };
  const sendTaskTrace = async (options?: { maxBatches?: number; budgetMs?: number }) => {
    const connection = input.getDaemonConnection?.();
    if (!endpoint || !connection || stopped || !input.settings.read().telemetryEnabled) return;
    if (traceReportWork !== undefined) return traceReportWork;
    const controller = new AbortController();
    traceReport = controller;
    inFlightControllers.add(controller);
    const daemon = connection.address.replace(/\/+$/, '');
    const daemonHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${connection.token}` };
    const enabled = () => !stopped && input.settings.read().telemetryEnabled && !controller.signal.aborted;
    const maxBatches = Math.max(1, options?.maxBatches ?? taskTraceMaxBatches);
    const budgetMs = Math.max(1_000, options?.budgetMs ?? taskTraceDrainBudgetMs);
    const startedAt = Date.now();
    const url = new URL(endpoint);
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/task-events`;
    const extensionFields = ['auth_state', 'account_id', 'payment_state', 'execution_mode', 'translation_source'];
    const work = (async () => {
      try {
        for (let batchIndex = 0; batchIndex < maxBatches; batchIndex += 1) {
          if (!enabled()) return;
          if (batchIndex > 0 && Date.now() - startedAt >= budgetMs) return;
          const pulled = await fetchWithTimeout(
            `${daemon}/telemetry/task-events?limit=${EVENT_BATCH_SIZE}`,
            { headers: daemonHeaders },
            localTimeoutMs,
            controller
          );
          if (!pulled.ok || !enabled()) return;
          const batch = await pulled.json() as { events?: unknown };
          if (!Array.isArray(batch.events) || batch.events.length === 0 || !enabled()) return;
          const events = batch.events.slice(0, EVENT_BATCH_SIZE);
          const today = usageDate(now());
          if (events.some(event => isRecord(event)
            && (event.event_type === 'task_started' || event.event_type === 'stage_started')
            && typeof event.occurred_at === 'string'
            && !Number.isNaN(Date.parse(event.occurred_at))
            && usageDate(new Date(event.occurred_at)) === today)) {
            if (store.ensureActiveDay(today, input.appVersion)) scheduleDirtyReport();
          }
          const send = (payload: unknown[]) => {
            const encoded = encodeRemoteJsonPayload({
              install_id: installId(),
              app_version: input.appVersion,
              operating_system: input.platform ?? process.platform,
              events: payload
            });
            return fetchWithTimeout(url, {
              method: 'POST',
              headers: { Accept: 'application/json', ...encoded.headers },
              body: encoded.body
            }, remoteTimeoutMs, controller);
          };
          let sent = await send(events);
          if (enabled() && events.some(event => isRecord(event) && extensionFields.some(field => Object.hasOwn(event, field))) && await invalidTelemetryPayload(sent) && enabled()) {
            sent = await send(events.map(event => isRecord(event) ? Object.fromEntries(Object.entries(event).filter(([key]) => !extensionFields.includes(key))) : event));
          }
          if (!sent.ok || !enabled()) return;
          const receipt = await sent.json() as { error?: unknown; data?: { acknowledged_event_ids?: unknown } };
          if (receipt.error !== 0 || !Array.isArray(receipt.data?.acknowledged_event_ids) || !enabled()) return;
          const batchIDs = new Set(events.filter(isRecord).map(event => event.event_id));
          const ids = receipt.data.acknowledged_event_ids.filter(id => typeof id === 'string' && batchIDs.has(id));
          if (ids.length === 0) return;
          const acked = await fetchWithTimeout(`${daemon}/telemetry/task-events/ack`, {
            method: 'POST',
            headers: daemonHeaders,
            body: JSON.stringify({ event_ids: ids })
          }, localTimeoutMs, controller);
          if (!acked.ok || !enabled()) return;
          if (events.length < EVENT_BATCH_SIZE || ids.length < events.length) return;
        }
      } catch { /* Telemetry is best effort. */ }
      finally {
        inFlightControllers.delete(controller);
        if (traceReport === controller) {
          traceReport = undefined;
          traceReportWork = undefined;
        }
      }
    })();
    traceReportWork = work;
    return work;
  };
  const sendDailyReportsQueued = () => {
    const work = dailyReportQueue.then(sendReports);
    dailyReportQueue = work.catch(() => undefined);
    return work;
  };
  const sendEventReportsQueued = () => {
    const work = eventReportQueue.then(sendEventReports);
    eventReportQueue = work.catch(() => undefined);
    return work;
  };
  const reportNow = async () => {
    await Promise.all([
      sendDailyReportsQueued(),
      sendEventReportsQueued(),
      sendTaskTrace()
    ]);
  };
  const reportEventsNow = () => {
    void sendTaskTrace().catch(() => undefined);
    return sendEventReportsQueued();
  };
  const clearPeriodicTimers = () => {
    clearInterval(activeTimer);
    clearInterval(reportTimer);
    clearInterval(eventReportTimer);
    clearTimeout(inactiveFlushTimer);
    clearTimeout(authChangeTimer);
    clearTimeout(dirtyReportTimer);
    activeTimer = undefined;
    reportTimer = undefined;
    eventReportTimer = undefined;
    inactiveFlushTimer = undefined;
    authChangeTimer = undefined;
    dirtyReportTimer = undefined;
  };
  const clearTimers = () => {
    clearPeriodicTimers();
    abortInFlight();
  };
  const startTimers = () => {
    activeTimer = setInterval(() => {
      if (!input.settings.read().telemetryEnabled) return;
      const date = usageDate(now());
      const foregroundActive = isForegroundActive();
      if (foregroundActive) {
        store.incrementActiveMinute(date, input.appVersion);
      }
      void sampleActivityAuth(date, {
        countRunningStage: !foregroundActive,
        triggerDirtyReport: true
      });
    }, input.activeIntervalMs ?? ACTIVE_INTERVAL_MS);
    activeTimer.unref();
    reportTimer = setInterval(() => void sendDailyReportsQueued(), input.reportIntervalMs ?? REPORT_INTERVAL_MS);
    reportTimer.unref();
    eventReportTimer = setInterval(() => void reportEventsNow(), input.eventReportIntervalMs ?? EVENT_REPORT_INTERVAL_MS);
    eventReportTimer.unref();
  };

  recordLaunch();
  void reportNow();
  startTimers();

  return {
    async enable() {
      recordLaunch();
      await reportNow();
    },
    setEnabled(enabled) {
      if (!enabled) abortInFlight();
      const work = settingQueue.then(async () => {
        const connection = input.getDaemonConnection?.();
        if (connection !== undefined) {
          try {
            const response = await fetchWithTimeout(`${connection.address.replace(/\/+$/, '')}/telemetry/enabled`, {
              method: 'POST',
              headers: { Accept: 'application/json', Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ enabled })
            }, localTimeoutMs);
            if (!response.ok) input.logger.warn('Could not synchronize telemetry setting', { status: response.status });
          } catch (error) {
            input.logger.warn('Could not synchronize telemetry setting', { message: error instanceof Error ? error.message : String(error) });
          }
        }
        if (enabled && input.settings.read().telemetryEnabled) {
          await sampleActivityAuth(usageDate(now()), { triggerDirtyReport: false });
          await reportNow();
        }
      });
      settingQueue = work.catch(() => undefined);
      return work;
    },
    async onDaemonConnected() {
      if (stopped || !input.settings.read().telemetryEnabled) return;
      await sampleActivityAuth(usageDate(now()), { triggerDirtyReport: false });
      await reportNow();
    },
    notifyAuthStateChanged() {
      if (stopped || !input.settings.read().telemetryEnabled || endpoint === undefined) return;
      if (authChangeTimer !== undefined) clearTimeout(authChangeTimer);
      authChangeTimer = setTimeout(() => {
        authChangeTimer = undefined;
        void sampleActivityAuth(usageDate(now()), { triggerDirtyReport: true });
      }, authChangeDebounceMs);
      authChangeTimer.unref();
    },
    scheduleInactiveFlush() {
      if (stopped || !input.settings.read().telemetryEnabled || endpoint === undefined) return;
      if (inactiveFlushTimer !== undefined) clearTimeout(inactiveFlushTimer);
      inactiveFlushTimer = setTimeout(() => {
        inactiveFlushTimer = undefined;
        void reportNow();
      }, inactiveFlushDebounceMs);
      inactiveFlushTimer.unref();
    },
    reportNow,
    async flushBeforeQuit(timeoutMs = quitFlushTimeoutMs) {
      if (stopped) return;
      clearPeriodicTimers();
      if (!input.settings.read().telemetryEnabled || endpoint === undefined) {
        stopped = true;
        abortInFlight();
        return;
      }
      const boundedTimeout = Math.max(100, timeoutMs);
      const flushWork = Promise.allSettled([
        sendDailyReportsQueued(),
        sendEventReportsQueued(),
        sendTaskTrace({ maxBatches: 2, budgetMs: boundedTimeout })
      ]).then(() => undefined);
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          flushWork,
          new Promise<void>(resolve => {
            timer = setTimeout(resolve, boundedTimeout);
            timer.unref();
          })
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        stopped = true;
        clearTimers();
      }
    },
    async stop() {
      if (!stopped) {
        stopped = true;
        clearTimers();
      }
    },
    resume() {
      if (!stopped) return;
      stopped = false;
      startTimers();
    },
    dispose() {
      if (stopped) return;
      stopped = true;
      clearTimers();
    }
  };
}

export function resolveTelemetryEndpoint(
  override: string | undefined,
  isOfficialBuild: boolean
): string | undefined {
  const value = override?.trim() || (isOfficialBuild ? DEFAULT_TELEMETRY_URL : '');
  if (value === '') return undefined;
  try {
    const url = new URL(value);
    const localDevelopment = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
    if (url.protocol !== 'https:' && !(localDevelopment && url.protocol === 'http:')) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

export function resolveTelemetryEventsEndpoint(endpoint: string): string {
  const url = new URL(endpoint);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/events`;
  return url.toString();
}

export function createTelemetryStore(
  path: string,
  persistence: TelemetryPersistence = fileTelemetryPersistence
) {
  let state = readTelemetryState(path, persistence);
  const write = () => persistence.writeAtomic(path, `${JSON.stringify(state, null, 2)}\n`);
  const updateDay = (
    date: string,
    update: (value: TelemetryDay) => TelemetryDay
  ) => {
    const existing = state.days.find(item => item.date === date);
    const updated = update(existing ?? { date, launchCount: 0, activeMinutes: 0 });
    state = {
      days: existing === undefined
        ? [...state.days, updated]
        : state.days.map(item => item.date === date ? updated : item)
    };
  };
  const prune = (today: string) => {
    const minimum = new Date(`${today}T00:00:00Z`);
    minimum.setUTCDate(minimum.getUTCDate() - 31);
    const minimumDate = minimum.toISOString().slice(0, 10);
    state = {
      days: state.days.filter(item => item.date >= minimumDate && item.date <= today)
    };
  };
  return {
    incrementLaunch(date: string, appVersion?: string) {
      const normalizedVersion = appVersion?.trim();
      updateDay(date, value => ({
        ...value,
        launchCount: value.launchCount + 1,
        ...(normalizedVersion ? { appVersion: normalizedVersion } : {})
      }));
      prune(date);
      write();
    },
    incrementActiveMinute(date: string, appVersion?: string) {
      const normalizedVersion = appVersion?.trim();
      updateDay(date, value => ({
        ...value,
        activeMinutes: Math.min(1440, value.activeMinutes + 1),
        ...(normalizedVersion ? { appVersion: normalizedVersion } : {})
      }));
      prune(date);
      write();
    },
    ensureActiveDay(date: string, appVersion?: string): boolean {
      const existing = state.days.find(item => item.date === date);
      if (existing !== undefined && (existing.launchCount > 0 || existing.activeMinutes > 0)) {
        return false;
      }
      const normalizedVersion = appVersion?.trim();
      updateDay(date, value => ({
        ...value,
        activeMinutes: Math.max(1, value.activeMinutes),
        ...(normalizedVersion ? { appVersion: normalizedVersion } : {})
      }));
      prune(date);
      write();
      return true;
    },
    observeAuth(date: string, auth: 'signed_in' | 'signed_out'): boolean {
      const key = auth === 'signed_in' ? 'seenSignedIn' : 'seenSignedOut';
      const previous = state.days.find(item => item.date === date);
      if (!previous || previous[key]) return false;
      updateDay(date, value => ({ ...value, [key]: true }));
      write();
      return true;
    },
    readDays(today: string): TelemetryDay[] {
      prune(today);
      return state.days
        .filter(item => item.launchCount > 0 || item.activeMinutes > 0)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(item => ({ ...item }));
    },
    removeReportedHistory(date: string, today: string) {
      if (date >= today) return;
      const remaining = state.days.filter(item => item.date !== date);
      if (remaining.length === state.days.length) return;
      state = { days: remaining };
      write();
    }
  };
}

function usageDate(now: Date): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function safeAppVersion(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) return undefined;
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(trimmed) ? trimmed : undefined;
}

function readTelemetryState(
  path: string,
  persistence: TelemetryPersistence
): TelemetryState {
  try {
    const value = JSON.parse(persistence.read(path)) as unknown;
    if (!isRecord(value) || !Array.isArray(value.days)) return { days: [] };
    return {
      days: value.days.flatMap(item => {
        if (
          !isRecord(item)
          || typeof item.date !== 'string'
          || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)
          || !Number.isInteger(item.launchCount)
          || (item.launchCount as number) < 0
          || !Number.isInteger(item.activeMinutes)
          || (item.activeMinutes as number) < 0
        ) {
          return [];
        }
        return [{
          date: item.date,
          launchCount: Math.min(10_000, item.launchCount as number),
          activeMinutes: Math.min(1440, item.activeMinutes as number),
          ...(safeAppVersion(item.appVersion) ? { appVersion: safeAppVersion(item.appVersion) } : {}),
          ...(item.seenSignedIn === true ? { seenSignedIn: true as const } : {}),
          ...(item.seenSignedOut === true ? { seenSignedOut: true as const } : {})
        }];
      })
    };
  } catch {
    return { days: [] };
  }
}

async function invalidTelemetryPayload(response: Response): Promise<boolean> {
  if (response.status === 400) return true;
  if (!(response.headers.get('Content-Type') ?? '').includes('application/json')) return false;
  try { return (await response.clone().json() as { error?: unknown })?.error === 1001; }
  catch { return false; }
}

function sanitizeDaemonTelemetryEvent(
  value: unknown,
  metadata: { installId: string; appVersion: string; platform: string; architecture: string }
): (Record<string, unknown> & { event_id: string }) | undefined {
  if (!isRecord(value)
    || typeof value.event_id !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.event_id)
    || (value.event_type !== 'task_started' && value.event_type !== 'task_finished')
    || !validIso(value.occurred_at)
    || !safeEventText(value.task_id, 256)
    || !safeEventText(value.attempt_id, 256)
    || !safeEventText(value.feature, 128)
    || !['signed_in', 'signed_out', 'unknown'].includes(String(value.auth_state))
    || !['recharged', 'not_recharged', 'pending', 'unknown'].includes(String(value.recharge_state))
    || !validIso(value.account_state_observed_at)) return undefined;
  if (value.outcome !== undefined && ![
    'succeeded', 'partial_success', 'failed', 'needs_input', 'canceled', 'interrupted', 'unknown'
  ].includes(String(value.outcome))) return undefined;
  const event: Record<string, unknown> & { event_id: string } = {
    event_id: value.event_id,
    event_type: value.event_type,
    occurred_at: value.occurred_at,
    task_id: value.task_id,
    attempt_id: value.attempt_id,
    feature: value.feature,
    ...(safeEventText(value.user_id, 128) && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(String(value.user_id))
      ? { user_id: value.user_id } : {}),
    ...(value.outcome === undefined ? {} : { outcome: value.outcome }),
    auth_state: value.auth_state,
    recharge_state: value.recharge_state,
    account_state_observed_at: value.account_state_observed_at,
    app_version: safeAppVersion(value.app_version) ?? metadata.appVersion,
    operating_system: metadata.platform,
    architecture: metadata.architecture
  };
  if (safeNonNegativeInteger(value.duration_ms) !== undefined) event.duration_ms = value.duration_ms;
  if (isRecord(value.failure)) event.failure = sanitizeDaemonFailure(value.failure);
  return event;
}

function sanitizeDaemonFailure(value: Record<string, unknown>): Record<string, unknown> {
  const failure: Record<string, unknown> = {};
  const diagnostic = sanitizeDaemonDiagnostic(value.diagnostic);
  if (diagnostic !== undefined) failure.diagnostic = diagnostic;
  if (typeof value.request_id === 'string' && /^ocreq_[0-9a-f]{48}$/.test(value.request_id)) failure.request_id = value.request_id;
  for (const key of ['stage', 'executor', 'category', 'error_code', 'provider', 'upstream_code'] as const) {
    if (safeEventText(value[key], 128)) failure[key] = value[key];
  }
  if (typeof value.http_status === 'number' && Number.isInteger(value.http_status)
    && value.http_status >= 100 && value.http_status <= 599) failure.http_status = value.http_status;
  for (const key of ['retryable', 'artifact_delivered'] as const) {
    if (typeof value[key] === 'boolean') failure[key] = value[key];
  }
  for (const key of ['retry_count', 'expected_count', 'succeeded_count', 'failed_count'] as const) {
    if (safeNonNegativeInteger(value[key])) failure[key] = value[key];
  }
  if (typeof value.progress_percent === 'number' && Number.isFinite(value.progress_percent)
    && value.progress_percent >= 0 && value.progress_percent <= 100) failure.progress_percent = Math.round(value.progress_percent);
  if (typeof value.user_message === 'string' && value.user_message.trim()) {
    failure.user_message = value.user_message.trim().slice(0, 500);
  }
  return failure;
}

function sanitizeDaemonDiagnostic(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value) || value.version !== 1 || !safeDiagnosticId(value.operation) || !Array.isArray(value.causes)) return undefined;
  const causes = value.causes.slice(0, 3).flatMap(item => {
    if (!isRecord(item) || !safeDiagnosticId(item.name)) return [];
    return [{ name: item.name, ...(safeDiagnosticId(item.code) ? { code: item.code } : {}) }];
  });
  const steps = Array.isArray(value.steps) ? value.steps.slice(0, 4).flatMap(item => (
    isRecord(item) && safeDiagnosticId(item.operation) && safeDiagnosticId(item.code)
      && (item.result === 'fallback' || item.result === 'failed')
      ? [{ operation: item.operation, code: item.code, result: item.result }] : []
  )) : [];
  const process = isRecord(value.process) && safeDiagnosticId(value.process.tool) ? {
    tool: value.process.tool,
    ...(safeDiagnosticId(value.process.version) ? { version: value.process.version } : {}),
    ...(typeof value.process.exit_code === 'number' && Number.isInteger(value.process.exit_code)
      && value.process.exit_code >= -255 && value.process.exit_code <= 255 ? { exit_code: value.process.exit_code } : {})
  } : undefined;
  const network = isRecord(value.network) && ['direct', 'proxy', 'unknown'].includes(String(value.network.route))
    && ['proxy', 'platform', 'gateway', 'unknown'].includes(String(value.network.peer)) ? {
      route: value.network.route, peer: value.network.peer,
      ...(safeDiagnosticId(value.network.platform) ? { platform: value.network.platform } : {}),
      ...(['loopback', 'private', 'public', 'unknown'].includes(String(value.network.proxy_scope))
        ? { proxy_scope: value.network.proxy_scope } : {}),
      ...(typeof value.network.proxy_port === 'number' && Number.isInteger(value.network.proxy_port)
        && value.network.proxy_port > 0 && value.network.proxy_port <= 65535 ? { proxy_port: value.network.proxy_port } : {}),
      ...(safeDiagnosticId(value.network.reason) ? { reason: value.network.reason } : {})
    } : undefined;
  const evidence = Array.isArray(value.evidence) ? value.evidence.slice(0, 12).filter(item => typeof item === 'string'
    && /^(?:api_page_failed|connection_refused|connection_reset|dns_failed|timeout|tls_failed|proxy_failed|network_unreachable|format_unavailable|login_required|disk_full|extractor_failed|http_[1-5][0-9]{2}|internal_attempts_[1-9][0-9]{0,2})$/.test(item)) : [];
  const frames = Array.isArray(value.frames) ? value.frames.slice(0, 3).filter(item => typeof item === 'string'
    && /^(?:apps\/daemon\/src|packages\/protocol\/src)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:ts|js):\d{1,6}$/.test(item)) : [];
  const missing = Array.isArray(value.missing) ? value.missing.slice(0, 3).filter(item =>
    ['process_output_unrecognized', 'network_peer_unknown', 'stack_unavailable'].includes(String(item))) : [];
  const diagnostic = { version: 1, operation: value.operation, causes,
    ...(steps.length ? { steps } : {}), ...(process ? { process } : {}), ...(network ? { network } : {}),
    ...(evidence.length ? { evidence } : {}), ...(frames.length ? { frames } : {}), ...(missing.length ? { missing } : {}) };
  return Buffer.byteLength(JSON.stringify(diagnostic), 'utf8') <= 4_096 ? diagnostic : undefined;
}

function safeDiagnosticId(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)
    && !value.split(/[._:-]/).some(part => part.length >= 32)
    && !/^(?:sk[-_]|AIza|AKIA|ASIA|gh[pousr]_|github_pat_|eyJ)/i.test(value);
}

function safeEventText(value: unknown, maximum: number): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= maximum
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function validIso(value: unknown): boolean {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function safeNonNegativeInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const fileTelemetryPersistence: TelemetryPersistence = {
  read: path => readFileSync(path, 'utf8'),
  writeAtomic(path, contents) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${path}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, contents, { mode: 0o600 });
    renameSync(temporaryPath, path);
  }
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
