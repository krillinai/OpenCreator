import { setTimeout as delay } from 'node:timers/promises';
import { GatewayError } from './client.js';

const maxReplays = 2;
const defaultDelays = [1_000, 3_000, 8_000, 15_000, 20_000];

type RecoveryState = {
  read(): { accepted: boolean; replays: number; retryAt: number; manualRetryOf: string | null };
  markAccepted(): void;
  claimReplay(now: number, retryAt: number, limit: number, manualRetryOf?: string): boolean;
};

type Recovered = Response | 'missing' | 'pending' | 'unknown' | 'released' | 'rate_limited';

export async function resolveVideoTranscription(input: {
  id: string;
  previous: boolean;
  mayReplay: boolean;
  signal: AbortSignal;
  state: RecoveryState;
  manualRetryOf?: string;
  request(path: string, signal: AbortSignal): Promise<Response>;
  submit(): Promise<Response>;
  retryDelays?: readonly number[];
  onReplay?(): void;
  onReconciliation?(status: Response, resolution: string, code: string): void;
}): Promise<{ response: Response; mayStartNewAttempt: boolean }> {
  const { id, state, signal } = input;
  const delays = input.retryDelays ?? defaultDelays;
  let recoverySignal: AbortSignal | undefined;
  const getRecoverySignal = () => recoverySignal ??= AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  const pending = () => failure(409, 'request_outcome_unknown', id);
  const missing = () => failure(503, 'transcription_submission_unconfirmed', id);
  const respond = (response: Response, mayStartNewAttempt = false) => ({ response, mayStartNewAttempt });
  const lookup = async (suffix = '') => {
    try {
      return await input.request(`requests/${id}${suffix}`, AbortSignal.any([getRecoverySignal(), AbortSignal.timeout(5_000)]));
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof GatewayError) throw error;
      return undefined;
    }
  };
  const probe = async (): Promise<Recovered> => {
    const response = await lookup();
    if (!response) return 'unknown';
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) return response;
      if (response.status === 404 && (await json(response))?.error?.code === 'request_not_found') {
        return state.read().accepted ? 'unknown' : 'missing';
      }
      if (!response.bodyUsed) await response.body?.cancel();
      return 'unknown';
    }
    const status = await json(response);
    if (status?.requestId !== id || !['reserved', 'submitting', 'waiting_upstream', 'outcome_unknown', 'succeeded', 'failed', 'canceled'].includes(status.state ?? '')) return 'unknown';
    state.markAccepted();
    if (status.state === 'succeeded') {
      const result = await lookup('/result');
      if (result?.status === 200 && result.headers.get('x-request-id') === id && isJson(result)) return result;
      if (result?.status === 410 && (await json(result))?.error?.code === 'result_expired') return failure(410, 'transcription_result_expired', id);
      if (result?.status === 401 || result?.status === 403) return result;
      if (result && !result.bodyUsed) await result.body?.cancel();
      return 'unknown';
    }
    if (status.state === 'failed' && status.billingState === 'released') {
      if (status.errorCode !== 'upstream_rejected') return 'released';
      const result = await lookup('/result');
      if (result?.status === 429 && result.headers.get('x-request-id') === id) {
        const rejected = (await json(result))?.error;
        if (rejected?.code === 'upstream_rejected' && rejected.upstreamStatus === 429) return 'rate_limited';
      }
      if (result && result.status >= 400 && result.status < 500 && result.headers.get('x-request-id') === id && !result.bodyUsed) return result;
      if (result && !result.bodyUsed) await result.body?.cancel();
      return 'released';
    }
    return status.state === 'canceled' ? 'released' : 'pending';
  };
  const recover = async (canReplay: boolean): Promise<Recovered> => {
    const recoverSignal = getRecoverySignal();
    for (let attempt = 0; ; attempt++) {
      const status = await probe();
      if (status === 'missing' && canReplay) {
        const { retryAt, replays, manualRetryOf } = state.read();
        const hasBudget = replays < maxReplays || (input.manualRetryOf !== undefined && input.manualRetryOf !== manualRetryOf);
        if (hasBudget && retryAt > Date.now() && !recoverSignal.aborted) {
          try { await delay(retryAt - Date.now(), undefined, { signal: recoverSignal }); }
          catch { signal.throwIfAborted(); return 'unknown'; }
          continue;
        }
      }
      if ((status !== 'unknown' && status !== 'pending') || attempt >= delays.length || recoverSignal.aborted) return status;
      try { await delay(jitter(delays[attempt]!), undefined, { signal: recoverSignal }); }
      catch { signal.throwIfAborted(); return status; }
    }
  };
  const submit = async () => {
    try { return await input.submit(); }
    catch (error) {
      signal.throwIfAborted();
      if (error instanceof GatewayError) throw error;
      return undefined;
    }
  };
  const afterSubmit = async (response: Response | undefined, canReplay: boolean) => {
    if (response?.status === 200 && response.headers.get('x-request-id') === id) state.markAccepted();
    const code = response?.status === 503 ? (await json(response))?.error?.code : undefined;
    const accepted = response?.headers.get('x-request-id') === id
      && (response?.status === 202 || code === 'request_outcome_unknown');
    if (accepted) state.markAccepted();
    if (response && !accepted && ![202, 408, 502, 503, 504].includes(response.status)) return response;
    if (response && !response.bodyUsed) await response.body?.cancel();
    const status = await recover(canReplay && !accepted);
    if (accepted && response) input.onReconciliation?.(response,
      status instanceof Response ? status.ok ? 'succeeded' : `http_${status.status}` : status, code ?? 'accepted');
    return status;
  };

  let resolution = input.previous ? await recover(input.mayReplay) : await afterSubmit(await submit(), input.mayReplay);
  while (resolution === 'missing' && input.mayReplay && !getRecoverySignal().aborted) {
    signal.throwIfAborted();
    const now = Date.now();
    const backoff = delays[Math.min(state.read().replays, delays.length - 1)] ?? 0;
    if (!state.claimReplay(now, now + jitter(backoff), maxReplays, input.manualRetryOf)) break;
    input.onReplay?.();
    resolution = await afterSubmit(await submit(), true);
  }
  if (resolution instanceof Response) return respond(resolution);
  if (resolution === 'missing') return respond(input.mayReplay ? missing() : pending());
  if (resolution === 'rate_limited') return respond(failure(429, 'upstream_rejected', id), true);
  return respond(pending());
}

type GatewayReply = { requestId?: string; state?: string; billingState?: string; errorCode?: string; error?: { code?: string; upstreamStatus?: number } };
function isJson(response: Response) {
  return response.headers.get('content-type')?.split(';')[0]?.trim() === 'application/json';
}
async function json(response: Response): Promise<GatewayReply | undefined> {
  if (!isJson(response)) { await response.body?.cancel(); return undefined; }
  try { return await response.json() as GatewayReply; } catch { return undefined; }
}
function failure(status: number, code: string, id: string) {
  return Response.json({ error: { code, message: code } }, { status, headers: { 'X-Request-ID': id } });
}
function jitter(ms: number) {
  return Math.round(ms * (0.8 + Math.random() * 0.4));
}
