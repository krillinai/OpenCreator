import { publicAssetUrl } from '../../app/public-asset-url.js';
import type { LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';
import type { PricingReference } from '../adapters/web-billing.js';
import { chatJson, sha256Hex } from '../adapters/web-gateway-http.js';
import { narrator } from './sample-preview.js';
import { captionHash, fingerprintKey, makeAudioTake, withWakeLock, type AudioTake, type CachedWaveform, type SaveResult } from '../adapters/web-job-store.js';
import type { PaywallOptions, Stage } from '../adapters/web-paywall-bridge.js';
import type { SourceMediaInfo, Capabilities, Container } from '../engine/media/exporter.js';
import { videoThumbnail } from '../engine/media/video-thumbnail.js';
import { parseSrt, projectTimeline, serializeSrtVariant, toRenderCue } from '../engine/subtitle/srt.js';
import { distributeDialogue, matchesDialogue } from '../engine/subtitle/dubbing-captions.js';
import type { CaptionMode } from '../engine/types/subtitle.js';
import { budgetClipLimitSec, createProject, effectiveDurationSec, isDubbingOverrun, type CueItem,
  type ExportMode, type FittedDubbingSegment, type ProjectState } from '../engine/types.js';
import { availableCredits, estimateSpeech, estimateTranslation } from '../engine/ui/budget-gate.js';
import { sameLanguage } from '../engine/wasm/translation.js';
import { checkpointPercent, progressPercent, resumePercent, resumeStage, type WebStageKey, type WebStageProgress,
  type WorkflowPlan } from './translation-progress.js';

type Engine = Awaited<ReturnType<WebAdapters['loadEngine']>>;
export type { WebStageKey, WebStageProgress } from './translation-progress.js';
type Variant = Parameters<typeof serializeSrtVariant>[1];
type Voice = Pick<ProjectState, 'voiceModel' | 'voiceId'>;
interface DubbingRequest {
  one?: CueItem;
  shorten?: boolean;
  dialogue?: { text: string; wav?: Blob };
  retry?: Set<string>;
  selected?: Voice;
  regenerationId?: string;
}
const voiceKey = ({ voiceModel, voiceId }: Voice) => `${voiceModel}:${voiceId}`;
function voiceCues(project: ProjectState, voice: Voice, cues = project.cues) {
  const captions = project.voiceCaptions?.[voiceKey(voice)];
  if (!captions) return cues;
  return cues.map(c => Object.hasOwn(captions, c.id) && captions[c.id] !== c.targetText
    ? { ...c, targetText: captions[c.id]! } : c);
}
function dubbingTrack({ voiceModel, voiceId, cues }: Voice & { cues: CueItem[] }) {
  return {
    voiceModel, voiceId, cues, segments: new Map<string, FittedDubbingSegment>(),
    retiredTakes: new Map<string, FittedDubbingSegment>(), interrupted: new Set<string>(),
    redubIds: new Set<string>(), failed: [] as string[]
  };
}
const members = (take: FittedDubbingSegment) => take.cueIds ?? [take.cueId];
function takeSnapshot(take: FittedDubbingSegment, cues: Map<string, CueItem>) {
  return JSON.stringify(members(take).map(id => {
    const c = cues.get(id);
    return c && [id, c.targetText, c.sourceText, c.startSec, c.endSec];
  }));
}
export const mediaTypes = '.mp4,.mov,.webm,.mp3,.m4a,.wav';

async function sampleFile(engine: Engine, signal: AbortSignal) {
  const response = await fetch(publicAssetUrl('/dashboard/templates/video-translation-demo.mp4'), { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('unsupported_sample');
  return engine.sampleVideo(await response.blob());
}

function download(url: string, filename: string) {
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  link.click();
}

// One session owns the source, audio buffers and pending writes across route
// updates and access dialogs. Never put those objects into a project draft.
export class TranslationSession {
  project: ProjectState;
  isSample = false;
  sampleNotice = false;
  private sampleTrack?: ReturnType<typeof import('./sample-demo-data.js').sampleTrack>;
  showSampleNotice() {
    this.sampleNotice = true;
    this.render();
  }
  id?: string;
  source?: File;
  waveform?: CachedWaveform;
  media?: SourceMediaInfo;
  url?: string;
  engine?: Engine;
  caps: Capabilities = { aac: false, avc: false, opus: false };
  stageProgress?: WebStageProgress;
  workflow: WorkflowPlan = { source: 'media', paired: true };
  get step() { return this.stageProgress?.step; }
  get progress() { return this.stageProgress?.ratio; }
  error?: unknown;
  private tracks = new Map<string, ReturnType<typeof dubbingTrack>>();
  private track: ReturnType<typeof dubbingTrack>;
  // The persisted project always owns the audible track. A picker selection can be provisional.
  private pendingVoice?: Voice;
  private automaticVoice = false;
  get selectedVoice(): Voice { return this.pendingVoice ?? this.project; }
  get switchingVoice() { return !!this.pendingVoice; }
  get fullyDubbed() {
    return !this.pendingVoice && this.project.cues.length > 0 && this.segments.size === this.project.cues.length;
  }
  get failedDubbingCueIds() { return this.track.failed; }
  set failedDubbingCueIds(ids: string[]) { this.track.failed = ids; }
  get failedDubbingLines() { return this.failedDubbingCueIds.length; }
  completed?: 'export' | 'dubbing' | 'translate';
  storage?: SaveResult | 'pending';
  get segments() { return this.track.segments; }
  set segments(segments: Map<string, FittedDubbingSegment>) { this.track.segments = segments; }
  private get retiredTakes() { return this.track.retiredTakes; }
  private get interrupted() { return this.track.interrupted; }
  private get redubIds() { return this.track.redubIds; }
  private set redubIds(ids: Set<string>) { this.track.redubIds = ids; }
  private fitting = new Map<string, AbortController>();
  private fits = new Set<Promise<void>>();
  get refitting() { return this.fitting.size > 0; }
  get needsRedub() { return this.redubIds.size > 0; }
  needsRedubFor(id: string) { return this.redubIds.has(id); }
  get overruns() {
    return this.project.cues.filter(c => {
      const take = this.segments.get(c.id);
      return take && isDubbingOverrun(take) && (take.cueIds?.[0] ?? take.cueId) === c.id;
    });
  }
  // Comparing tracks in the player must not alter the draft or exported audio.
  private previewOriginal = false;
  get previewDubbed() { return this.segments.size > 0 && !this.previewOriginal; }
  set previewDubbed(enabled: boolean) {
    this.previewOriginal = !enabled;
    this.render();
  }
  private controller?: AbortController;
  private thumbnailController?: AbortController;
  private pausedPercent = 0;
  private owner = '';
  private pricing?: PricingReference;
  private credits?: number;
  private saves = Promise.resolve();
  private saveTimer?: number;
  private textOnly = false;
  private past: CueItem[][] = [];
  private future: CueItem[][] = [];

  constructor(readonly adapters: WebAdapters, readonly render: () => void, language = 'en', dub = false) {
    this.project = createProject('', language);
    this.track = dubbingTrack(this.project);
    this.project.dubbing = dub;
  }

  get title() { return this.project.fingerprintKey.replace(/:\d+:\d+$/, ''); }
  get isSrt() { return /\.srt$/i.test(this.title); }
  get pending() {
    const captions = this.project.voiceCaptions?.[voiceKey(this.project)];
    return this.project.cues.filter(c => !c.targetText.trim() && captions?.[c.id] !== '');
  }
  get captionDisplay(): CaptionMode {
    return this.project.style.displayMode ?? (this.project.style.bilingual ? 'bilingual' : 'target');
  }
  set captionDisplay(displayMode: CaptionMode) {
    this.change({ style: { ...this.project.style, displayMode, bilingual: displayMode === 'bilingual' } });
  }
  get canUndo() { return !this.step && this.past.length > 0; }
  get canRedo() { return !this.step && this.future.length > 0; }
  undo() {
    if (!this.canUndo) return;
    this.future.push(this.project.cues);
    this.applyChange({ cues: voiceCues(this.project, this.project, this.past.pop()!) });
  }
  redo() {
    if (!this.canRedo) return;
    this.past.push(this.project.cues);
    this.applyChange({ cues: voiceCues(this.project, this.project, this.future.pop()!) });
  }
  get duration() {
    const seconds = this.project.durationSec ?? this.project.cues.reduce((end, c) => Math.max(end, c.endSec), 0);
    return effectiveDurationSec(seconds, this.project.clipLimitSec);
  }
  get estimate() {
    const all = this.fullyDubbed || this.switchingVoice;
    const chars = this.project.cues.reduce((n, cue) =>
      n + (!all && this.segments.has(cue.id) ? 0 : [...(cue.targetText || cue.sourceText)].length), 0);
    return estimateSpeech(this.pricing, this.selectedVoice.voiceModel, chars);
  }

  private status(step: WebStageKey, details: Omit<WebStageProgress, 'step' | 'startedAtMs'> = {}) {
    const now = Date.now();
    const previous = this.stageProgress;
    const startedAtMs = previous?.step === step ? previous.startedAtMs : now;
    this.stageProgress = {
      step, startedAtMs, requestStartedAtMs: now, autoDub: previous?.autoDub,
      minimum: previous ? progressPercent(previous, now) : 0, ...details
    };
    this.render();
  }

  private async run(step: WebStageKey, work: (engine: Engine, signal: AbortSignal) => Promise<void>,
    workflow: 'start' | 'resume' | 'standalone' = 'standalone', srt = this.isSrt) {
    if (this.controller) return;
    // Every paid studio action (including retries and one-line edits) enters through preflight.
    if (this.isSample && step === 'preflight') return this.showSampleNotice();
    const controller = this.controller = new AbortController();
    const { signal } = controller;
    this.error = this.completed = undefined;
    if (workflow === 'start' || step === 'restore') this.failedDubbingCueIds = [];
    const autoDub = workflow !== 'standalone' && !!this.project.dubbing;
    const minimum = workflow === 'resume'
      ? Math.max(this.pausedPercent, resumePercent(this.project) * (autoDub ? 0.72 : 1)) : 0;
    const source = workflow === 'standalone' ? 'standalone' : srt ? 'srt' : 'media';
    this.workflow = { source, sample: this.isSample, paired: !this.isSample && source === 'media' && (workflow !== 'resume' || !this.project.cues.length),
      resumeAt: workflow === 'resume' ? resumeStage(this.project) : undefined };
    if (workflow === 'start') this.pausedPercent = 0;
    this.status(step, { autoDub, minimum });
    try {
      await withWakeLock(async () => {
        const engine = this.engine ??= await this.adapters.loadEngine();
        signal.throwIfAborted();
        if (this.workflow.paired) this.workflow.paired = engine.subtitleEngine() === 'wasm';
        await work(engine, signal);
      });
    } catch (error) {
      if (!signal.aborted && (error as Error)?.name !== 'AbortError') this.error = error;
    } finally {
      // A completed reply can precede Go's progress event, including on abort.
      if (this.controller === controller && this.stageProgress?.step === 'translate' && !this.completed &&
          checkpointPercent(this.stageProgress) > (this.project.subtitleProgress ?? 0)) {
        await this.save();
      } else if (workflow !== 'standalone') await this.flush();
      if (this.controller === controller) {
        if (workflow !== 'standalone' && this.stageProgress) {
          this.pausedPercent = this.completed ? 0 : progressPercent(this.stageProgress, Date.now());
        }
        this.controller = undefined;
        this.stageProgress = undefined;
        this.render();
      }
    }
  }

  cancel = () => {
    this.controller?.abort();
    if (!this.isSample) this.adapters.paywall.getSnapshot()?.cancel();
  };

  private save(takes: (AudioTake | Promise<AudioTake>)[] = []) {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const jobId = this.id;
    if (!jobId) return this.saves;
    if (this.stageProgress && (this.step === 'transcribe' || this.step === 'translate' || this.step === 'finalizing')) {
      this.project.subtitleProgress = Math.max(this.project.subtitleProgress ?? 0, checkpointPercent(this.stageProgress));
    }
    const snapshot = structuredClone(this.project);
    const status = !snapshot.cues.length || this.pending.length ? 'needs_input' : 'completed';
    this.storage = 'pending';
    const write = this.saves.then(async () => {
      let result: SaveResult;
      try {
        const records = takes.length ? await Promise.all(takes) : [];
        result = await this.adapters.history.jobStore.saveProject(snapshot, records, { jobId, status });
      } catch { result = 'unavailable'; }
      if (result === 'text-only') this.textOnly = true;
      if (write === this.saves && !this.saveTimer) {
        this.storage = result === 'saved' && this.textOnly ? 'text-only' : result;
        this.render();
      }
    });
    this.saves = write;
    return write;
  }

  flush = async () => {
    await Promise.all(this.fits);
    return this.saveTimer !== undefined ? this.save() : this.saves;
  };

  setDefaultVoice(voiceId: string) {
    this.change({ voiceId });
    this.automaticVoice = !this.id;
  }

  change(patch: Partial<Pick<ProjectState, 'voiceModel' | 'voiceId' | 'dubbing' | 'targetLanguage' | 'sourceLanguage' |
    'style' | 'clipLimitSec' | 'cues'>>) {
    if (this.isSample && (patch.voiceId !== undefined || patch.voiceModel !== undefined)) return this.showSampleNotice();
    if (patch.voiceId !== undefined || patch.voiceModel !== undefined) this.automaticVoice = false;
    if (this.automaticVoice && patch.targetLanguage && patch.targetLanguage !== this.project.targetLanguage) {
      patch = { ...patch, voiceId: '' };
    }
    if (patch.cues && patch.cues !== this.project.cues) {
      // Edits replace the array and only the changed rows. Never snapshot audio.
      const before = new Map(this.project.cues.map(c => [c.id, c.targetText]));
      patch = { ...patch, cues: patch.cues.map(c => before.has(c.id) && before.get(c.id) !== c.targetText
        ? { ...c, targetEdited: true } : c) };
      this.past.push(this.project.cues);
      if (this.past.length > 30) this.past.shift();
      this.future.length = 0;
    }
    this.applyChange(patch);
  }

  private reconcileTakes(cues: CueItem[], previous = this.project.cues) {
    const before = new Map(previous.map(c => [c.id, c]));
    const after = new Map(cues.map(c => [c.id, c]));
    const next = new Map(this.segments);
    const changed = new Map<FittedDubbingSegment, boolean>();
    let replaced = false;
    for (const take of new Set(next.values())) {
      const key = takeSnapshot(take, before);
      if (key === takeSnapshot(take, after)) continue;
      const pending = this.fitting.get(take.cueId);
      if (pending) {
        pending.abort();
        this.fitting.delete(take.cueId);
        this.interrupted.add(key);
      }
      this.retiredTakes.set(key, take);
      const ids = members(take);
      ids.forEach(id => next.delete(id));
      if (ids.every(id => after.has(id) && before.get(id)?.targetText === after.get(id)?.targetText &&
          before.get(id)?.sourceText === after.get(id)?.sourceText)) {
        const first = ids[0]!, last = ids.at(-1)!;
        changed.set(take, !pending && before.get(first)?.startSec === after.get(first)?.startSec &&
          before.get(last)?.endSec === after.get(last)?.endSec);
      } else {
        replaced ||= ids.some(id => !after.has(id));
        ids.forEach(id => this.redubIds.add(id));
      }
    }
    // Restore a whole unit atomically, never just the first row of a group.
    for (const [key, take] of this.retiredTakes) {
      const ids = members(take);
      if (ids.some(id => next.has(id)) || key !== takeSnapshot(take, after)) continue;
      if (this.interrupted.delete(key)) changed.set(take, false);
      else ids.forEach(id => next.set(id, take));
      this.retiredTakes.delete(key);
    }
    this.segments = next;
    for (const [take, internal] of changed) {
      const ids = members(take);
      if (ids.some(id => next.has(id))) continue;
      const first = after.get(ids[0]!)!, last = after.get(ids.at(-1)!)!;
      const window = { ...first, endSec: last.endSec };
      ids.forEach(id => next.set(id, take));
      const controller = new AbortController();
      this.fitting.set(take.cueId, controller);
      const fit = this.refit(take, window, internal, { ...this.project, cues }, controller.signal).finally(() => {
        this.fits.delete(fit);
        if (controller.signal.aborted) return;
        if (this.fitting.get(take.cueId) === controller) this.fitting.delete(take.cueId);
        this.render();
      });
      this.fits.add(fit);
    }
    if (replaced || this.redubIds.size) {
      this.redubIds = new Set(cues.filter(c => !next.has(c.id) &&
        (this.redubIds.has(c.id) || !before.has(c.id))).map(c => c.id));
    }
  }

  private async refit(take: FittedDubbingSegment, cue: CueItem, internal: boolean, project: ProjectState, signal: AbortSignal) {
    let worker: InstanceType<Engine['StretchWorker']> | undefined;
    try {
      const engine = this.engine ?? await this.adapters.loadEngine();
      worker = new engine.StretchWorker(signal);
      const ids = members(take);
      const fitted = internal ? take : { ...take, cueIds: ids, ...await engine.fitDubbingSegment({
        cue, wav: take.wav, text: take.spokenText ?? take.text, skipTts: take.skipTts, worker
      }) };
      signal.throwIfAborted();
      const record = await makeAudioTake(project, { ...fitted, cueIds: ids });
      signal.throwIfAborted();
      if (ids.some(id => this.segments.get(id) !== take)) return;
      this.segments = new Map(this.segments);
      ids.forEach(id => this.segments.set(id, fitted));
      this.fitting.delete(take.cueId);
      await this.save([record]);
    } catch (error) {
      if (!signal.aborted) this.error = error;
    } finally { worker?.dispose(); }
  }

  private activateTrack(next: ReturnType<typeof dubbingTrack>) {
    const { voiceModel, voiceId, cues } = this.project;
    const captions = this.project.voiceCaptions;
    if (captions && !captions[voiceKey(next)]) {
      captions[voiceKey(next)] = { ...captions[voiceKey(this.project)] };
    }
    const target = voiceCues(this.project, next);
    if (voiceId && (this.segments.size || this.retiredTakes.size)) {
      this.tracks.set(voiceKey(this.project), Object.assign(this.track, { voiceModel, voiceId, cues }));
    }
    this.tracks.delete(voiceKey(next));
    this.track = next;
    this.pendingVoice = undefined;
    this.project = { ...this.project, voiceModel: next.voiceModel, voiceId: next.voiceId, cues: target };
    if (next.cues !== target) this.reconcileTakes(target, next.cues);
    if (this.step !== 'restore') {
      const repairs = this.repairCaptions();
      if (repairs.length) void this.save(repairs);
    }
  }

  private selectVoice(voiceModel: Voice['voiceModel'], voiceId: string) {
    if (this.step || this.refitting) return;
    if (!voiceId && voiceModel !== this.selectedVoice.voiceModel) {
      voiceId = voiceModel === this.project.voiceModel ? this.project.voiceId :
        [...this.tracks.values()].reverse().find(t => t.voiceModel === voiceModel)?.voiceId ?? '';
    }
    const choice = { voiceModel, voiceId };
    this.pendingVoice = undefined;
    if (voiceKey(choice) === voiceKey(this.project)) return;
    const cached = this.tracks.get(voiceKey(choice));
    if (cached) {
      const previous = this.track;
      this.activateTrack(cached);
      if (!this.segments.size && previous.segments.size) {
        this.activateTrack(previous);
        this.pendingVoice = choice;
      }
    } else if (this.segments.size) {
      this.pendingVoice = choice;
    } else {
      this.activateTrack(dubbingTrack({ ...choice, cues: this.project.cues }));
    }
  }

  private applyChange({ voiceModel, voiceId, ...patch }: Partial<ProjectState>) {
    if (voiceModel !== undefined || voiceId !== undefined) {
      const active = voiceKey(this.project);
      this.selectVoice(voiceModel ?? this.selectedVoice.voiceModel, voiceId ?? (voiceModel ? '' : this.selectedVoice.voiceId));
      if (active === voiceKey(this.project) && !Object.keys(patch).length) {
        this.render();
        return;
      }
    }
    if (patch.cues) {
      // Direct edits are shared across voices. Script syncs are voice-specific.
      if (this.project.voiceCaptions) {
        const next = new Map(patch.cues.map(c => [c.id, c.targetText]));
        for (const cue of this.project.cues) {
          if (next.get(cue.id) !== cue.targetText) {
            for (const captions of Object.values(this.project.voiceCaptions)) delete captions[cue.id];
          }
        }
      }
      this.reconcileTakes(patch.cues);
      this.failedDubbingCueIds = this.failedDubbingCueIds.filter(id => patch.cues!.some(c => c.id === id));
      if (this.id) this.adapters.telemetry.trackEvent(this.id, 'web_subtitle_edited', 'text');
    }
    this.project = { ...this.project, ...patch };
    this.completed = undefined;
    if (this.id) {
      this.storage = 'pending';
      clearTimeout(this.saveTimer);
      this.saveTimer = window.setTimeout(() => void this.save(), 250);
    }
    this.render();
  }

  dispose() {
    this.clearExportDownload();
    this.thumbnailController?.abort();
    this.cancel();
    this.controller = undefined;
    void this.flush();
    if (this.url) URL.revokeObjectURL(this.url);
  }

  restore(id: string) {
    return this.run('restore', async (engine, signal) => {
      const { project, audioTakes, waveform } = await this.adapters.history.jobStore.loadProject(id);
      signal.throwIfAborted();
      if (!project) throw new Error('missing_project');
      this.past.length = this.future.length = 0;
      this.tracks.clear();
      this.pendingVoice = undefined;
      this.track = dubbingTrack(project);
      this.pausedPercent = 0;
      this.project = project;
      this.waveform = waveform;
      this.previewOriginal = false;
      this.id = id;
      this.storage = 'saved';
      this.render();
      if (!this.isSrt) {
        try {
          const file = /^sample-10s\.mp4:\d+:0$/.test(project.fingerprintKey)
            ? await sampleFile(engine, signal)
            : await this.adapters.history.jobStore.media.loadProjectMedia(id);
          signal.throwIfAborted();
          if (file) {
            await this.attach(file, engine, signal);
            this.cacheThumbnail();
          }
        } catch {
          // A missing or unreadable local source must not prevent text or audio recovery.
          signal.throwIfAborted();
        }
      }
      const takes = audioTakes.sort((a,b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
      if (!takes.length) return;
      const worker = new engine.StretchWorker(signal);
      const corrected: AudioTake[] = [];
      try {
        for (const take of takes) {
          signal.throwIfAborted();
          const voiceModel = take.voiceModel === 'tts-1' ? 'tts-1' : 'grok-tts';
          const voice = { voiceModel, voiceId: take.voiceId } as const;
          const key = voiceKey(voice);
          const track = key === voiceKey(project) ? this.track : this.tracks.get(key) ?? dubbingTrack({ ...voice, cues: voiceCues(project, voice) });
          const ids = take.cueIds ?? [take.cueId];
          const cue = track.cues.find(c => c.id === take.cueId);
          if (!cue || (!take.cueIds && cue.targetEdited) || ids.some(id => track.segments.has(id))) continue;
          const display = cue.targetText.trim() || cue.sourceText;
          const trackProject = { ...project, ...voice, cues: track.cues };
          if (take.textHash !== (take.cueIds ? await captionHash(trackProject, ids) : await sha256Hex(display))) continue;
          try {
            const last = project.cues.find(c => c.id === ids.at(-1))!;
            const plan = take.status !== 'pending_fit' && take.borrowedWindowMs &&
              take.actualStartSec !== undefined && take.actualEndSec !== undefined ? {
              new_start: take.actualStartSec, new_end: take.actualEndSec, speed_factor: take.speedFactor,
              original_start: 0, original_end: take.borrowedWindowMs / 1000
            } : undefined;
            const fitted = await engine.fitDubbingSegment({ cue: { ...cue, endSec: last.endSec },
              text: take.spokenText ?? display, wav: take.wav, worker, plan, skipTts: take.skipTts });
            const segment = { ...fitted, cueIds: ids, unitId: take.unitId, previousSpokenText: take.previousSpokenText,
              previousTake: take.previousTake, previousCueTexts: take.previousCueTexts, skipTts: take.skipTts };
            for (const id of ids) track.segments.set(id, segment);
            if (track !== this.track) this.tracks.set(key, track);
            if (take.status === 'pending_fit' || (take.status === 'needs_shorten' &&
                (fitted.status !== take.status || fitted.speedFactor !== take.speedFactor))) {
              corrected.push(await makeAudioTake(trackProject, segment));
            }
          } catch {
            signal.throwIfAborted();
            this.storage = 'text-only';
          }
        }
      } finally { worker.dispose(); }
      signal.throwIfAborted();
      // Older drafts could persist a new selection even though only the previous voice had audio.
      const fallback = !this.segments.size && this.tracks.values().next().value;
      if (fallback) {
        this.activateTrack(fallback);
        if (project.voiceId) this.pendingVoice = { voiceModel: project.voiceModel, voiceId: project.voiceId };
      }
      const repairs = this.repairCaptions();
      if (corrected.length || repairs.length || fallback) await this.save([...corrected, ...repairs]);
    });
  }

  private cacheThumbnail(replace = false) {
    this.thumbnailController?.abort();
    const { id, source, project } = this;
    if (!id || !source || (project.thumbnail && !replace)) return;
    const store = this.adapters.history.jobStore;
    if (replace && project.thumbnail) {
      project.thumbnail = undefined;
      void store.saveThumbnail(id, project.fingerprintKey, undefined).catch(() => undefined);
    }
    if (!this.media?.hasVideo) return;
    const { signal } = this.thumbnailController = new AbortController();
    void videoThumbnail(source, signal).then(async jpeg => {
      if (!jpeg || signal.aborted || this.id !== id || this.source !== source) return;
      this.project.thumbnail = jpeg;
      await store.saveThumbnail(id, project.fingerprintKey, jpeg);
    }).catch(() => { /* History can always use its placeholder. */ });
  }

  private async attach(file: File, engine: Engine, signal: AbortSignal) {
    if (!/\.(mp4|mov|webm|mp3|m4a|wav)$/i.test(file.name)) throw new Error('unsupported_file');
    const media = await engine.inspectMediaFile(file);
    if (!media.hasAudio && !this.project.cues.length) throw new Error('no_audio_track');
    if (media.hasVideo) this.caps = await engine.probeWebCodecsSupport(media.target.width, media.target.height);
    signal.throwIfAborted();
    this.media = media;
    this.project.durationSec = media.durationSec;
    this.project.firstAudioPtsSec ??= media.firstAudioPtsSec;
    if (this.url) URL.revokeObjectURL(this.url);
    this.source = file;
    this.url = URL.createObjectURL(file);
  }

  reattach(file: File, l: LocalizeCopy) {
    if (this.isSample) return;
    if (this.project.fingerprintKey !== fingerprintKey(file) &&
        !window.confirm(l('文件指纹不匹配，字幕和配音可能不同步。仍使用这个文件？',
          'File fingerprint mismatch. Subtitles and audio may be out of sync. Use this file anyway?'))) return;
    return this.run('reading', async (engine, signal) => {
      await this.attach(file, engine, signal);
      this.cacheThumbnail(true);
      if (this.id) void this.adapters.history.jobStore.media.cacheProjectMedia(this.id, file);
    });
  }

  private startSample(locale: string, target: string, dubbing: boolean) {
    this.isSample = true;
    this.adapters.telemetry.trackSampleRun('start');
    const project = this.project;
    project.dubbing = dubbing;
    project.sourceLanguage = 'en';
    if (target) project.targetLanguage = target;
    else if (project.targetLanguage === 'en') project.targetLanguage = /^zh(?:-|$)/i.test(locale) ? 'zh_cn' : 'es';
    project.clipLimitSec = null;
    project.voiceId = '';
    this.pendingVoice = undefined;
    return this.run('reading', async (engine, signal) => {
      const demo = await import('./sample-demo-data.js');
      signal.throwIfAborted();
      const track = this.sampleTrack = demo.sampleTrack(project.targetLanguage);
      if (track) {
        project.voiceModel = narrator.voiceModel;
        project.voiceId = narrator.voiceId;
      }
      this.track = dubbingTrack(project);
      const dub = !!project.dubbing && !!track;
      this.status('reading', { ratio: 0, autoDub: dub });
      const media = await demo.sampleMedia(signal);
      await this.attach(media, engine, signal);
      // Use the film timeline, independent of container rounding and AAC priming.
      project.durationSec = demo.durationSec;
      project.firstAudioPtsSec = 0;
      project.fingerprintKey = fingerprintKey(media);
      await demo.streamSample(project.targetLanguage, dub, signal, (cues, progress) => {
        project.cues = cues;
        this.status(progress.step, progress);
      });
      if (dub) await this.dubSample(engine, signal);
      else this.completed = 'translate';
    }, 'start');
  }

  private async dubSample(engine: Engine, signal: AbortSignal) {
    const demo = await import('./sample-demo-data.js');
    signal.throwIfAborted();
    const { cues } = this.project;
    const original = demo.sampleCues(this.project.targetLanguage);
    if (!this.sampleTrack || this.segments.size || cues.length !== original.length ||
        cues.some((c, i) => c.targetText !== original[i]!.targetText)) return this.showSampleNotice();
    this.sampleNotice = false;
    this.project.dubbing = true;
    this.status('dubbing', { ratio: 0, totalItems: cues.length, completedItems: 0 });
    await demo.sampleDubbing(this.sampleTrack, cues, engine.fitDubbingSegment, signal, (take, done) => {
      this.segments = new Map(this.segments).set(take.cueId, take);
      this.status('dubbing', { ratio: done / cues.length, totalItems: cues.length, completedItems: done });
    });
    this.adapters.telemetry.trackSampleRun('dub_complete');
    this.completed = 'dubbing';
  }

  start(file: File | undefined, created: (id: string) => void, {
    confirmSameLanguage = false, sampleLocale = 'en', sampleTarget = '', sampleDubbing = !!this.project.dubbing
  } = {}) {
    if (this.isSample || this.step) return;
    if (!file && this.id) return;
    if (!file) return this.startSample(sampleLocale, sampleTarget, sampleDubbing);
    const srt = /\.srt$/i.test(file.name);
    return this.run('reading', async (engine, signal) => {
      if (srt) {
        const cues = parseSrt(await file.text());
        if (!cues.length) throw new Error('invalid_srt');
        this.project.cues = cues.map(({ id, startSec, endSec, primary, secondary }) =>
          ({ id, startSec, endSec, sourceText: secondary || primary, targetText: secondary ? primary : '' }));
      } else await this.attach(file, engine, signal);
      signal.throwIfAborted();
      if (srt || (this.media?.durationSec ?? 0) <= budgetClipLimitSec) this.project.clipLimitSec = null;
      this.project.fingerprintKey = fingerprintKey(file);
      if (confirmSameLanguage) this.project.confirmedTarget = this.project.targetLanguage;
      const id = this.id = crypto.randomUUID();
      this.tracks.clear();
      delete this.project.voiceCaptions;
      this.track = dubbingTrack(this.project);
      this.pendingVoice = undefined;
      this.adapters.telemetry.trackEvent(id, 'web_file_selected', srt ? 'srt' : this.media?.hasVideo ? 'video' : 'audio');
      const saved = this.save();
      created(id);
      await saved;
      signal.throwIfAborted();
      if (!srt) this.cacheThumbnail();
      if (!srt && this.storage !== 'unavailable') {
        void this.adapters.history.jobStore.media.cacheProjectMedia(id, file);
      }
      await this.translate(engine, signal);
    }, 'start', srt);
  }

  private options(stage: Stage, signal: AbortSignal): PaywallOptions {
    return {
      accountId: this.owner, taskId: this.id!, stage, unitScale: Number(this.pricing?.unitScale),
      flush: async () => { await this.flush(); signal.throwIfAborted(); },
      onBalance: summary => { this.credits = availableCredits(summary, this.pricing); }
    };
  }

  private async identify(signal: AbortSignal) {
    const state = await this.adapters.account.getState({ checkAuthorization: true });
    signal.throwIfAborted();
    const account = state.account?.id ?? await this.adapters.paywall.requireLogin(this.owner, this.options('preflight', signal).flush);
    if (this.owner && this.owner !== account) throw new Error('account_changed');
    this.owner = account;
    const opts = this.options('preflight', signal);
    this.pricing = await this.adapters.paywall.resume(this.adapters.fetchPricingReference, opts);
    const summary = await this.adapters.paywall.resume(() => this.adapters.account.getSummary(), opts);
    this.credits = availableCredits(summary, this.pricing);
    signal.throwIfAborted();
  }

  get languageConflict() {
    const { sourceLanguage, targetLanguage, transcript, cues } = this.project;
    if (sourceLanguage || cues.length || !transcript || transcript.confirmedTarget === targetLanguage ||
        this.project.confirmedTarget === targetLanguage) return false;
    return transcript.chunks.some(chunk => sameLanguage(chunk.language, targetLanguage, true));
  }

  continueTranslation(targetLanguage: string) {
    const { transcript } = this.project;
    if (this.controller || !transcript || !this.languageConflict) return;
    this.applyChange({ targetLanguage, transcript: { ...transcript, confirmedTarget: targetLanguage } });
    return this.resume();
  }

  resume(full = false) {
    if (this.languageConflict) return;
    // Only a confirmed preview upgrade may replace finished subtitles and paid takes.
    if (full && (!this.project.clipLimitSec || !this.source)) return;
    if (!full && this.project.cues.length && !this.pending.length) return;
    return this.run('preflight', (engine, signal) => this.translate(engine, signal, full), full ? 'start' : 'resume');
  }

  private async translate(engine: Engine, signal: AbortSignal, full = false) {
    const { paywall, telemetry } = this.adapters;
    const id = this.id!;
    const project = this.project;
    const transcribe = !!this.source && (full || (!project.cues.length && !project.transcript));
    const cached = !project.cues.length && project.transcript;
    if (transcribe || cached || this.pending.length) {
      this.status('preflight');
      await this.identify(signal);
      const cost = estimateTranslation(this.pricing, full ? this.media!.durationSec : this.duration,
        transcribe ? undefined : cached ? cached.chunks.reduce((sum, c) => sum + (c.text?.length ?? 0), 0)
          : this.pending.reduce((sum, cue) => sum + cue.sourceText.length, 0));
      if (this.credits !== undefined && this.credits < cost.total) {
        const answer = await paywall.showPaywall({ ...this.options('preflight', signal), credits: this.credits,
          estimate: cost.total, allowClip: transcribe && !full && this.duration > budgetClipLimitSec });
        if (answer === 'clip') project.clipLimitSec = budgetClipLimitSec;
      }
    }
    if (transcribe && this.source) {
      if (full) project.subtitleProgress = undefined;
      const limit = full ? undefined : project.clipLimitSec ?? undefined;
      this.status('extract');
      const audio = await engine.extractAudio({ file: this.source, signal, maxDurationSec: limit,
        onProgress: (ratio, sublabel) => this.status('extract', { ratio, sublabel }) });
      const chunks = audio.chunks.filter(chunk => !chunk.skippedSilent);
      telemetry.trackEvent(id, 'web_audio_extracted', limit ? 'budget_3min' : chunks[0]?.format ?? 'wav');
      if (!chunks.length) throw new Error('no_speech');
      const model = limit ? 'budget_3min' : 'whisper-1';
      telemetry.trackEvent(id, 'web_transcribe_start', model);
      // A different file, clip range or silence cut must not reuse partial timing.
      const key = await sha256Hex(JSON.stringify([fingerprintKey(this.source), project.sourceLanguage, limit,
        chunks.map(chunk => [chunk.startSec, chunk.durationSec])]));
      const results = project.partialAsr?.key === key ? project.partialAsr.chunks : [];
      for (const [index, chunk] of chunks.entries()) {
        if (index < results.length) continue;
        signal.throwIfAborted();
        const part = { chunkIndex: index + 1, chunkTotal: chunks.length };
        const uploading = (ratio?: number) => this.status('transcribe', { ...part, sublabel: 'uploading', ratio });
        uploading();
        results.push(await paywall.resume(accountId => engine.transcribeChunk(chunk, {
          accountId, signal, language: project.sourceLanguage, onUploadProgress: uploading,
          onStageChange: stage => stage === 'uploading' ? uploading() : this.status('transcribe', {
            ...part, sublabel: stage, ratio: chunks.length > 1 ? index / chunks.length : undefined,
            estimatedSeconds: Math.max(8, Math.round(chunk.durationSec / 15))
          })
        }),
          this.options('transcribe', signal)));
        this.status('transcribe', { ...part, ratio: 1 });
        if (results.length < chunks.length) {
          project.partialAsr = { key, chunks: results };
          await this.save();
        }
      }
      project.partialAsr = undefined;
      if (!results.some(c => c.text?.trim() || c.words?.length || c.segments?.length)) throw new Error('no_speech');
      const { width, height } = this.media!.target;
      project.transcript = { chunks: results, portrait: height > width };
      project.chatCache = {};
      project.firstAudioPtsSec = audio.firstAudioPtsSec;
      this.past.length = this.future.length = 0;
      project.cues = [];
      delete project.voiceCaptions;
      project.brief = { terms: [] };
      if (full) project.clipLimitSec = null;
      this.track = dubbingTrack(project);
      this.tracks.clear();
      this.pendingVoice = undefined;
      telemetry.trackEvent(id, 'web_transcribe_done', model);
      await this.save();
    }
    if (!project.cues.length && project.transcript) {
      signal.throwIfAborted();
      // Pause after the durable ASR checkpoint, before either engine can request a glossary.
      if (this.languageConflict) return;
      const { chunks } = project.transcript;
      this.workflow.paired = engine.subtitleEngine() === 'wasm' && chunks.some(c => c.text?.trim() || c.words?.length);
      if (this.workflow.paired) {
        await this.translateTranscript(engine, signal, project.transcript);
      } else {
        project.cues = engine.segmentWhisper(chunks);
        if (!project.cues.length) throw new Error('no_speech');
        await this.save();
      }
    }
    if (this.pending.length) {
      this.status('terminology');
      const opts = this.options('translate', signal);
      const { targetLanguage } = project;
      // Keep context_before, retry IDs and the idempotency key intact across pauses.
      const request: typeof chatJson = (_, prompt, input, tokens) => paywall.resume(accountId =>
        chatJson({ accountId, signal }, prompt, input, tokens), opts);
      const options = { accountId: this.owner, targetLanguage, signal, request };
      project.brief = await engine.extractTranslationBrief(project.cues, options);
      const totalItems = project.cues.length;
      const report = (chunkIndex: number, chunkTotal: number, waiting = true) => {
        const completedItems = totalItems - this.pending.length;
        const ratio = completedItems / totalItems;
        this.status('translate', { chunkIndex, chunkTotal, completedItems, totalItems, ratio,
          requestShare: waiting ? (1 - ratio) / Math.max(1, chunkTotal - chunkIndex + 1) : 0 });
      };
      await engine.translateCueBatches(this.pending, {
        ...options, onBatchStart: report, onBatch: async batch => {
          const translated = new Map(batch.map(c => [c.id, c]));
          this.past.length = this.future.length = 0;
          project.cues = project.cues.map(cue => translated.get(cue.id) ?? cue);
          report(this.stageProgress?.chunkIndex ?? 1, this.stageProgress?.chunkTotal ?? 1, false);
          if (!this.pending.length) this.status('finalizing');
          await this.save();
        }
      }, project.brief);
    }
    signal.throwIfAborted();
    if (this.step !== 'finalizing') this.status('finalizing');
    telemetry.trackEvent(id, 'web_translate_done', this.isSrt ? 'srt' : 'deepseek-v4_1-flash');
    if (project.dubbing && project.cues.length && !this.pending.length && !this.fullyDubbed) {
      this.status('dubbing', { ratio: 0 });
      await this.dub(engine, signal);
    } else this.completed = 'translate';
  }

  private async translateTranscript(engine: Engine, signal: AbortSignal, transcript: NonNullable<ProjectState['transcript']>) {
    const project = this.project;
    const opts = this.options('translate', signal);
    // A sibling request can finish while the login or payment dialog is open.
    // Persist those replies immediately and drain them before replaying the rejected call.
    let pauses = 0;
    const chat = engine.checkpointChat(project, this.owner, () => {
      if (pauses) void this.save();
      else {
        this.storage = 'pending';
        this.saveTimer ??= window.setTimeout(() => void this.save(), 2000);
      }
    }, work => {
      let paused = false;
      return this.adapters.paywall.resume(async account => {
        if (paused) {
          await opts.flush();
          paused = false;
          pauses--;
        }
        return work(account);
      }, { ...opts, flush: () => {
        if (!paused) pauses++;
        paused = true;
        return opts.flush();
      } });
    });
    this.status('translate', { sublabel: 'aligning', ratio: 0 });
    const input = engine.subtitleInput(transcript, this.duration, project.targetLanguage, project.sourceLanguage);
    if (!input.transcript.words.length || !input.transcript.text.trim()) throw new Error('no_speech');
    this.status('translate', { sublabel: 'aligning', ratio: 1 });
    this.status('terminology');
    project.brief = await engine.extractTranslationBrief([{
      id: 'transcript', sourceText: input.transcript.text, targetText: '', startSec: 0, endSec: this.duration
    }], {
      accountId: this.owner, targetLanguage: project.targetLanguage, signal,
      request: async (_, system, data, tokens) => JSON.parse(await chat('terminology', system, data, tokens, signal))
    });
    let stage = 'align';
    let grouped = 0;
    // Go splits requests adaptively. Count completed calls without assuming a
    // fixed total, reserving the end of the range for the stage transition.
    const grouping = (waiting: boolean) => this.status('translate', {
      sublabel: 'grouping', ratio: grouped / (grouped + 3),
      requestShare: waiting ? 3 / ((grouped + 3) * (grouped + 4)) : 0
    });
    const cues = await engine.runSubtitlePipeline({ ...input, brief: project.brief }, {
      signal,
      chat: async (prompt, tokens, requestSignal) => {
        if (stage === 'group') grouping(true);
        const result = await chat(stage, 'Return only the requested JSON object.', prompt, tokens, requestSignal);
        if (stage === 'group') {
          grouped++;
          grouping(false);
        }
        return result;
      },
      onProgress: (step, completedItems, totalItems) => {
        stage = step;
        if (step === 'group') grouping(false);
        if (step === 'translate') {
          this.status('translate', { sublabel: 'translating', completedItems, totalItems,
            ratio: totalItems ? completedItems / totalItems : 0, requestShare: totalItems ? 12 / totalItems : 0 });
        }
      }
    });
    signal.throwIfAborted();
    this.status('finalizing');
    project.cues = cues.map(({ source, target, startMs, endMs, ...alignment }, i) => ({
      ...alignment, id: `cue-${i + 1}`, startSec: startMs / 1000, endSec: endMs / 1000, sourceText: source, targetText: target
    }));
    await this.save();
  }

  generate(cue?: CueItem, shorten = false) {
    return this.run('preflight', (engine, signal) => this.dub(engine, signal, { one: cue, shorten }));
  }

  generateSelected(regenerate = false) {
    if (this.isSample) {
      if (regenerate || this.segments.size || !this.sampleTrack) return this.showSampleNotice();
      return this.run('dubbing', (engine, signal) => this.dubSample(engine, signal));
    }
    if (this.step || this.refitting || this.pending.length || !this.project.cues.length || this.fullyDubbed !== regenerate) return;
    const selected = this.pendingVoice;
    if (selected && !selected.voiceId) return;
    this.change({ dubbing: true });
    return this.run('preflight', (engine, signal) => this.dub(engine, signal,
      { selected, regenerationId: regenerate ? crypto.randomUUID() : undefined }));
  }

  shortenOverruns() {
    const ids = new Set(this.overruns.map(cue => cue.id));
    if (ids.size) return this.run('preflight', (engine, signal) => this.dub(engine, signal, { shorten: true, retry: ids }));
  }

  redubDialogue(cue: CueItem, text: string) {
    if (!text.trim() || !this.segments.has(cue.id)) return;
    return this.run('preflight', (engine, signal) => this.dub(engine, signal, { one: cue, dialogue: { text: text.trim() } }));
  }

  // This is an atomic change of a take and its display text, not a user edit
  // that invalidates the take. Keep the alternate tracks' caption hashes intact.
  private writeCaptions(ids: string[], texts: string[]) {
    const captions = this.project.voiceCaptions ??= {};
    const active = voiceKey(this.project);
    const updates = new Map(ids.map((id, i) => [id, texts[i]!]));
    this.project.cues = this.project.cues.map(c => {
      const targetText = updates.get(c.id);
      if (targetText === undefined || targetText === c.targetText) return c;
      for (const key of this.tracks.keys()) (captions[key] ??= {})[c.id] ??= c.targetText;
      (captions[active] ??= {})[c.id] = targetText;
      return { ...c, targetText };
    });
  }

  private syncTake(take: FittedDubbingSegment, original?: FittedDubbingSegment) {
    const spoken = take.spokenText?.trim();
    if (!spoken || take.skipTts) return take;
    const ids = members(take);
    const rows = ids.map(id => this.project.cues.find(c => c.id === id)!);
    if (matchesDialogue(spoken, rows)) return take;
    const previousCueTexts = rows.map(c => c.targetText);
    this.writeCaptions(ids, distributeDialogue(spoken, rows));
    if (!original || members(original).length !== ids.length) {
      return { ...take, cueIds: ids, previousCueTexts: take.previousCueTexts ?? previousCueTexts };
    }
    const { actualStartSec, actualEndSec, borrowedWindowMs, speedFactor, previousSpokenText } = original;
    return {
      ...take, cueIds: ids, previousSpokenText: original.spokenText ?? original.text, previousCueTexts,
      previousTake: { actualStartSec, actualEndSec, borrowedWindowMs, speedFactor, previousSpokenText,
        wav: take === original ? undefined : original.wav }
    };
  }

  // Only repair recordings that survived the draft hash or track edit checks.
  private repairCaptions() {
    const repairs: Promise<AudioTake>[] = [];
    for (const take of new Set(this.segments.values())) {
      const synced = this.syncTake(take);
      if (synced === take) continue;
      for (const id of members(take)) this.segments.set(id, synced);
      repairs.push(makeAudioTake(this.project, synced));
    }
    return repairs;
  }

  private publishTake(take: FittedDubbingSegment) {
    this.segments = new Map(this.segments);
    for (const id of members(take)) {
      this.segments.set(id, take);
      this.redubIds.delete(id);
    }
    return this.save([makeAudioTake(this.project, take)]);
  }

  syncToSubtitles(cue: CueItem) {
    const take = this.segments.get(cue.id);
    if (!take || this.step || this.refitting) return;
    const saved = this.publishTake(this.syncTake(take, take));
    this.render();
    return saved;
  }

  undoRewrite(cue: CueItem) {
    const take = this.segments.get(cue.id);
    const text = take?.previousSpokenText;
    if (!take || !text || this.refitting) return;
    return this.run('preflight', async (engine, signal) => {
      const previous = take.previousTake;
      if (previous && take.previousCueTexts) {
        const ids = members(take);
        const last = this.project.cues.find(c => c.id === ids.at(-1))!;
        const fitted = previous.wav ? await engine.fitDubbingSegment({
          cue: { ...cue, endSec: last.endSec }, text, wav: previous.wav, plan: {
            new_start: previous.actualStartSec, new_end: previous.actualEndSec ?? last.endSec,
            original_start: 0, original_end: previous.borrowedWindowMs / 1000, speed_factor: previous.speedFactor
          }
        }) : take;
        signal.throwIfAborted();
        this.writeCaptions(ids, take.previousCueTexts);
        await this.publishTake({ ...fitted, unitId: take.unitId, cueIds: ids, previousTake: undefined,
          previousCueTexts: undefined, previousSpokenText: previous.previousSpokenText });
        return;
      }
      const wav = this.id ? await this.adapters.history.jobStore.originalRecording(this.id, this.project, take, text) : undefined;
      signal.throwIfAborted();
      if (!wav) throw new Error('missing_original_recording');
      await this.dub(engine, signal, { one: cue, dialogue: { text, wav } });
    });
  }

  retryFailed() {
    const ids = new Set(this.failedDubbingCueIds);
    if (ids.size) return this.run('preflight', (engine, signal) => this.dub(engine, signal, { retry: ids }));
  }

  private async dub(engine: Engine, signal: AbortSignal,
    { one, shorten, dialogue, retry, selected, regenerationId }: DubbingRequest = {}) {
    const { paywall, telemetry, ttsPreview } = this.adapters;
    const project = selected ? { ...this.project, ...selected } : this.project;
    const { targetLanguage } = project;
    const all = selected || regenerationId;
    const pending = one ? [one] : all ? project.cues : project.cues.filter(c => retry ? retry.has(c.id) : !this.segments.has(c.id));
    if (!pending.length) return;
    if (pending.some(c => !c.targetText.trim() && !c.sourceText.trim())) throw new Error('empty_line');
    if (!project.voiceId) {
      const models = project.voiceModel === 'grok-tts' ? ['grok-tts', 'tts-1'] as const : ['tts-1'] as const;
      for (const model of models) {
        const result = await ttsPreview.getTtsVoices('openai', model).catch(() => undefined);
        const voices = result?.voices ?? [];
        const voice = voices.find(v => v.previewLanguages?.includes(targetLanguage.replace(/^zh_.*/, 'zh'))) ?? voices.find(v => v.recommended) ?? voices[0];
        if (voice) {
          project.voiceId = voice.id;
          project.voiceModel = model;
          break;
        }
      }
      if (!project.voiceId) throw new Error('no_voice');
    }
    if (!dialogue?.wav) await this.identify(signal);
    const opts = this.options('dubbing', signal);
    const estimate = estimateSpeech(this.pricing, project.voiceModel,
      dialogue ? [...dialogue.text].length : pending.reduce((sum, c) => sum + [...(c.targetText || c.sourceText)].length, 0));
    if (!dialogue?.wav && estimate && this.credits !== undefined && this.credits < estimate) {
      await paywall.showPaywall({ ...opts, credits: this.credits, estimate });
    }
    const voice = { model: project.voiceModel, voiceId: project.voiceId, language: targetLanguage };
    this.status('dubbing', { ratio: 0, completedItems: 0, totalItems: pending.length });
    if (one) telemetry.trackEvent(this.id!, 'web_segment_redub', shorten ? 'shorten' : voice.model);
    const store = async (take: FittedDubbingSegment, initial = false) => {
      if (selected && this.pendingVoice === selected) this.activateTrack(dubbingTrack(project));
      const ids = members(take);
      const previous = this.segments.get(take.cueId);
      if (dialogue?.wav && previous?.previousCueTexts) {
        this.writeCaptions(ids, previous.previousCueTexts);
      } else if (!initial) {
        take = this.syncTake(take, dialogue?.wav ? undefined : previous);
      }
      if (one && !shorten && !dialogue && previous?.previousTake && !take.previousTake) {
        take = { ...take, previousCueTexts: previous.previousCueTexts, previousTake: previous.previousTake };
      }
      if (!initial) this.failedDubbingCueIds = this.failedDubbingCueIds.filter(id => !ids.includes(id));
      await this.publishTake(take);
    };
    const queue = new engine.DubbingQueue({
      accountId: this.owner, voice, targetLanguage, signal,
      current: all ? undefined : this.segments, regenerationId,
      tailLimit: this.duration - (project.firstAudioPtsSec ?? 0), dialogue, manual: shorten ? 'shorten' : one ? 'redub' : undefined,
      onProgress: progress => this.status('dubbing', progress),
      onPause: error => {
        const unlock = error.status === 401 ? paywall.requireLogin(this.owner, opts.flush) : paywall.showPaywall(opts);
        void unlock.then(() => queue.resume(), reason => {
          if (reason?.name !== 'AbortError') this.error = reason;
          this.controller?.abort();
        });
      },
      onInitial: take => store(take, true),
      onSegment: take => store(take)
    });
    try {
      // The planner normally speaks source text when a translation is missing.
      // A blank tail of a synced group has deliberately no words to speak.
      const captions = this.project.voiceCaptions?.[voiceKey(this.project)];
      const cues = project.cues.map(c => captions?.[c.id] === '' && !c.targetText ? { ...c, sourceText: '' } : c);
      await queue.run(cues, new Set(pending.map(c => c.id)));
    } catch (error) {
      if (!one && voiceKey(this.project) === voiceKey(project) && error instanceof Error && 'failedCues' in error && Array.isArray(error.failedCues)) {
        this.failedDubbingCueIds = [...new Set([...this.failedDubbingCueIds, ...error.failedCues])];
      }
      // Cancellation may arrive after the paid WAV was saved but before timeline fitting.
      // Keep an open session playable without another speech request. Closed drafts recover on restore.
      const byId = new Map(project.cues.map(c => [c.id, c]));
      for (const take of new Set(this.segments.values())) {
        if (this.controller?.signal !== signal) break;
        if (take.status !== 'pending_fit') continue;
        const ids = members(take);
        const cue = { ...byId.get(take.cueId)!, endSec: byId.get(ids.at(-1)!)!.endSec };
        await this.refit(take, cue, false, project, new AbortController().signal);
      }
      throw error;
    }
    this.completed = 'dubbing';
  }

  private get basename() { return this.title.replace(/\.[^.]+$/, ''); }

  subtitles(variant: Variant) {
    const text = serializeSrtVariant(projectTimeline(this.project), variant);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/x-subrip' }));
    download(url, `${this.basename}-${variant}.srt`);
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    if (this.id) this.adapters.telemetry.trackEvent(this.id, 'web_export_srt', variant);
    if (this.isSample) this.adapters.telemetry.trackSampleRun('export');
  }

  container(mode: ExportMode): Container {
    return this.engine?.chooseContainer(mode, this.media, this.caps) ?? 'wav';
  }

  exportDownload?: { url: string; name: string; format: string };

  clearExportDownload() {
    if (this.exportDownload) URL.revokeObjectURL(this.exportDownload.url);
    this.exportDownload = undefined;
  }

  downloadExport = () => {
    if (this.exportDownload) download(this.exportDownload.url, this.exportDownload.name);
  };

  export(mode: ExportMode | 'audio') {
    const { engine, source: file, media, project, id } = this;
    if ((!id && !this.isSample) || !engine || this.step) return;
    this.clearExportDownload();
    const container = mode === 'audio' || !file || !media ? 'wav' : this.container(mode);
    const name = `${this.basename}-${mode === 'burn-in-dub' ? 'subtitled' : 'dubbed'}.${container}`;
    // File System Access consumes transient activation before any awaits.
    const picker = file && container !== 'wav'
      ? engine.pickOutput(file, name)?.then(handle => ({ handle }), reason => ({ reason })) : undefined;
    return this.run('export', async (_, signal) => {
      const { trackEvent } = this.adapters.telemetry;
      try {
        const picked = await picker;
        if (picked && 'reason' in picked) throw picked.reason;
        const effectiveDurationSec = this.duration;
        const { channels, sampleRate } = await engine.mixDubbedAudioTrack({
          file: mode === 'burn-in-dub' && !this.segments.size ? file : undefined,
          effectiveDurationSec, segments: [...this.segments.values()],
          sourceAudioOffsetSec: project.firstAudioPtsSec ?? 0, signal
        });
        signal.throwIfAborted();
        let blob: Blob | undefined;
        if (mode === 'audio' || container === 'wav' || !file || !media) {
          blob = engine.encodePlanarFloat32ToWav(channels, sampleRate);
          if (id) trackEvent(id, 'web_export_mp4', 'wav_fallback');
        } else {
          blob = await engine.exportVideo({
            file, fileHandle: picked?.handle, mode, container, effectiveDurationSec, estimatedFps: media.estimatedFps,
            cues: projectTimeline(project).map(toRenderCue), style: project.style, channels, aacBitrate: this.caps.aacBitrate
          }, signal, ({ ratio }) => this.status('export', { ratio }));
          signal.throwIfAborted();
          if (id) trackEvent(id, 'web_export_mp4', mode === 'burn-in-dub' ? 'burnin_mp4' :
            container === 'mp4' ? 'copy_mp4' : 'copy_webm');
        }
        if (blob) {
          this.exportDownload = { url: URL.createObjectURL(blob), name, format: container.toUpperCase() };
          this.downloadExport();
        }
        this.completed = 'export';
        if (this.isSample) this.adapters.telemetry.trackSampleRun('export');
      } catch (error) {
        if (id && !signal.aborted && (error as Error)?.name !== 'AbortError') trackEvent(id, 'web_export_mp4', 'failed');
        throw error;
      }
    });
  }
}
