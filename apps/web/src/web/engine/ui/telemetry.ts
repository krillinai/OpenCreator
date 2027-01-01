import type { VoiceModel } from '../types.js';

export type WorkspaceTarget = 'translation' | 'image' | 'video';
type Targets = {
  web_workspace_open: WorkspaceTarget;
  web_image_gen_start: '';
  web_image_gen_done: '';
  web_image_gen_failed: '';
  web_video_gen_start: '';
  web_video_gen_done: '';
  web_video_gen_failed: '';
  web_file_selected: 'video' | 'audio' | 'srt';
  web_audio_extracted: 'aac' | 'wav' | 'budget_3min';
  web_transcribe_start: '' | 'whisper-1' | 'budget_3min';
  web_transcribe_done: '' | 'whisper-1' | 'budget_3min';
  web_translate_done: '' | 'deepseek-v4_1-flash' | 'srt';
  web_subtitle_edited: '' | 'text' | 'time';
  web_segment_redub: VoiceModel | 'shorten';
  web_export_srt: 'bilingual' | 'target' | 'source';
  web_export_mp4: 'copy_mp4' | 'copy_webm' | 'burnin_mp4' | 'wav_fallback' | 'failed';
  web_paywall_402_open: 'stage:preflight' | 'stage:transcribe' | 'stage:translate' | 'stage:dubbing';
  web_paywall_resume_ok: 'starter' | 'creator' | 'studio';
};

function send(event: keyof Targets | 'page_view' | 'web_sample_run' | 'cta_click', target: string) {
  void fetch('/api/v1/site-events', {
    method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store', keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, page: '/app', target })
  }).catch(() => undefined);
}

const sampleSteps = new Set<string>();
export function trackSampleRun(target: 'start' | 'dub_complete' | 'export' | 'convert_real') {
  if (sampleSteps.has(target)) return;
  sampleSteps.add(target);
  send('web_sample_run', target);
}

export function trackDesktopDownload() {
  send('cta_click', 'download');
}

let viewed = false;
export function trackPageView() {
  if (viewed || new URLSearchParams(location.search).get('auth_popup') === '1') return;
  viewed = true;
  send('page_view', '');
}

const sent = new Map<string, Set<string>>();
export function trackEvent<E extends keyof Targets>(taskId: string, event: E, target: Targets[E]) {
  if (event === 'web_workspace_open') return send(event, target);
  const seen = sent.get(taskId) ?? new Set<string>();
  const key = event === 'web_export_mp4' && target === 'failed' ? 'export_failed' : event;
  if (seen.has(key) || seen.size >= 11) return;
  seen.add(key);
  sent.set(taskId, seen);
  if (sent.size > 100) {
    const oldest = sent.keys().next().value;
    if (oldest !== undefined) sent.delete(oldest);
  }
  send(event, target);
}
