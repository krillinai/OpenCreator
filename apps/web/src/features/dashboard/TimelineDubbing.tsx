import { useEffect, useRef, useState } from 'react';
import { Check, Download, Film, Headphones, Mic2, Square, X } from 'lucide-react';
import type { CreatorDubbingSegment, CreatorDubbingSynthesis } from '@opencreator/protocol';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { CreatorWebService } from '../../services/creator-service.js';
import { subtitleSeconds, subtitleTimestamp } from './subtitle-editing.js';
import type { SubtitleCue } from './VideoTranslationResultWorkspace.js';

export type TimelineDubbingOptions = {
  service: CreatorWebService['dubbing'];
  jobId: string;
  version: number;
  subtitleId: string;
  speech: Omit<CreatorDubbingSynthesis, 'text'>;
  disabled: boolean;
  legacy: boolean;
  onRender?(): Promise<void>;
};

export function useTimelineDubbing(options: TimelineDubbingOptions | undefined) {
  const { service, jobId, version, subtitleId } = options ?? {};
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
  }, [service, jobId, version, subtitleId, reload]);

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
    cancel: () => controller.current?.abort(),
    reload: () => setReload(value => value + 1)
  };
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
  const blocked = options.disabled || loading || busy;
  const ready = segments.length > 0 && missing.length === 0 && pending.length === 0;
  const key = `${segment?.id}:${segment?.candidate?.id ?? segment?.adopted?.id ?? ''}`;
  const text = (draft?.key === key ? draft.text : undefined) ?? segment?.candidate?.text ?? segment?.adopted?.text ?? segment?.text ?? '';
  const source = segment && cues.find(cue => Math.round(subtitleSeconds(cue.start) * 1000) === segment.startMs
    && Math.round(subtitleSeconds(cue.end) * 1000) === segment.endMs)?.sourceText;
  const errorCode = (error as { code?: string } | undefined)?.code;
  const message = errorCode === 'dubbing_segment_too_long'
    ? l('这段配音超出字幕时间窗，请缩短朗读稿后重试。', 'Speech exceeds this subtitle window. Shorten the script and try again.')
    : errorCode === 'dubbing_segments_overlap'
      ? l('字幕时间窗有重叠，请先调整字幕时间。', 'Subtitle windows overlap. Adjust their timing first.')
      : errorCode === 'unsupported_capability'
        ? l('当前语音服务不支持分段配音，请切换语音服务。', 'This speech service does not support segmented dubbing. Choose another service.')
        : errorCode === 'creator_tts_config_missing'
          ? l('请先配置语音服务。', 'Configure a speech service first.')
          : l('分段配音操作未完成，请重试。', 'The segmented dubbing operation did not complete. Try again.');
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
  return <div className="subtitle-dubbing-panel">
    <div className="subtitle-dubbing-actions">
      <strong>{l('分段配音', 'Segmented dubbing')}</strong>
      <span role="status">{loading ? l('正在加载', 'Loading') : busy ? l('正在处理', 'Working') :
        l(`已采用 ${segments.length - missing.length}/${segments.length} 段`, `${segments.length - missing.length}/${segments.length} segments adopted`)}</span>
      <button type="button" disabled={blocked || !missing.some(item => !item.candidate)} onClick={() => {
        void execute(async ({ service, jobId, version, speech }, signal) => {
          for (const item of missing.filter(item => !item.candidate)) {
            signal.throwIfAborted();
            const { segment } = await service.generate(jobId, version, item.id, { ...speech, text: item.text }, signal);
            update(segment, signal);
          }
        });
      }}><Mic2 size={14} />{l('生成缺失段', 'Generate missing takes')}</button>
      <button type="button" disabled={blocked || !missing.some(item => item.candidate)} onClick={() => {
        void execute(async ({ service, jobId, version }, signal) => {
          for (const item of missing.filter(item => item.candidate)) {
            signal.throwIfAborted();
            update((await service.decide(jobId, version, item.id, item.candidate!.id, true, signal)).segment, signal);
            onTrackChanged();
          }
        });
      }}><Check size={14} />{l('采用首次生成的片段', 'Adopt first takes')}</button>
      <button type="button" disabled={blocked || !ready} onClick={() => track(false)}><Headphones size={14} />{l('随视频试听', 'Preview with video')}</button>
      <button type="button" disabled={blocked || !ready} onClick={() => track(true)}><Download size={14} />{l('下载配音', 'Download track')}</button>
      {options.onRender ? <button type="button" disabled={blocked || !ready} onClick={() => void execute(async () => options.onRender?.())}>
        <Film size={14} />{l('合成配音视频', 'Render dubbed video')}
      </button> : null}
      {busy ? <button type="button" onClick={cancel}><Square size={13} />{l('取消', 'Cancel')}</button> : null}
    </div>
    {options.legacy && missing.length === segments.length && segments.length > 0
      ? <p>{l('原整轨配音仍保留；分段配音需要重新生成。', 'The original dubbing track is retained. Generate new takes to edit individual segments.')}</p> : null}
    {pending.length > 0 ? <p>{l(`${pending.length} 段有待采用的新配音。`, `${pending.length} segments have takes awaiting adoption.`)}</p> : null}
    {error ? <p role="alert">{message} {!segments.length ? <button type="button" onClick={reload}>{l('重新加载', 'Reload')}</button> : null}</p> : null}
    {segment ? <div className="subtitle-dubbing-selected">
      <div>
        <strong>{l(`第 ${segment.cueIndex} 段`, `Segment ${segment.cueIndex}`)}</strong>
        <span dir="ltr">{subtitleTimestamp(segment.startMs / 1000)} – {subtitleTimestamp(segment.endMs / 1000)}</span>
        {source ? <p dir="auto">{l('原文', 'Original')}: {source}</p> : null}
        <p dir="auto">{l('译文', 'Translation')}: {segment.text}</p>
      </div>
      <label>{l('朗读稿', 'Spoken script')}<textarea rows={2} maxLength={5000} value={text} disabled={blocked}
        onChange={event => setDraft({ key, text: event.target.value })} /></label>
      <div className="subtitle-dubbing-actions">
        <button type="button" disabled={blocked || !text.trim()} onClick={() => void execute(async ({ service, jobId, version, speech }, signal) => {
          update((await service.generate(jobId, version, segment.id, { ...speech, text }, signal)).segment, signal);
        })}><Mic2 size={14} />{segment.adopted || segment.candidate ? l('重配本段', 'Regenerate segment') : l('生成本段', 'Generate segment')}</button>
        {segment.adopted ? <button type="button" disabled={blocked} onClick={() => audition(segment.adopted!.id)}>
          <Headphones size={14} />{l('试听已采用', 'Preview adopted take')}
        </button> : null}
        {segment.candidate ? <>
          <button type="button" disabled={blocked} onClick={() => audition(segment.candidate!.id)}><Headphones size={14} />{l('试听候选', 'Preview candidate')}</button>
          <button type="button" disabled={blocked} onClick={() => void execute(async ({ service, jobId, version }, signal) => {
            update((await service.decide(jobId, version, segment.id, segment.candidate!.id, true, signal)).segment, signal);
            if (!signal.aborted) onTrackChanged();
          })}><Check size={14} />{l('采用候选', 'Adopt candidate')}</button>
          <button type="button" disabled={blocked} onClick={() => void execute(async ({ service, jobId, version }, signal) => {
            update((await service.decide(jobId, version, segment.id, segment.candidate!.id, false, signal)).segment, signal);
          })}><X size={14} />{l('放弃候选', 'Discard candidate')}</button>
        </> : null}
      </div>
      {preview ? <audio controls autoPlay src={preview.url} aria-label={l('片段配音试听', 'Dubbing segment preview')} /> : null}
    </div> : null}
  </div>;
}
