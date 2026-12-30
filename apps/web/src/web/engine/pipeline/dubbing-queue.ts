import {
  GatewayError, idempotentCall, maxThrottleAttempts, throttleDelay, wait, type ModelOptions
} from '../../adapters/web-gateway-http.js';
import { fitDubbingSegment, StretchWorker } from '../media/audio-fit.js';
import type { CueItem, FittedDubbingSegment, VoiceChoice } from '../types.js';
import { rewriteDubbingDialogue } from './rewriter.js';

export function synthesizeSpeech(input: string, voice: VoiceChoice, options: ModelOptions) {
  const body = JSON.stringify({
    model: voice.model, voice: voice.voiceId, input, response_format: 'wav', speed: 1.0
  });
  return idempotentCall({
    accountId: options.accountId, signal: options.signal, operation: 'audio/speech', canonicalPayload: body,
    beforeRetry: options.beforeRetry,
    buildRequest: () => ({ url: '/v1/audio/speech', body, headers: { 'Content-Type': 'application/json' } }),
    parseResponse: res => res.blob()
  });
}

interface QueueOptions {
  signal?: AbortSignal;
  accountId: string;
  voice: VoiceChoice;
  targetLanguage: string;
  onPause?: (error: GatewayError) => void;
  onSegment?: (segment: FittedDubbingSegment) => void | Promise<void>;
}

export class DubbingQueue {
  private gate?: Promise<void>;
  private release?: () => void;
  private running = false;
  private cooldownUntil = 0;
  private nextRetryAt = 0;

  constructor(private readonly options: QueueOptions) {}

  get paused() { return !!this.gate; }

  pause() {
    this.gate ??= new Promise<void>(resolve => { this.release = resolve; });
  }

  resume() {
    this.gate = undefined;
    this.release?.();
    this.release = undefined;
  }

  private async ready(signal: AbortSignal) {
    let cooled = false;
    for (;;) {
      signal.throwIfAborted();
      while (this.gate) await this.gate;
      signal.throwIfAborted();
      const now = Date.now();
      const remaining = Math.max(this.cooldownUntil, this.nextRetryAt) - now;
      if (remaining <= 0) {
        // Only stagger callers released from the same cooldown.
        if (cooled) this.nextRetryAt = now + 100;
        return;
      }
      cooled ||= now < this.cooldownUntil;
      await wait(remaining, signal);
    }
  }

  private async request<T>(signal: AbortSignal, execute: (options: ModelOptions) => Promise<T>) {
    // HTTP reservation replays and errors surfaced directly to the queue share one budget.
    let throttles = 0;
    let retried = false;
    const beforeRetry = async (error: unknown) => {
      signal.throwIfAborted();
      if (error instanceof GatewayError && error.status === 429) {
        const delay = throttleDelay(error, ++throttles);
        this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + delay);
        if (throttles >= maxThrottleAttempts) throw error;
      } else {
        const transient = error instanceof GatewayError
          ? [500, 502, 503, 504].includes(error.status) || (error.status === 200 && error.code === 'stream_interrupted')
          : error instanceof TypeError || (error instanceof DOMException && error.name === 'NetworkError');
        if (retried || !transient || (error instanceof Error && error.name === 'AbortError')) throw error;
        retried = true;
        await wait(300, signal);
      }
      await this.ready(signal);
    };
    await this.ready(signal);
    for (;;) {
      signal.throwIfAborted();
      try { return await execute({ accountId: this.options.accountId, signal, beforeRetry }); }
      catch (err) {
        signal.throwIfAborted();
        if (err instanceof GatewayError && [401, 402].includes(err.status)) {
          if (!this.paused) {
            this.pause();
            this.options.onPause?.(err);
          }
          await this.ready(signal);
        } else {
          await beforeRetry(err);
        }
      }
    }
  }

  private async dub(signal: AbortSignal, worker: StretchWorker, cue: CueItem, nextCue?: CueItem, previous?: CueItem) {
    const { voice, targetLanguage } = this.options;
    const text = cue.targetText.trim() || cue.sourceText;
    const speech = (line: string) => this.request(signal, options => synthesizeSpeech(line, voice, options));
    const wav = await speech(text);
    return fitDubbingSegment({
      cue, nextCue, text, wav, worker,
      rewriteAndRedub: async (naturalDurationMs, windowMs) => {
        try {
          const shortened = await this.request(signal, options => rewriteDubbingDialogue({
            translation: text, currentText: text, targetLanguage, sourceText: cue.sourceText,
            naturalDurationMs, windowMs, previous: previous?.targetText, next: nextCue?.targetText
          }, options));
          if (shortened === text) return;
          return { text: shortened, wav: await speech(shortened) };
        } catch (error) {
          signal.throwIfAborted();
          if ((error as Error)?.name === 'AbortError' ||
              (error instanceof GatewayError && [401, 402].includes(error.status))) throw error;
          return undefined;
        }
      }
    });
  }

  async run(cues: CueItem[], selectedIds?: ReadonlySet<string>) {
    if (this.running) throw new Error('queue_running');
    this.running = true;
    this.cooldownUntil = this.nextRetryAt = 0;
    const controller = new AbortController();
    const { signal } = controller;
    const results: FittedDubbingSegment[] = [];
    const failedCues: string[] = [];
    let firstError: Error | undefined;
    let consecutiveFailures = 0;
    let cursor = 0;
    const lane = async () => {
      const worker = new StretchWorker(signal);
      try {
        while (!signal.aborted && cursor < cues.length) {
          const i = cursor++;
          const cue = cues[i];
          if (!cue || (selectedIds && !selectedIds.has(cue.id))) continue;
          try {
            const segment = await this.dub(signal, worker, cue, cues[i + 1], cues[i - 1]);
            signal.throwIfAborted();
            await this.options.onSegment?.(segment);
            results[i] = segment;
            consecutiveFailures = 0;
          } catch (error) {
            if (signal.aborted) return;
            if ((error as Error)?.name === 'AbortError') {
              controller.abort(error);
              return;
            }
            failedCues.push(cue.id);
            firstError ??= Object.assign(error instanceof Error || error instanceof DOMException ? error : new Error(String(error)),
              { cueId: cue.id, cueIndex: i + 1 });
            if (++consecutiveFailures >= 5) controller.abort(firstError);
          }
        }
      } finally { worker.dispose(); }
    };
    const cancel = () => controller.abort(this.options.signal?.reason);
    signal.addEventListener('abort', () => this.resume(), { once: true });
    this.options.signal?.addEventListener('abort', cancel, { once: true });
    try {
      this.options.signal?.throwIfAborted();
      const settled = await Promise.allSettled([lane(), lane(), lane()]);
      const failed = settled.find(item => item.status === 'rejected');
      if (failed) throw failed.reason;
      this.options.signal?.throwIfAborted();
      if (signal.aborted && signal.reason !== firstError) throw signal.reason;
      if (firstError) throw Object.assign(firstError, { failedCues });
      return results.filter(Boolean);
    } finally {
      this.options.signal?.removeEventListener('abort', cancel);
      this.running = false;
    }
  }
}
