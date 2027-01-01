import { useEffect, useState } from 'react';
import { AudioLines, Captions, CheckCircle2, CircleAlert, Download, Film, Wand2 } from 'lucide-react';
import type { CueItem } from '../engine/types.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { WorkbenchDialog } from './AuthPaywallModals.js';
import { translationError } from './translation-errors.js';
import type { TranslationSession } from './translation-session.js';

export function WebExportDialog({ session, close, review }: { session: TranslationSession; close(): void; review(cue: CueItem): void }) {
  const l = useLocalizedCopy();
  const { project, segments, media, stageProgress } = session;
  const [started, setStarted] = useState(false);
  const busy = stageProgress?.step === 'export';
  const finished = started && session.completed === 'export';
  const format = finished && session.exportDownload?.format;
  useEffect(() => () => session.clearExportDownload(), [session]);
  const missing = !segments.size ? l('需先生成 AI 配音', 'Generate AI dubbing first')
    : [...segments.values()].some(t => t.status === 'pending_fit') ? l('配音尚未对齐，请重新打开草稿', 'Reopen the draft to finish aligning audio')
    : segments.size !== project.cues.length ? l('请先补齐所有配音', 'Finish dubbing all lines first') : undefined;
  const video = !media?.hasVideo ? l('请先加载原视频', 'Attach the original video first') : undefined;
  const unsupported = l('素材编码或浏览器 WebCodecs 不支持此格式', 'Source codec or browser WebCodecs support limits this format');
  const copyContainer = session.container('stream-copy-dub');
  const copyFormat = copyContainer === 'webm' ? 'WebM' : 'MP4';
  const choices = [
    {
      mode: 'burn-in-dub', icon: Captions, label: l('带字幕成片（MP4）', 'Subtitled video (MP4)'),
      note: segments.size ? l('推荐 · 预览字幕和纯配音音轨', 'Recommended · Preview subtitles and dubbed audio only')
        : l('推荐 · 预览字幕和原声', 'Recommended · Preview subtitles and original audio'),
      reason: video ?? (session.container('burn-in-dub') !== 'mp4' ? unsupported
        : session.captionDisplay === 'off' ? l('请先在预览中打开字幕', 'Turn on subtitles in the preview first')
        : segments.size ? missing : undefined)
    },
    {
      mode: 'stream-copy-dub', icon: Film, label: l(`纯配音无字幕视频（${copyFormat}）`, `Dubbed video without subtitles (${copyFormat})`),
      note: l('快速封装，保留原始画质，仅使用配音轨', 'Fast export with original picture quality and dubbed audio only'),
      reason: missing ?? video ?? (!['mp4', 'webm'].includes(copyContainer) ? unsupported : undefined)
    },
    {
      mode: 'audio', icon: AudioLines, label: l('仅导出配音音频（WAV）', 'Dubbed audio only (WAV)'),
      note: l('单独保存配音轨，不含原声', 'Save the voice track without original audio'), reason: missing
    }
  ] as const;
  const [selected, setSelected] = useState(() => choices.find(option => !option.reason)?.mode);
  const choice = choices.find(option => option.mode === selected);
  const overruns = session.overruns;
  const warn = !busy && !finished && !!choice && !choice.reason && overruns.length > 0;
  const ratio = stageProgress?.ratio ?? 0;
  const remaining = ratio > 0 && stageProgress ? Math.ceil((Date.now() - stageProgress.startedAtMs) / 1000 * (1 - ratio) / ratio) : 0;
  const cancel = busy ? session.cancel : close;
  return <WorkbenchDialog title={busy ? l('正在导出', 'Exporting') : finished ? l('导出完成', 'Export complete')
    : l('导出视频', 'Export video')} close={cancel}>
    {busy ? <div className="wt-export-progress" role="status">
      <progress aria-label={l('导出进度', 'Export progress')} max={1} value={ratio} />
      <strong>{Math.round(ratio * 100)}%</strong>
      {remaining > 0 && <span>{l(`预计剩余 ${remaining} 秒`, `About ${remaining}s remaining`)}</span>}
    </div> : finished ? <p className="wt-row"><CheckCircle2 size={18} />{choice?.label}</p> : <>
      <div className="video-translation-output-format-options">
        {choices.map(({ mode, icon: Icon, label, note, reason }) =>
          <label className="video-translation-output-format-choice" data-selected={mode === selected} key={mode}>
            <span className="video-translation-output-format-icon"><Icon size={24} /></span>
            <span><strong>{label}</strong><small>{reason ?? note}</small></span>
            <input type="radio" name="export-format" checked={mode === selected} disabled={!!reason} onChange={() => setSelected(mode)} />
          </label>)}
      </div>
      {warn && <p className="wt-export-warning" role="alert"><CircleAlert size={16} />{session.isSample
        ? l('预录配音超出字幕时长，请调整时间轴或继续导出。', 'The prerecorded audio exceeds the subtitle duration. Adjust the timing or export anyway.')
        : l(
        `有 ${overruns.length} 段配音超出 1.10×。可自动缩字重配（消耗积分），或提速至最高 1.25×。空隙内保留尾音，与下句相撞时淡出。`,
        `${overruns.length} ${overruns.length === 1 ? 'segment exceeds' : 'segments exceed'} 1.10×. Shorten and redub for credits or speed up to 1.25×. Tails play through gaps and fade at the next line.`
      )}</p>}
      {warn && <button onClick={() => review(overruns[0]!)}>{l('去精校缩短', 'Review and shorten')}</button>}
      {(session.source?.size ?? 0) > 300 * 1024 * 1024 && <p>{l('大文件将优先提示直接写入磁盘，减少浏览器内存占用。',
        'Large videos save directly to disk when supported to reduce memory use.')}</p>}
      {started && session.error != null && <p role="alert">{translationError(session.error, l)}</p>}
    </>}
    <footer>
      <button onClick={cancel}>{finished ? l('关闭', 'Close') : l('取消', 'Cancel')}</button>
      {!busy && <button className={warn || format ? undefined : 'primary'} disabled={!choice || !!choice.reason} onClick={() => {
        if (finished) { session.clearExportDownload(); setStarted(false); }
        else if (choice) { setStarted(true); void session.export(choice.mode); }
      }}>{finished ? l('再次导出', 'Export again') : warn ? l('仍要导出', 'Export anyway') : l('开始导出', 'Start export')}</button>}
      {format && <button className="primary" onClick={session.downloadExport}>
        <Download size={14} />{l(`下载 ${format}`, `Download ${format}`)}</button>}
      {warn && <button className="primary" onClick={() => { close(); void session.shortenOverruns(); }}>
        <Wand2 size={14} />{l('自动缩字重配', 'Auto-shorten and redub')}</button>}
    </footer>
  </WorkbenchDialog>;
}
