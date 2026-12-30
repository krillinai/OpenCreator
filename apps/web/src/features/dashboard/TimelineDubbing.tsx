import { useEffect, useRef, useState } from 'react';
import { Check, Download, Film, Headphones, Mic2, Square, X } from 'lucide-react';
import { isPublicErrorFacts, type CreatorDubbingSegment, type CreatorDubbingSynthesis, type CreatorDubbingTake } from '@opencreator/protocol';
import { useLocalizedCopy, type LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import type { CreatorWebService } from '../../services/creator-service.js';
import { officialGatewayWorkspaceError, publicErrorReason } from '../issues/issue-catalog.js';
import { subtitleSeconds, subtitleTimestamp } from './subtitle-editing.js';
import type { SubtitleCue } from './VideoTranslationResultWorkspace.js';

export type TimelineDubbingOptions = {
  service: Pick<CreatorWebService['dubbing'], 'list' | 'generate' | 'decide' | 'open'> &
    Partial<Pick<CreatorWebService['dubbing'], 'rewrite' | 'undoRewrite'>>;
  jobId: string;
  version: number;
  subtitleId: string;
  reviewed?: boolean;
  trackId?: string;
  speech: Omit<CreatorDubbingSynthesis, 'text'>;
  disabled: boolean;
  legacy: boolean;
  onRender?(takeIds?: string[]): Promise<void>;
};

export function useTimelineDubbing(options: TimelineDubbingOptions | undefined) {
  const { service, jobId, version, subtitleId, trackId } = options ?? {};
  const [segments, setSegments] = useState<CreatorDubbingSegment[]>([]);
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);
  const controller = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!service || !jobId || !version) return;
    const load = new AbortController();
    setSegments([]);
    setError(undefined);
    setLoading(true);
    void service.list(jobId, version, load.signal).then(({ segments }) => {
      if (!load.signal.aborted) setSegments(segments);
    }).catch(error => {
      if (!load.signal.aborted) setError(error);
    }).finally(() => { if (!load.signal.aborted) setLoading(false); });
    return () => { load.abort(); controller.current?.abort(); };
  }, [service, jobId, version, subtitleId, trackId, reload]);

  async function execute(work: (context: TimelineDubbingOptions, signal: AbortSignal) => Promise<void>) {
    if (!options || options.disabled || controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setError(undefined);
    setBusy(true);
    try { await work(options, request.signal); }
    catch (error) { if (!request.signal.aborted) setError(error); }
    finally {
      if (controller.current === request) {
        controller.current = undefined;
        setBusy(false);
        if (request.signal.aborted) setReload(value => value + 1);
      }
    }
  }
  function update(segment: CreatorDubbingSegment, signal: AbortSignal) {
    if (!signal.aborted) setSegments(previous => previous.map(item => item.id === segment.id ? segment : item));
  }
  return {
    segments, loading, busy, error, execute, update,
    clearError: () => setError(undefined),
    cancel: () => controller.current?.abort(),
    reload: () => setReload(value => value + 1)
  };
}

export function matchesDubbingWindow(cue: SubtitleCue, segment: Pick<CreatorDubbingSegment, 'cueIndexes' | 'startMs' | 'endMs'>): boolean {
  return segment.cueIndexes?.includes(cue.id) ?? (Math.round(subtitleSeconds(cue.start) * 1000) === segment.startMs
    && Math.round(subtitleSeconds(cue.end) * 1000) === segment.endMs);
}

export function TimelineDubbingPanel({ options, controller, segment, cues, onPreviewTrack, onTrackChanged, onAudition }: {
  options: TimelineDubbingOptions;
  controller: ReturnType<typeof useTimelineDubbing>;
  segment?: CreatorDubbingSegment;
  cues: SubtitleCue[];
  onPreviewTrack(url: string): void;
  onTrackChanged(): void;
  onAudition(): void;
}) {
  const l = useLocalizedCopy();
  const [draft, setDraft] = useState<{ key: string; text: string }>();
  const [preview, setPreview] = useState<{ take: string; url: string }>();
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => { setPreview(undefined); }, [segment?.id, segment?.candidate?.id, segment?.adopted?.id]);
  const { segments, execute, update, loading, busy, error, cancel, reload } = controller;
  const missing = segments.filter(item => !item.adopted);
  const pending = segments.filter(item => item.candidate && item.adopted);
  const blockedOverrun = segments.filter(item =>
    item.adopted?.issueState === 'needs_action_overrun'
    || (dubbingTakeRatio(item, item.adopted) ?? 1) > 1.105
  );
  const blocked = options.disabled || loading || busy;
  const ready = segments.length > 0 && missing.length === 0 && pending.length === 0 && blockedOverrun.length === 0;
  const playable = segments.length > 0 && missing.length === 0 && blockedOverrun.length === 0 && (options.reviewed || ready);
  const key = `${segment?.id}:${segment?.candidate?.id ?? segment?.adopted?.id ?? ''}`;
  const text = (draft?.key === key ? draft.text : undefined) ?? segment?.candidate?.text ?? segment?.adopted?.text ?? segment?.text ?? '';
  const segmentCues = segment?.cueIndexes
    ? segment.cueIndexes.flatMap(id => cues.find(cue => cue.id === id) ?? [])
    : segment ? cues.filter(cue => matchesDubbingWindow(cue, segment)) : [];
  const source = segmentCues.map(cue => cue.sourceText).filter(Boolean).join(' ');
  const translation = segmentCues.length ? segmentCues.map(cue => cue.text).join(' ') : segment?.text;
  const translationDuration = translation === segment?.text ? segment?.translationDurationMs : undefined;
  const errorCode = (error as { code?: string } | undefined)?.code;
  const message = dubbingErrorMessage(error, l);
  function audition(take: string) {
    onAudition();
    void execute(async ({ service, jobId, version }, signal) => {
      const blob = await (await service.open(jobId, version, take, signal)).blob();
      if (!signal.aborted) setPreview({ take, url: URL.createObjectURL(blob) });
    });
  }
  function track(download: boolean) {
    void execute(async ({ service, jobId, version }, signal) => {
      const blob = await (await service.open(jobId, version, undefined, signal)).blob();
      if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      if (!download) { setPreview(undefined); onPreviewTrack(url); return; }
      const link = document.createElement('a');
      link.href = url;
      link.download = 'OpenCreator-dubbing.wav';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  const trackActions = <div className="subtitle-dubbing-actions subtitle-dubbing-track-actions">
      <strong>{l('分段配音', 'Segmented dubbing')}</strong>
      <span role="status">{loading ? l('正在加载', 'Loading') : busy ? l('正在处理', 'Working') :
        l(`已采用 ${segments.length - missing.length}/${segments.length} 段`, `${segments.length - missing.length}/${segments.length} segments adopted`)}</span>
      {!options.reviewed || missing.some(item => !item.candidate) ? <button type="button" disabled={blocked || !missing.some(item => !item.candidate)} onClick={() => {
        void execute(async ({ service, jobId, version, speech }, signal) => {
          for (const item of missing.filter(item => !item.candidate)) {
            signal.throwIfAborted();
            const { segment } = await service.generate(jobId, version, item.id, { ...speech, text: item.text }, signal);
            update(segment, signal);
          }
        });
      }}><Mic2 size={14} />{l('生成缺失段', 'Generate missing takes')}</button> : null}
      {!options.reviewed || missing.some(item => item.candidate) ? <button type="button" disabled={blocked || !missing.some(item => item.candidate)} onClick={() => {
        void execute(async ({ service, jobId, version }, signal) => {
          for (const item of missing.filter(item => item.candidate)) {
            signal.throwIfAborted();
            update((await service.decide(jobId, version, item.id, item.candidate!.id, true, signal)).segment, signal);
            onTrackChanged();
          }
        });
      }}><Check size={14} />{l('采用首次生成的片段', 'Adopt first takes')}</button> : null}
      {!options.reviewed ? <button type="button" disabled={blocked || !playable} onClick={() => track(false)}><Headphones size={14} />{l('随视频试听', 'Preview with video')}</button> : null}
      <button type="button" disabled={blocked || !playable} onClick={() => track(true)}><Download size={14} />
        {l('下载配音', 'Download track')}
      </button>
      {options.onRender && !options.reviewed ? <button type="button" disabled={blocked || !ready} onClick={() => void execute(async () => options.onRender?.(segments.map(item => item.adopted!.id)))}>
        <Film size={14} />{l('合成配音视频', 'Render dubbed video')}
      </button> : null}
      {busy ? <button type="button" onClick={cancel}><Square size={13} />{l('取消', 'Cancel')}</button> : null}
    </div>;
  const notices = <>
    {options.legacy && missing.length === segments.length && segments.length > 0
      ? <p>{l('原整轨配音仍保留；分段配音需要重新生成。', 'The original dubbing track is retained. Generate new takes to edit individual segments.')}</p> : null}
    {pending.length > 0 ? <p>{l(`${pending.length} 段有待采用的新配音。`, `${pending.length} segments have takes awaiting adoption.`)}</p> : null}
    {blockedOverrun.length > 0 ? <p role="alert">{l(
      `${blockedOverrun.length} 段配音超出 1.10x 倍速上限，请缩短台词后重试。`,
      `${blockedOverrun.length} segments exceed the 1.10x speed limit. Shorten the dialogue before exporting.`,
      `${blockedOverrun.length} klipp överskrider maxgränsen på 1,10x. Förkorta repliken före export.`
    )}</p> : null}
  </>;
  const errorNotice = error ? <p role="alert">{message} {!segments.length || errorCode === 'dubbing_take_changed'
      ? <button type="button" onClick={reload}>{l('重新加载', 'Reload')}</button> : null}</p> : null;
  const startGeneration = () => {
    if (!segment || !text.trim()) return;
    void execute(async ({ service, jobId, version, speech }, signal) => {
      update((await service.generate(jobId, version, segment.id, { ...speech, text }, signal)).segment, signal);
    });
  };
  const translationRatio = <DubbingRatio ratio={!segment || translationDuration === undefined
    ? undefined : translationDuration / (segment.endMs - segment.startMs)} estimated={segment?.translationDurationEstimated} />;
  const draftTake = segment?.candidate ?? segment?.adopted;
  const spokenRatio = <DubbingRatio ratio={segment && draftTake?.text === text
    ? dubbingTakeRatio(segment, draftTake) : undefined} />;
  const scriptLabel = l('朗读稿', 'Spoken script', 'Talmanus');
  const script = <textarea aria-label={scriptLabel} rows={2} dir="auto" maxLength={5000} value={text} disabled={blocked}
    onChange={event => setDraft({ key, text: event.target.value })} />;
  const timeRange = segment ? `${subtitleTimestamp(segment.startMs / 1000)} \u2013 ${subtitleTimestamp(segment.endMs / 1000)}` : '';
  const candidateActions = segment?.candidate ? <>
    <button type="button" disabled={blocked} onClick={() => audition(segment.candidate!.id)}>
      <Headphones size={14} />{l('试听候选', 'Preview candidate', 'Lyssna på kandidat')}
    </button>
    <button type="button" disabled={blocked} onClick={() => void execute(async ({ service, jobId, version }, signal) => {
      update((await service.decide(jobId, version, segment.id, segment.candidate!.id, true, signal)).segment, signal);
      if (!signal.aborted) onTrackChanged();
    })}><Check size={14} />{l('采用候选', 'Adopt candidate', 'Använd kandidat')}</button>
    <button type="button" disabled={blocked} onClick={() => void execute(async ({ service, jobId, version }, signal) => {
      update((await service.decide(jobId, version, segment.id, segment.candidate!.id, false, signal)).segment, signal);
    })}><X size={14} />{l('放弃候选', 'Discard candidate', 'Förkasta kandidat')}</button>
  </> : null;
  const audio = preview && (preview.take === segment?.adopted?.id || preview.take === segment?.candidate?.id)
    ? <audio controls autoPlay src={preview.url} aria-label={l('片段配音试听', 'Dubbing segment preview')} /> : null;
  return <div className="subtitle-dubbing-panel">
    {trackActions}{notices}{errorNotice}
    {segment ? <div className="subtitle-dubbing-selected">
      <div>
        <strong>{l(`第 ${segment.cueIndex} 段`, `Segment ${segment.cueIndex}`)}</strong>
        <span dir="ltr">{timeRange}</span>
        {source ? <p dir="auto">{l('原文', 'Original')}: {source} <DubbingRatio ratio={1} /></p> : null}
        <p dir="auto">{l('译文', 'Translation')}: {translation} {translationRatio}</p>
      </div>
      <label><span>{scriptLabel}{' '}{spokenRatio}</span>{script}</label>
      <div className="subtitle-dubbing-actions">
        <button type="button" disabled={blocked || !text.trim()} onClick={startGeneration}><Mic2 size={14} />{segment.adopted || segment.candidate ? l('重配本段', 'Regenerate segment') : l('生成本段', 'Generate segment')}</button>
        {segment.adopted ? <button type="button" disabled={blocked} onClick={() => audition(segment.adopted!.id)}>
          <Headphones size={14} />{l('试听已采用', 'Preview adopted take')}
        </button> : null}
        {candidateActions}
      </div>
      {audio}
    </div> : null}
  </div>;
}

export function dubbingErrorMessage(error: unknown, l: LocalizeCopy) {
  const candidate = error as {
    code?: unknown;
    publicFacts?: unknown;
    details?: Record<string, unknown>;
    issue?: { publicFacts?: unknown };
  };
  const code = typeof candidate?.code === 'string' ? candidate.code : undefined;
  const facts = candidate?.issue?.publicFacts ?? candidate?.publicFacts ?? candidate?.details?.publicFacts;
  if ((code === 'creator_tts_runtime_unavailable' || code === 'creator_tts_upstream_error') && isPublicErrorFacts(facts)) {
    return officialGatewayWorkspaceError(facts, l) ?? publicErrorReason(facts, l);
  }
  switch (code) {
    case 'creator_llm_config_missing': return l('请先配置文本模型。', 'Configure a text model first.', 'Konfigurera en textmodell först.');
    case 'dubbing_rewrite_unchanged': return l('AI 没有给出不同的台词，已保留当前配音。', 'AI returned the same dialogue. The current dubbing was kept.', 'AI gav samma replik. Den aktuella dubbningen behölls.');
    case 'dubbing_rewrite_failed': return l('AI 没能改写台词，已保留当前配音。', 'AI could not rewrite the dialogue. The current dubbing was kept.', 'AI kunde inte skriva om repliken. Den aktuella dubbningen behölls.');
    case 'dubbing_segment_too_long': return l('这段配音超出时间窗，请缩短台词。', 'Speech exceeds this window. Shorten the dialogue.', 'Talet ryms inte i klippet. Förkorta repliken.');
    case 'dubbing_take_changed': return l('配音片段已更新，请重新加载。', 'The dubbing takes changed. Reload the segments.', 'Dubbningsklippen har ändrats. Läs in dem igen.');
    case 'dubbing_segments_overlap': return l('字幕时间窗有重叠，请先调整字幕时序。', 'Subtitle windows overlap. Adjust subtitle timing first.', 'Undertexttiderna överlappar. Justera tiderna först.');
    case 'unsupported_capability': return l('当前语音服务不支持分段配音。', 'This speech service does not support segment dubbing.', 'Taltjänsten stöder inte dubbning per klipp.');
    case 'creator_tts_config_missing': return l('请先配置语音服务。', 'Configure a speech service first.', 'Konfigurera en taltjänst först.');
    case 'creator_tts_runtime_unavailable': return l('语音服务运行环境不可用，请检查服务状态后重试。', 'The speech service runtime is unavailable. Check its status and try again.');
    case 'creator_tts_upstream_error': return l('语音服务请求失败，请检查服务配置和网络后重试。', 'The speech service request failed. Check the service configuration and network, then retry.');
    default: return l('分段配音操作未完成，请重试。', 'The segment dubbing operation did not complete. Try again.', 'Dubbningen kunde inte slutföras. Försök igen.');
  }
}

export function DubbingRatio({ ratio, estimated }: { ratio?: number; estimated?: boolean }) {
  const l = useLocalizedCopy();
  if (ratio === undefined || !Number.isFinite(ratio)) return <span className="subtitle-dubbing-ratio"
    title={l('尚无朗读倍率', 'Unavailable', 'Talhastighet saknas')}>{'\u2014'}</span>;
  return <span className="subtitle-dubbing-ratio" data-tone={dubbingRatioTone(ratio)}
    title={estimated ? l('估算朗读倍率', 'Estimated speech ratio', 'Uppskattad talhastighet')
      : l('实测朗读倍率', 'Measured speech ratio', 'Uppmätt talhastighet')}>
    {estimated ? '\u2248' : ''}{formatDubbingRatio(ratio)}
  </span>;
}

export function dubbingTakeRatio(segment: CreatorDubbingSegment, take: CreatorDubbingTake | undefined) {
  const actualWindowMs = take?.actualStartMs !== undefined && take?.actualEndMs !== undefined && take.actualEndMs > take.actualStartMs
    ? take.actualEndMs - take.actualStartMs
    : undefined;
  const windowMs = actualWindowMs ?? (segment.endMs - segment.startMs);
  if (take?.issueState === 'needs_action_overrun') {
    const naturalMs = take.naturalDurationMs;
    return naturalMs !== undefined && Number.isFinite(naturalMs) && naturalMs > 0 && windowMs > 0
      ? naturalMs / windowMs : undefined;
  }
  if (actualWindowMs !== undefined && take?.speedFactor !== undefined && Number.isFinite(take.speedFactor) && take.speedFactor > 0) {
    return take.speedFactor;
  }
  const origWindowMs = segment.endMs - segment.startMs;
  const naturalMs = take?.naturalDurationMs;
  return naturalMs !== undefined && Number.isFinite(naturalMs) && naturalMs > 0 && origWindowMs > 0
    ? naturalMs / origWindowMs : undefined;
}

export function dubbingRatioTone(ratio: number) {
  if (ratio >= 0.90 && ratio <= 1.05) return 'normal';
  if (ratio >= 0.90 && ratio <= 1.105) return 'warning';
  if (ratio < 0.90) return 'warning';
  return 'danger';
}

export function formatDubbingRatio(ratio: number) {
  return `${ratio.toFixed(2).replace(/(\.\d)0$/, '$1')}x`;
}
