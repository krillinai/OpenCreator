import {
  chatJson, GatewayError, idempotentCall, maxThrottleAttempts, throttleDelay, wait, type ModelOptions
} from '../../adapters/web-gateway-http.js';
import { fitDubbingSegment, measureDubbing, StretchWorker } from '../media/audio-fit.js';
import { encodeMonoWav } from '../media/extract-audio.js';
import { DubbingCore, type PlanItem } from '../wasm/client.js';
import type { CueItem, FittedDubbingSegment, VoiceChoice } from '../types.js';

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
  tailLimit?: number;
  current?: ReadonlyMap<string, FittedDubbingSegment>;
  manual?: 'shorten' | 'redub';
  dialogue?: { text: string; wav?: Blob };
  onInitial?: (segment: FittedDubbingSegment) => void | Promise<void>;
  onSegment?: (segment: FittedDubbingSegment) => void | Promise<void>;
}

interface Recording {
  wav: Blob;
  measured: Awaited<ReturnType<typeof measureDubbing>>;
  previousSpokenText?: string;
  skipTts?: boolean;
}

async function parallel<T>(items: T[], signal: AbortSignal, task: (item: T, lane: number) => Promise<void>) {
  let index = 0;
  async function run(lane: number) {
    while (!signal.aborted && index < items.length) await task(items[index++]!, lane);
  }
  const results = await Promise.allSettled([run(0), run(1), run(2)]);
  const failed = results.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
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

  private async record(signal: AbortSignal, text: string, skipTts = false): Promise<Recording> {
    const wav = skipTts ? encodeMonoWav(new Float32Array(2400), 24000) :
      await this.request(signal, options => synthesizeSpeech(text, this.options.voice, options));
    return { wav, measured: await measureDubbing(wav), skipTts };
  }

  private async optional<T>(signal: AbortSignal, work: () => Promise<T>) {
    try { return await work(); }
    catch (error) {
      signal.throwIfAborted();
      if (this.options.manual || (error as Error)?.name === 'AbortError' ||
          (error instanceof GatewayError && [401, 402].includes(error.status))) throw error;
      return undefined;
    }
  }

  private async adapt(core: DubbingCore, signal: AbortSignal, plan: PlanItem[], audio: Map<string, Recording>) {
    const { manual, tailLimit } = this.options;
    const chat = (prompt: string) => this.request(signal, options =>
      chatJson(options, 'Return only the requested JSON object.', prompt, 4096)).then(JSON.stringify);
    const allocate = () => core.call('allocateDubbingBorrowing', { plan, tailLimit });
    plan = await allocate();
    let only = [...audio.keys()];
    const feedback: Record<string, object> = {};
    for (let round = 1; round <= 2 && only.length && manual !== 'redub'; round++) {
      const batches = await core.call('buildBatchRewritePrompts', {
        plan, only, round, feedback, forceCompress: manual === 'shorten'
      });
      only = [];
      for (const { prompt, items } of batches) {
        const response = await this.optional(signal, () => chat(prompt));
        if (!response) continue;
        const validated = await this.optional(signal, () => core.call('validateBatchRewrite', { plan, items, response }));
        if (!validated) continue;
        const candidates = new Map<string, Recording>();
        const durations: Record<string, number> = {};
        await parallel(items, signal, async ({ unit_id: id }) => {
          const proposal = validated[id];
          if (!proposal?.text) {
            if (proposal?.feedback) { feedback[id] = proposal.feedback; only.push(id); }
            return;
          }
          const take = await this.optional(signal, () => this.record(signal, proposal.text!));
          if (take) {
            candidates.set(id, take);
            durations[id] = take.measured.naturalDurationMs / 1000;
          }
        });
        if (!candidates.size) continue;
        const decisions = await core.call('validateBatchRewrite', { plan, items, response, durations });
        for (const p of plan) {
          const id = p.unit_id, take = candidates.get(id), d = decisions[id];
          if (!take || !d) continue;
          if (d.adopt && d.text) {
            take.previousSpokenText = audio.get(id)?.previousSpokenText ?? p.spoken_text;
            p.spoken_text = d.text;
            p.actual_duration = durations[id]!;
            audio.set(id, take);
          }
          if (d.feedback) { feedback[id] = d.feedback; only.push(id); }
        }
      }
      if (batches.length) plan = await allocate();
    }
    if (manual === 'shorten' && ![...audio.values()].some(t => t.previousSpokenText)) throw new Error('no_shorter_line');
    if (manual) return plan;
    const merges = await core.call('planStubbornMerges', { plan });
    if (Array.isArray(merges)) for (const { left, right, prompt, combined } of merges) {
      if (!audio.has(left) || !audio.has(right)) continue;
      const index = plan.findIndex(p => p.unit_id === left);
      if (plan[index + 1]?.unit_id !== right || plan[index]!.cue_indexes.length !== 1 || plan[index + 1]!.cue_indexes.length !== 1) continue;
      const approved = await this.optional(signal, async () =>
        core.call('planStubbornMerges', { response: await chat(prompt) }));
      if (approved !== true) continue;
      const take = await this.optional(signal, () => this.record(signal, combined.spoken_text));
      if (!take) continue;
      combined.actual_duration = take.measured.naturalDurationMs / 1000;
      if (combined.actual_duration > (combined.original_end - combined.original_start) * 1.10) continue;
      plan.splice(index, 2, combined);
      audio.set(left, take);
      audio.delete(right);
    }
    return allocate();
  }

  async run(cues: CueItem[], selectedIds?: ReadonlySet<string>) {
    if (this.running) throw new Error('queue_running');
    this.running = true;
    this.cooldownUntil = this.nextRetryAt = 0;
    const controller = new AbortController();
    const { signal } = controller;
    const core = new DubbingCore(signal, this.options.targetLanguage);
    const workers = Array.from({ length: 3 }, () => new StretchWorker(signal));
    const audio = new Map<string, Recording>();
    const results: FittedDubbingSegment[] = [];
    const failedCues: string[] = [];
    let firstError: Error | undefined;
    let consecutiveFailures = 0;
    const isolate = async (p: PlanItem, task: () => Promise<void>) => {
      try {
        await task();
        consecutiveFailures = 0;
      } catch (error) {
        if (signal.aborted) return;
        if ((error as Error)?.name === 'AbortError') { controller.abort(error); return; }
        const cueIndex = p.cue_indexes[0]!, cueId = cues[cueIndex - 1]!.id;
        failedCues.push(...p.cue_indexes.map(n => cues[n - 1]!.id));
        firstError ??= Object.assign(error instanceof Error || error instanceof DOMException ? error : new Error(String(error)),
          { cueId, cueIndex });
        if (++consecutiveFailures >= 5) controller.abort(firstError);
      }
    };
    const segment = async (p: PlanItem, take: Recording, worker?: StretchWorker) => {
      const cueIds = p.cue_indexes.map(n => cues[n - 1]!.id);
      const cue = { ...cues[p.cue_indexes[0]! - 1]!, startSec: p.original_start, endSec: p.original_end };
      const fitted = await fitDubbingSegment({ cue, text: p.spoken_text, wav: take.wav, measured: take.measured, skipTts: take.skipTts,
        plan: worker ? take.skipTts ? { ...p, speed_factor: 1 } : p :
          { ...p, new_start: cue.startSec, new_end: cue.endSec, speed_factor: 1, issue_state:
          p.actual_duration > cue.endSec - cue.startSec ? 'needs_action_overrun' : 'ok' }, worker });
      return { ...fitted, cueIds, unitId: p.unit_id, skipTts: take.skipTts, previousSpokenText: take.previousSpokenText };
    };
    const cancel = () => controller.abort(this.options.signal?.reason);
    signal.addEventListener('abort', () => this.resume(), { once: true });
    this.options.signal?.addEventListener('abort', cancel, { once: true });
    try {
      this.options.signal?.throwIfAborted();
      // A previous semantic merge can span two distinct subtitle sentences.
      // Preserve cached groups on redub and keep paid rows out of partial retries.
      const { current, manual } = this.options;
      const groups = new Map<FittedDubbingSegment, number>();
      let nextId = cues.reduce((n, c) => Math.max(n, c.sentenceId ?? 0), 0);
      const units = await core.planDubbingUnits(!current?.size ? cues : cues.map(cue => {
        const existing = current.get(cue.id);
        if (!existing || (!cue.sentenceId && (existing.cueIds?.length ?? 1) === 1)) return cue;
        if (!groups.has(existing)) groups.set(existing, ++nextId);
        return { ...cue, sentenceId: groups.get(existing), subSegmentIndex: 0 };
      }));
      const reserved = new Set([...groups.keys()].map(t => t.unitId));
      for (const p of units) {
        const existing = current?.get(cues[p.cue_indexes[0]! - 1]!.id);
        if (existing?.unitId) p.unit_id = existing.unitId;
        else if (reserved.has(p.unit_id)) p.unit_id = `C${p.cue_indexes[0]}_0`;
      }
      const selected = units.filter(p => !selectedIds || p.cue_indexes.some(n => selectedIds.has(cues[n - 1]!.id)));
      await parallel(selected, signal, p => isolate(p, async () => {
        const existing = this.options.current?.get(cues[p.cue_indexes[0]! - 1]!.id);
        const { dialogue } = this.options;
        if (manual && existing) p.spoken_text = dialogue?.text ?? existing.spokenText ?? existing.text;
        const cached = dialogue?.wav ?? (manual === 'shorten' ? existing?.wav : undefined);
        const take: Recording = cached
          ? { wav: cached, measured: await measureDubbing(cached) }
          : await this.record(signal, p.spoken_text, p.skipTts);
        signal.throwIfAborted();
        p.actual_duration = take.measured.naturalDurationMs / 1000;
        if ((!manual || (manual === 'shorten' && !existing)) && this.options.onInitial) {
          await this.options.onInitial(await segment(p, take));
        }
        if (manual === 'redub' && existing && !dialogue) take.previousSpokenText = existing.previousSpokenText;
        audio.set(p.unit_id, take);
      }));
      if (!signal.aborted && audio.size) {
        // Missing and unselected units reserve their full original slots.
        for (const p of units) if (!audio.has(p.unit_id)) p.actual_duration = p.original_end - p.original_start;
        let plan: PlanItem[];
        try {
          plan = await this.adapt(core, signal, units, audio);
        } catch (error) {
          if (this.options.manual && error instanceof Error && selected[0]) {
            const cueIndex = selected[0].cue_indexes[0]!;
            Object.assign(error, { cueIndex, cueId: cues[cueIndex - 1]!.id });
          }
          throw error;
        }
        const fitted = await core.call('fitDubbingTimeline', { plan });
        await parallel(fitted, signal, async (p, lane) => {
          const take = audio.get(p.unit_id);
          if (!take) return;
          await isolate(p, async () => {
            const result = await segment(p, take, workers[lane]);
            signal.throwIfAborted();
            await this.options.onSegment?.(result);
            results[p.cue_indexes[0]! - 1] = result;
          });
        });
      }
      this.options.signal?.throwIfAborted();
      if (signal.aborted && signal.reason !== firstError) throw signal.reason;
      if (firstError) throw Object.assign(firstError, { failedCues });
      return results.filter(Boolean);
    } finally {
      core.dispose();
      for (const worker of workers) worker.dispose();
      this.options.signal?.removeEventListener('abort', cancel);
      this.running = false;
    }
  }
}
