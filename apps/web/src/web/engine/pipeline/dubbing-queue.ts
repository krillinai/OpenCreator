import { GatewayError, idempotentCall, wait, type ModelOptions } from '../../adapters/web-gateway-http.js';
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

  private async request<T>(execute: () => Promise<T>, retry: (error: unknown) => Promise<void>): Promise<T> {
    for (;;) {
      this.options.signal?.throwIfAborted();
      while (this.gate) await this.gate;
      this.options.signal?.throwIfAborted();
      try { return await execute(); }
      catch (err) {
        this.options.signal?.throwIfAborted();
        if (!(err instanceof GatewayError) || ![401, 402].includes(err.status)) {
          await retry(err);
        } else if (!this.paused) {
          this.pause();
          this.options.onPause?.(err);
        }
      }
    }
  }

  private async dub(worker: StretchWorker, cue: CueItem, nextCue?: CueItem, previous?: CueItem) {
    const { accountId, voice, targetLanguage, signal } = this.options;
    // Share one retry across speech, optional rewrite and HTTP reservation replays.
    let retried = false;
    const beforeRetry = async (error: unknown) => {
      signal?.throwIfAborted();
      const transient = error instanceof GatewayError
        ? [429, 500, 502, 503, 504].includes(error.status) || (error.status === 200 && error.code === 'stream_interrupted')
        : error instanceof TypeError || (error instanceof DOMException && error.name === 'NetworkError');
      if (retried || !transient || (error instanceof Error && error.name === 'AbortError')) throw error;
      retried = true;
      await wait(300, signal);
    };
    const options = { accountId, signal, beforeRetry };
    const text = cue.targetText.trim() || cue.sourceText;
    const speech = (line: string) => this.request(() => synthesizeSpeech(line, voice, options), beforeRetry);
    const wav = await speech(text);
    return fitDubbingSegment({
      cue, nextCue, text, wav, worker,
      rewriteAndRedub: async (naturalDurationMs, windowMs) => {
        const shortened = await this.request(() => rewriteDubbingDialogue({
          translation: text, currentText: text, targetLanguage, sourceText: cue.sourceText,
          naturalDurationMs, windowMs, previous: previous?.targetText, next: nextCue?.targetText
        }, options), beforeRetry);
        if (shortened === text) return;
        return { text: shortened, wav: await speech(shortened) };
      }
    });
  }

  async run(cues: CueItem[], selectedIds?: ReadonlySet<string>) {
    if (this.running) throw new Error('queue_running');
    this.running = true;
    const results: FittedDubbingSegment[] = [];
    let cursor = 0;
    let stopped = false;
    const lane = async () => {
      const worker = new StretchWorker(this.options.signal);
      try {
        while (!stopped && cursor < cues.length) {
          const i = cursor++;
          const cue = cues[i];
          if (!cue || (selectedIds && !selectedIds.has(cue.id))) continue;
          try {
            const segment = await this.dub(worker, cue, cues[i + 1], cues[i - 1]);
            this.options.signal?.throwIfAborted();
            results[i] = segment;
            await this.options.onSegment?.(segment);
          } catch (error) {
            stopped = true;
            this.options.signal?.throwIfAborted();
            if (error instanceof Error && error.name === 'AbortError') throw error;
            throw Object.assign(error instanceof Error || error instanceof DOMException ? error : new Error(String(error)),
              { cueId: cue.id, cueIndex: i + 1 });
          }
        }
      } finally { worker.dispose(); }
    };
    const unblock = () => this.resume();
    this.options.signal?.addEventListener('abort', unblock, { once: true });
    try {
      this.options.signal?.throwIfAborted();
      const settled = await Promise.allSettled([lane(), lane(), lane()]);
      const failed = settled.find(item => item.status === 'rejected');
      if (failed) throw failed.reason;
      return results.filter(Boolean);
    } finally {
      this.options.signal?.removeEventListener('abort', unblock);
      this.running = false;
    }
  }
}
