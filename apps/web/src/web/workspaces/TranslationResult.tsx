import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, Mic2, Play, ReplaceAll, Search, Wand2 } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { LiveAudioPlayer } from '../engine/media/live-audio-player.js';
import { CanvasSubtitleOverlay } from '../engine/subtitle/CanvasSubtitleOverlay.js';
import { formatCompactTime, projectTimeline } from '../engine/subtitle/srt.js';
import { findSubtitleMatches, replaceSubtitleMatches } from '../engine/subtitle/subtitle-search.js';
import type { CueItem } from '../engine/types.js';
import type { TranslationSession } from './translation-session.js';

function Exports({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const { media, step, project } = session;
  const [variant, setVariant] = useState<'bilingual' | 'target' | 'source'>('bilingual');
  const copy = session.container('stream-copy-dub');
  const burn = session.container('burn-in-dub');
  const partial = session.segments.size > 0 && session.segments.size < project.cues.length;
  return <div className="wt-stack wt-exports">
    <div className="wt-row">
      <select aria-label={l('字幕格式', 'Subtitle format')} value={variant}
        onChange={event => setVariant(event.target.value as typeof variant)}>
        <option value="bilingual">{l('双语', 'Bilingual')}</option>
        <option value="target">{l('仅译文', 'Translation only')}</option>
        <option value="source">{l('仅原文', 'Source only')}</option>
      </select>
      <button className="wt-button" onClick={() => session.subtitles(variant)}><Download size={15} />{l('导出 SRT', 'Export SRT')}</button>
    </div>
    {media?.hasVideo && <div className="wt-row">
      <button className="wt-button" disabled={!!step || copy === 'wav' || !session.segments.size || partial || project.originalVolume === 1}
        onClick={() => void session.export('stream-copy-dub')}><Download size={15} />
        {l('模式 A · 快速换轨', 'Mode A · Replace audio')} {copy !== 'wav' && copy.toUpperCase()}</button>
      <button className="wt-button primary" disabled={!!step || burn !== 'mp4' || partial}
        onClick={() => void session.export('burn-in-dub')}><Download size={15} />{l('模式 B · 烧录字幕 MP4', 'Mode B · Burn subtitles MP4')}</button>
    </div>}
    {(media || session.isSrt) && burn === 'wav' && <button className="wt-button" disabled={!!step || !session.segments.size || partial || project.originalVolume === 1}
      onClick={() => void session.export('burn-in-dub')}><Download size={15} />{l('导出配音 WAV', 'Export dubbed WAV')}</button>}
    {media?.hasVideo && (copy === 'wav' || burn === 'wav') &&
      <small>{l('素材编码或浏览器 WebCodecs 支持有限，部分视频导出模式不可用。', 'Source codec or WebCodecs support limits video export options.')}</small>}
    {(session.source?.size ?? 0) > 300 * 1024 * 1024 && <small>{l('大文件优先直接写入磁盘。不支持时需保留足够内存。',
      'Large files stream to disk when supported. Otherwise allow extra memory.')}</small>}
    {partial && <small>{l('请补齐未生成的配音后导出视频。', 'Finish missing lines before exporting video.')}</small>}
  </div>;
}

function CueEditor({ session, activeId, seek }: {
  session: TranslationSession; activeId?: string; seek(cue: CueItem): void;
}) {
  const l = useLocalizedCopy();
  const { project, step } = session;
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const matches = useMemo(() => findSubtitleMatches(project.cues, query, 'all', false), [project.cues, query]);
  const ids = new Set(matches.map(match => match.cueId));
  const edit = (cue: CueItem, patch: Partial<CueItem>) =>
    session.change({ cues: project.cues.map(c => c === cue ? { ...cue, ...patch } : c) });
  return <div className="wt-editor">
    <div className="wt-row wt-search">
      <Search size={16} />
      <input type="search" aria-label={l('搜索字幕', 'Search subtitles')} placeholder={l('搜索字幕', 'Search subtitles')}
        value={query} onChange={event => setQuery(event.target.value)} />
      <input type="text" aria-label={l('替换为', 'Replace with')} placeholder={l('替换为', 'Replace with')}
        value={replacement} onChange={event => setReplacement(event.target.value)} />
      <button className="wt-button" disabled={!!step || !matches.length} onClick={() => {
        session.change({ cues: replaceSubtitleMatches(project.cues, matches, replacement) });
        setQuery('');
      }}><ReplaceAll size={15} />{l('全部替换', 'Replace all')}</button>
    </div>
    <div className="wt-lines">
      {query && !matches.length && <p>{l('未找到匹配字幕', 'No matching subtitles')}</p>}
      {project.cues.map((cue, index) => {
        if (query && !ids.has(cue.id)) return null;
        const segment = session.segments.get(cue.id);
        const offset = project.firstAudioPtsSec ?? 0;
        return <article key={cue.id} data-active={activeId === cue.id}>
          <div className="wt-row wt-between">
            <button className="wt-button wt-time" disabled={!session.url} onClick={() => seek(cue)}>
              <Play size={12} />{formatCompactTime(cue.startSec + offset)} – {formatCompactTime(cue.endSec + offset)}
            </button>
            {segment && <small>{l('语速', 'Speed')} {segment.speedFactor.toFixed(2)}×
              {segment.status === 'needs_shorten' && l(' · 建议缩字', ' · Shorten this line')}</small>}
          </div>
          <textarea rows={2} aria-label={l(`原文 ${index + 1}`, `Source ${index + 1}`)} value={cue.sourceText}
            disabled={!!step} onChange={event => edit(cue, { sourceText: event.target.value })} />
          <textarea rows={2} aria-label={l(`译文 ${index + 1}`, `Translation ${index + 1}`)} value={cue.targetText}
            disabled={!!step} onChange={event => edit(cue, { targetText: event.target.value })} />
          <div className="wt-row">
            <button className="wt-button" disabled={!!step || !cue.targetText.trim()}
              onClick={() => { session.change({ dubbing: true }); void session.generate(cue, true); }}>
              <Wand2 size={14} />{l('保义缩字并重配', 'Shorten and redub')}</button>
            <button className="wt-button" disabled={!!step || !cue.targetText.trim()}
              onClick={() => { session.change({ dubbing: true }); void session.generate(cue); }}>
              <Mic2 size={14} />{l('重新配音', 'Redub')}</button>
          </div>
        </article>;
      })}
    </div>
  </div>;
}

export function TranslationResult({ session, recovery, voice }: {
  session: TranslationSession; recovery?: ReactNode; voice?: ReactNode;
}) {
  const l = useLocalizedCopy();
  const { engine, media, url, project, segments, step } = session;
  const { style, originalVolume, firstAudioPtsSec } = project;
  const video = useRef<HTMLVideoElement>(null);
  const player = useRef<LiveAudioPlayer>();
  const [activeId, setActiveId] = useState<string>();
  const [playbackError, setPlaybackError] = useState(false);
  const timeline = useMemo(() => projectTimeline(project), [project.cues, project.durationSec, firstAudioPtsSec, project.clipLimitSec]);
  const current = useRef(timeline);
  current.current = timeline;
  useEffect(() => {
    const node = video.current;
    if (!node || !engine) return;
    const audio = player.current = new engine.LiveAudioPlayer(node, time => {
      setActiveId(current.current.find(c => c.startSec <= time && time < c.endSec)?.id);
    }, () => setActiveId(undefined));
    const pauseOnPreview = (event: Event) => {
      if (event.target instanceof HTMLAudioElement) node.pause();
    };
    document.addEventListener('play', pauseOnPreview, true);
    return () => {
      document.removeEventListener('play', pauseOnPreview, true);
      audio.dispose();
      player.current = undefined;
    };
  }, [engine, url]);
  useEffect(() => {
    player.current?.update([...segments.values()], firstAudioPtsSec ?? 0, session.duration);
    player.current?.setVolume(originalVolume);
  }, [session, timeline, segments, segments.size, originalVolume, firstAudioPtsSec, url]);
  useEffect(() => {
    if (step && video.current && !video.current.paused) video.current.pause();
  }, [step]);
  function seek(cue: CueItem) {
    const node = video.current;
    if (!node) return;
    player.current?.unlock();
    node.currentTime = Math.max(0, cue.startSec + (firstAudioPtsSec ?? 0));
    void node.play().catch(() => setPlaybackError(true));
  }
  return <div className="wt-grid">
    <div className="wt-stack wt-preview">
      {recovery}
      {url && media && <div className="wt-video" data-audio={!media.hasVideo}>
        <video controls playsInline ref={video} src={url} onPlay={() => player.current?.unlock()}
          onPointerDown={() => player.current?.unlock()} onError={() => setPlaybackError(true)} />
        {media.hasVideo && <CanvasSubtitleOverlay videoRef={video} cues={timeline}
          width={media.target.width} height={media.target.height} style={style} />}
      </div>}
      {playbackError && <p role="alert">{l('当前浏览器无法播放此素材。', 'This browser cannot play the media.')}</p>}
      {!!project.cues.length && <>
        {media?.hasVideo && <div className="wt-row">
          <select disabled={!!step} aria-label={l('字幕显示', 'Subtitle display')} value={session.captionDisplay}
            onChange={event => { session.captionDisplay = event.target.value as typeof session.captionDisplay; }}>
            <option value="bilingual">{l('双语字幕', 'Bilingual subtitles')}</option>
            <option value="target">{l('仅译文', 'Translation only')}</option>
            <option value="source">{l('仅原文', 'Original only')}</option>
            <option value="off">{l('关闭字幕', 'Subtitles off')}</option>
          </select>
          <label>{l('字号', 'Size')}<input type="range" disabled={!!step} min="0.6" max="1.6" step="0.05" value={style.fontScale}
            onChange={event => session.change({ style: { ...style, fontScale: Number(event.target.value) } })} /></label>
          <select disabled={!!step} aria-label={l('字幕样式', 'Subtitle style')} value={style.backdropMode}
            onChange={event => session.change({ style: { ...style, backdropMode: event.target.value === 'pill' ? 'pill' : 'stroke' } })}>
            <option value="pill">{l('底色', 'Backdrop')}</option><option value="stroke">{l('描边', 'Outline')}</option>
          </select>
        </div>}
        {voice}
        <div className="wt-row">
          {!!segments.size && !session.isSrt && <select aria-label={l('混音比例', 'Audio mix')} disabled={!!step} value={originalVolume}
            onChange={event => session.change({ originalVolume: Number(event.target.value) as typeof originalVolume })}>
            <option value="0">{l('仅配音', 'Dubbing only')}</option>
            <option value="0.15">{l('配音 + 15% 原声', 'Dub + 15% original')}</option>
            <option value="1">{l('仅原声', 'Original only')}</option>
          </select>}
          {voice ? <>
            <button className="wt-button" disabled={!!step || !!session.pending.length || segments.size === project.cues.length}
              onClick={() => void session.generate()}><Mic2 size={15} />{l('生成配音', 'Generate dubbing')} {segments.size}/{project.cues.length}</button>
            {!!session.estimate && <small>{l(`预计 ${Math.ceil(session.estimate)} 积分`, `About ${Math.ceil(session.estimate)} credits`)}</small>}
          </> : <button className="wt-button" disabled={!!step} onClick={() => session.change({ dubbing: true })}>
            <Mic2 size={15} />{l('添加 AI 配音', 'Add AI dubbing')}</button>}
        </div>
        <Exports session={session} />
      </>}
    </div>
    {!!project.cues.length && <CueEditor session={session} activeId={activeId} seek={seek} />}
  </div>;
}
