import type { Stage } from '../adapters/web-paywall-bridge.js';
import type { ProjectState } from '../engine/types.js';
import type { DubbingProgress } from '../engine/pipeline/dubbing-queue.js';

export type WebStageKey = Stage | 'reading' | 'extract' | 'terminology' | 'finalizing' | 'export' | 'restore';
export interface WebStageProgress {
  step: WebStageKey;
  startedAtMs: number;
  sublabel?: 'decoding_audio' | 'encoding_audio' | 'encoding_wav' | 'uploading' | 'transcribing' |
    'aligning' | 'grouping' | 'translating' | DubbingProgress['sublabel'];
  round?: number;
  ratio?: number;
  chunkIndex?: number;
  chunkTotal?: number;
  completedItems?: number;
  totalItems?: number;
  estimatedSeconds?: number;
  requestStartedAtMs?: number;
  requestShare?: number;
  minimum?: number;
  autoDub?: boolean;
}

export type WorkflowStage = 'prepare' | 'extract' | 'transcribe' | 'aligning' | 'terminology' | 'grouping' |
  'translate' | 'dubbing' | 'export' | 'restore' | 'reading' | 'ready';

// Snapshot only confirmed work at resume. Replaying cached requests must not
// bring the highlight back to the beginning of the pipeline.
export function resumeStage(project: ProjectState): WorkflowStage {
  if (project.cues.length) return project.cues.some(c => c.targetText.trim()) ? 'translate' : 'terminology';
  if (!project.transcript) return project.partialAsr?.chunks.length ? 'transcribe' : 'prepare';
  const keys = Object.keys(project.chatCache ?? {});
  if (keys.some(key => key.startsWith('translate:')) || (project.subtitleProgress ?? 0) >= 65) return 'translate';
  if (keys.some(key => key.startsWith('group:') || key.startsWith('terminology:'))) return 'grouping';
  return 'aligning';
}

export interface WorkflowPlan {
  source: 'media' | 'srt' | 'standalone';
  sample?: boolean;
  paired: boolean;
  resumeAt?: WorkflowStage;
}

export function workflowStages(p: WebStageProgress, plan: WorkflowPlan) {
  const stages: WorkflowStage[] = [];
  let current: WorkflowStage;
  if (plan.source === 'standalone') {
    if (p.step === 'preflight' || p.step === 'dubbing') {
      stages.push('prepare', 'dubbing');
      current = p.step === 'preflight' ? 'prepare' : 'dubbing';
    } else {
      current = p.step === 'restore' || p.step === 'reading' ? p.step : 'export';
      stages.push(current);
    }
  } else {
    stages.push('prepare');
    if (plan.sample) stages.push('transcribe');
    else if (plan.source === 'media') stages.push('extract', 'transcribe');
    if (plan.paired) stages.push('aligning');
    if (!plan.sample) stages.push('terminology');
    if (plan.paired) stages.push('grouping');
    stages.push('translate');
    if (p.autoDub) stages.push('dubbing');
    switch (p.step) {
      case 'translate': current = p.sublabel === 'aligning' || p.sublabel === 'grouping' ? p.sublabel : 'translate'; break;
      case 'finalizing': current = p.autoDub ? 'translate' : 'ready'; break;
      case 'reading': case 'preflight': current = 'prepare'; break;
      default: current = p.step;
    }
  }
  stages.push('ready');
  const resumeAt = !plan.paired && (plan.resumeAt === 'aligning' || plan.resumeAt === 'grouping')
    ? 'terminology' : plan.resumeAt;
  const index = Math.max(0, stages.indexOf(current), resumeAt ? stages.indexOf(resumeAt) : -1);
  return { stages, index };
}

const fraction = (value = 0) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

// Time can approach a request's upper bound. Only a real result closes it.
function subtitlePercent(p: WebStageProgress, now: number) {
  const elapsed = Math.max(0, now - (p.requestStartedAtMs ?? p.startedAtMs)) / 1000;
  const wait = elapsed / (elapsed + Math.max(1, p.estimatedSeconds ?? 8));
  const ratio = fraction(p.ratio);
  switch (p.step) {
    case 'extract': return 10 * ratio;
    case 'transcribe': {
      const total = Math.max(1, p.chunkTotal ?? 1);
      const index = Math.max(0, Math.min(total - 1, (p.chunkIndex ?? 1) - 1));
      const part = p.sublabel === 'uploading' ? 0.2 * ratio :
        p.sublabel === 'transcribing' ? 0.2 + 0.72 * wait : ratio;
      return 10 + 35 * (index + part) / total;
    }
    case 'terminology': return 48 + 4 * wait;
    case 'translate': {
      if (p.sublabel === 'aligning') return 45 + 3 * ratio;
      const [start, end] = p.sublabel === 'grouping' ? [53, 65] as const :
        p.sublabel === 'translating' ? [65, 98] as const : [53, 98] as const;
      const share = Math.min(1 - ratio, fraction(p.requestShare));
      return start + (end - start) * (ratio + share * wait * 0.92);
    }
    case 'finalizing': return 98 + 2 * wait;
    default: return 0;
  }
}

export function progressPercent(p: WebStageProgress | 'complete', now: number) {
  if (p === 'complete') return 100;
  const ratio = fraction(p.ratio);
  const value = p.step === 'export' ? 100 * ratio :
    p.step === 'dubbing' ? (p.autoDub ? 72 + 28 * ratio : 100 * ratio) :
    subtitlePercent(p, now) * (p.autoDub ? 0.72 : 1);
  return Math.min(99, Math.max(p.minimum ?? 0, value));
}

// Persist only confirmed work in subtitle units, independent of the dubbing choice.
export function checkpointPercent(p: WebStageProgress) {
  return subtitlePercent(p, p.requestStartedAtMs ?? p.startedAtMs);
}

export function resumePercent(project: ProjectState) {
  const { cues, transcript, chatCache, partialAsr, subtitleProgress } = project;
  if (cues.length) {
    const done = cues.filter(cue => cue.targetText.trim()).length;
    return done ? 53 + 45 * done / cues.length : 48;
  }
  if (!transcript) return partialAsr ? subtitleProgress ?? 10 : 0;
  const keys = Object.keys(chatCache ?? {});
  const base = keys.some(key => key.startsWith('translate:')) ? 65 :
    keys.some(key => key.startsWith('group:')) ? 53 : keys.length ? 48 : 45;
  return Math.max(base, subtitleProgress ?? 0);
}
