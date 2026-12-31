import {
  chatJson, GatewayError, idempotentCall, maxThrottleAttempts, throttleDelay, wait, type ModelOptions
} from '../../adapters/web-gateway-http.js';
import { fitDubbingSegment, measureDubbing, StretchWorker } from '../media/audio-fit.js';
import { encodeMonoWav } from '../media/extract-audio.js';
import { DubbingCore, type Decision, type PlanItem, type RewriteBatch } from '../wasm/client.js';
import type { CueItem, FittedDubbingSegment, VoiceChoice } from '../types.js';

export function synthesizeSpeech(input: string, voice: VoiceChoice, options: ModelOptions) {
  const body = JSON.stringify({
    model: voice.model, voice: voice.voiceId, input, response_format: 'wav', speed: 1.0
  });
  return idempotentCall({
    accountId: options.accountId, signal: options.signal, operation: 'audio/speech',
    canonicalPayload: options.logicalKey ? `${options.logicalKey}:${body}` : body,
    beforeRetry: options.beforeRetry,
    buildRequest: () => ({ url: '/v1/audio/speech', body, headers: { 'Content-Type': 'application/json' } }),
    parseResponse: res => res.blob()
  });
}

export interface DubbingProgress {
  sublabel: 'synthesizing' | 'adapting' | 'evaluating_merges' | 'merging' | 'fitting';
  completedItems: number;
  totalItems: number;
  chunkIndex?: number;
  chunkTotal?: number;
  round?: number;
  ratio: number;
}

interface QueueOptions {
  signal?: AbortSignal;
  accountId: string;
  voice: VoiceChoice;
  targetLanguage: string;
  onPause?: (error: GatewayError) => void;
  onProgress?: (progress: DubbingProgress) => void;
  tailLimit?: number;
  current?: ReadonlyMap<string, FittedDubbingSegment>;
  regenerationId?: string;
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

function shortSlotLimit(item: RewriteBatch['items'][number], round: number, language: string, manual: boolean) {
  const { target_window_ms: window, measured_1x_ms: measured, current_text: text } = item;
  if (round < 3 && !(manual && measured > window * 1.10)) return;
  if (!(window > 0 && window < 4000 && measured > 0)) return;
  // Leave room for articulation and pauses, tightening again on the last pass.
  const fraction = round < 3 ? 1 : round === 3 ? .80 : .72;
  const english = /^en(?:$|[-_])/i.test(language);
  const chars = Math.min(item.target_character_budget, Array.from(text).length * window / measured);
  return {
    max_characters: Math.max(english ? 15 : 3, Math.floor(chars * fraction)),
    max_words: english ? Math.max(3, Math.floor(Math.min(window * .0027, text.trim().split(/\s+/).length * window / measured) * fraction)) : undefined
  };
}

// The bridge keeps only the last response per unit. Rank alternatives first,
// then validate one per unit at a time until we have a usable candidate.
function shortSlotReplies(response: string, limits: Map<string, ReturnType<typeof shortSlotLimit>>) {
  const entries = JSON.parse(response)?.items;
  if (!Array.isArray(entries)) return [response];
  const ranked = new Map<string, { unit_id: string; target_text: string; fits: boolean; chars: number }[]>();
  for (const entry of entries) {
    if (typeof entry?.unit_id !== 'string' || typeof entry.target_text !== 'string') continue;
    const id = entry.unit_id.trim(), cap = limits.get(id);
    if (!cap) continue;
    const text = entry.target_text.trim();
    const chars = Array.from(text).length, words = text.split(/\s+/).length;
    if (!text) continue;
    const fits = chars <= cap.max_characters && words <= (cap.max_words ?? Infinity);
    const choices = ranked.get(id) ?? [];
    choices.push({ unit_id: id, target_text: text, fits, chars });
    ranked.set(id, choices);
  }
  if (![...ranked.values()].some(choices => choices.length > 1)) return [response];
  const batches = [entries.filter(entry => typeof entry?.unit_id === 'string' && !ranked.has(entry.unit_id.trim()))];
  for (const choices of ranked.values()) {
    choices.sort((a, b) => Number(b.fits) - Number(a.fits) || a.chars - b.chars);
    choices.forEach(({ unit_id, target_text }, i) => (batches[i] ??= []).push({ unit_id, target_text }));
  }
  return batches.map(items => JSON.stringify({ items }));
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
      try { return await execute({ accountId: this.options.accountId, signal, beforeRetry, logicalKey: this.options.regenerationId }); }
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
    const { manual, tailLimit, onProgress } = this.options;
    const chat = (prompt: string, round = 1) => this.request(signal, options =>
      chatJson({ ...options, temperature: round >= 2 ? .35 : .2 },
        'Return only the requested JSON object.', prompt, 4096)).then(JSON.stringify);
    const allocate = () => core.call('allocateDubbingBorrowing', { plan, tailLimit });
    plan = await allocate();
    if (manual === 'redub') return plan;
    const unavailable = new Set<string>();
    const eligible = () => [...audio.keys()].filter(id => !unavailable.has(id));
    const adaptPass = async (passMode: 'bidirectional' | 'post_reborrow_compress' | 'hard_overrun_rescue',
      bounds: [number, number, number]) => {
      let only = eligible();
      let feedback: Record<string, object> = {};
      for (let pass = 0; pass < 2 && only.length; pass++) {
        const round = passMode === 'hard_overrun_rescue' ? 3 + pass : passMode === 'post_reborrow_compress' ? 2 : 1 + pass;
        const input = { plan, only, round, feedback, passMode, forceCompress: manual === 'shorten' && passMode === 'bidirectional' };
        const batches = await core.call('buildBatchRewritePrompts', input);
        if (!batches.length) break;
        const items = batches.flatMap(batch => batch.items);
        const totalItems = items.length;
        const start = bounds[pass]!, span = bounds[pass + 1]! - start;
        const report = (fraction: number, completedItems: number, chunkIndex?: number, chunkTotal?: number) => onProgress?.({
          sublabel: 'adapting', round, completedItems, totalItems, chunkIndex, chunkTotal, ratio: start + span * fraction
        });
        report(0, 0);
        const proposals: Record<string, Decision> = {};
        const limits = new Map(items.map(item => [item.unit_id, shortSlotLimit(item, round, this.options.targetLanguage, manual === 'shorten')]));
        // Only network calls can overlap. The Go worker has one response handler.
        const collect = async (group: RewriteBatch[], retry: boolean) => {
          const replies = new Map<RewriteBatch, string>();
          let done = 0;
          await parallel(group, signal, async batch => {
            const caps = batch.items.flatMap(({ unit_id }) => limits.get(unit_id) ? [{ unit_id, ...limits.get(unit_id) }] : []);
            const phrasing = passMode === 'hard_overrun_rescue' || batch.items.some(i => i.mode === 'compress' && i.target_window_ms < 4000)
              ? 'For short slots or hard rescue, use one flowing phrase. Avoid internal periods (.), colons (:) and semicolons (;) that make TTS pause.\n' : '';
            const prompt = caps.length ? `Aim for these short-slot upper limits (including spaces and punctuation), overriding minimums. ` +
              `If necessary, return the shortest faithful wording below current length. Keep facts, numbers and negations: ` +
              `${JSON.stringify(caps)}\n${batch.prompt}` : batch.prompt;
            const response = await this.optional(signal, () => chat(phrasing + prompt, round));
            if (response) replies.set(batch, response);
            else for (const item of batch.items) unavailable.add(item.unit_id);
            done++;
            report(retry ? .3 + .1 * done / group.length : .3 * done / group.length, 0, done, group.length);
          });
          for (const [{ items }, response] of replies) {
            const variants = items.some(i => limits.get(i.unit_id)) ? shortSlotReplies(response, limits) : [response];
            for (const [index, variant] of variants.entries()) {
              const pending = index === 0 ? items : items.filter(i => !proposals[i.unit_id]?.text && limits.get(i.unit_id));
              if (!pending.length) break;
              const decisions = await this.optional(signal, () => core.call('validateBatchRewrite',
                { plan, items: pending, response: variant, passMode }));
              if (!decisions) continue;
              for (const [id, decision] of Object.entries(decisions)) {
                if (index && decision.missing) continue;
                if (decision.text && limits.get(id)) {
                  const current = plan.find(p => p.unit_id === id)!.spoken_text;
                  if (Array.from(decision.text).length >= Array.from(current).length &&
                      decision.text.trim().split(/\s+/).length >= current.trim().split(/\s+/).length) {
                    proposals[id] = { adopt: false, feedback: { outcome: 'not_shorter: reduce characters or words' } };
                    continue;
                  }
                }
                proposals[id] = decision;
              }
            }
          }
        };
        await collect(batches, false);
        const missing = items.map(i => i.unit_id).filter(id => !unavailable.has(id) && (!proposals[id] || proposals[id]?.missing));
        if (missing.length) {
          const retryFeedback = Object.fromEntries(missing.map(id => [id, { outcome: 'missing_candidate: return this item' }]));
          await collect(await core.call('buildBatchRewritePrompts', { ...input, only: missing, feedback: retryFeedback }), true);
        }
        const candidates = new Map<string, Recording>();
        const durations: Record<string, number> = {};
        const texts = items.flatMap(({ unit_id }) => {
          const target_text = proposals[unit_id]?.text;
          return target_text ? [{ unit_id, target_text }] : [];
        });
        const skipped = totalItems - texts.length;
        let completed = 0;
        report(.4, skipped);
        await parallel(texts, signal, async ({ unit_id: id, target_text }) => {
          const take = await this.optional(signal, () => this.record(signal, target_text));
          if (take) {
            candidates.set(id, take);
            durations[id] = take.measured.naturalDurationMs / 1000;
          } else unavailable.add(id);
          completed++;
          report(.4 + .6 * completed / texts.length, skipped + completed);
        });
        if (candidates.size) {
          const decisions = await core.call('validateBatchRewrite', {
            plan, items: items.filter(item => candidates.has(item.unit_id)), passMode,
            response: JSON.stringify({ items: texts }), durations
          });
          Object.assign(proposals, decisions);
        }
        feedback = {};
        for (const p of plan) {
          const id = p.unit_id, d = proposals[id], take = candidates.get(id);
          if (!d) continue;
          p.rewrite_attempts = (p.rewrite_attempts ?? 0) + 1;
          if (take && d.adopt && d.text && (manual !== 'shorten' || durations[id]! < p.actual_duration)) {
            take.previousSpokenText = audio.get(id)?.previousSpokenText ?? p.spoken_text;
            p.spoken_text = d.text;
            p.actual_duration = durations[id]!;
            audio.set(id, take);
          }
          if (d.feedback && !unavailable.has(id)) feedback[id] = d.feedback;
        }
        only = Object.keys(feedback);
        if (!texts.length) report(1, totalItems);
      }
    };
    await adaptPass('bidirectional', [.45, .55, .65]);
    plan = await allocate();
    if (manual === 'shorten') {
      // The core filters the selected units by their reborrowed window and 1.10x cap.
      await adaptPass('hard_overrun_rescue', [.65, .75, .85]);
      if (![...audio.values()].some(t => t.previousSpokenText)) throw new Error('no_shorter_line');
      return allocate();
    }
    await adaptPass('post_reborrow_compress', [.65, .68, .70]);
    plan = await allocate();
    // Rescue uses the proposed timeline. Commit accepted recordings only after the last rewrite pass.
    const accepted: { left: string; right: string; take: Recording }[] = [];
    const merges = await core.call('planStubbornMerges', { plan });
    if (Array.isArray(merges)) for (const [i, { left, right, prompt, combined }] of merges.entries()) {
      onProgress?.({ sublabel: 'evaluating_merges', completedItems: i, totalItems: merges.length, ratio: .70 + .02 * i / merges.length });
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
      accepted.push({ left, right, take });
    }
    plan = await allocate();
    await adaptPass('hard_overrun_rescue', [.72, .79, .85]);
    for (const [i, { left, right, take }] of accepted.entries()) {
      audio.set(left, take);
      audio.delete(right);
      onProgress?.({ sublabel: 'merging', completedItems: i + 1, totalItems: accepted.length, ratio: .85 });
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
    const segment = async (p: PlanItem, take: Recording, worker?: StretchWorker, nextStartSec?: number) => {
      const cueIds = p.cue_indexes.map(n => cues[n - 1]!.id);
      const cue = { ...cues[p.cue_indexes[0]! - 1]!, startSec: p.original_start, endSec: p.original_end };
      const fitted = await fitDubbingSegment({ cue, text: p.spoken_text, wav: take.wav, measured: take.measured, skipTts: take.skipTts,
        plan: worker ? p : undefined, pending: !worker, worker, nextStartSec });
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
      const progress = (sublabel: 'synthesizing' | 'fitting', completedItems: number, totalItems: number, ratio: number) =>
        this.options.onProgress?.({ sublabel, completedItems, totalItems, ratio });
      let initial = 0, aligned = 0;
      progress('synthesizing', 0, selected.length, 0);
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
        initial++;
        progress('synthesizing', initial, selected.length, .45 * (initial / selected.length));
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
        progress('fitting', 0, audio.size, .85);
        const fitted = await core.call('fitDubbingTimeline', { plan });
        await parallel(fitted.map((p, i) => ({ p, next: fitted[i + 1] })), signal, async ({ p, next }, lane) => {
          const take = audio.get(p.unit_id);
          if (!take) return;
          await isolate(p, async () => {
            const nextStart = next && !audio.has(next.unit_id)
              ? current?.get(cues[next.cue_indexes[0]! - 1]!.id)?.actualStartSec : next?.new_start;
            const result = await segment(p, take, workers[lane], nextStart ?? next?.new_start ?? this.options.tailLimit);
            signal.throwIfAborted();
            await this.options.onSegment?.(result);
            results[p.cue_indexes[0]! - 1] = result;
            aligned++;
            progress('fitting', aligned, audio.size, .85 + .14 * (aligned / audio.size));
          });
        });
      }
      this.options.signal?.throwIfAborted();
      if (signal.aborted && signal.reason !== firstError) throw signal.reason;
      if (firstError) throw Object.assign(firstError, { failedCues });
      progress('fitting', aligned, audio.size, 1);
      return results.filter(Boolean);
    } finally {
      core.dispose();
      for (const worker of workers) worker.dispose();
      this.options.signal?.removeEventListener('abort', cancel);
      this.running = false;
    }
  }
}
