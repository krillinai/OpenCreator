import { useState } from 'react';
import { AudioLines, Captions, CheckCircle2, Film } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { WorkbenchDialog } from './AuthPaywallModals.js';
import { translationError } from './translation-errors.js';
import type { TranslationSession } from './translation-session.js';

export function WebExportDialog({ session, close }: { session: TranslationSession; close(): void }) {
  const l = useLocalizedCopy();
  const { project, segments, media, stageProgress } = session;
  const [started, setStarted] = useState(false);
  const busy = stageProgress?.step === 'export';
  const finished = started && session.completed === 'export';
  const missing = !segments.size ? l('需先生成 AI 配音', 'Generate AI dubbing first')
    : segments.size !== project.cues.length ? l('请先补齐所有配音', 'Finish dubbing all lines first') : undefined;
  const video = !media?.hasVideo ? l('请先加载原视频', 'Attach the original video first') : undefined;
  const unsupported = l('素材编码或浏览器 WebCodecs 不支持此格式', 'Source codec or browser WebCodecs support limits this format');
  const choices = [
    {
      mode: 'burn-in-dub', icon: Captions, label: l('带字幕成片（MP4）', 'Subtitled video (MP4)'),
      note: l('推荐 · 将预览中的字幕和所选音轨合成到视频中', 'Recommended · Include preview subtitles and the selected audio'),
      reason: video ?? (session.container('burn-in-dub') !== 'mp4' ? unsupported
        : session.captionDisplay === 'off' ? l('请先在预览中打开字幕', 'Turn on subtitles in the preview first')
        : segments.size && project.originalVolume !== 1 ? missing : undefined)
    },
    {
      mode: 'stream-copy-dub', icon: Film, label: l('纯配音无字幕视频（MP4）', 'Dubbed video without subtitles (MP4)'),
      note: l('快速封装，保留原始画质，仅使用配音轨', 'Fast export with original picture quality and dubbed audio only'),
      reason: missing ?? video ?? (project.originalVolume === 1 ? l('请先切换到配音音轨', 'Select dubbed audio first')
        : session.container('stream-copy-dub') !== 'mp4' ? unsupported : undefined)
    },
    {
      mode: 'audio', icon: AudioLines, label: l('仅导出配音音频（WAV）', 'Dubbed audio only (WAV)'),
      note: l('单独保存配音轨，不含原声', 'Save the voice track without original audio'), reason: missing
    }
  ] as const;
  const [selected, setSelected] = useState(() => choices.find(option => !option.reason)?.mode);
  const choice = choices.find(option => option.mode === selected);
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
      {(session.source?.size ?? 0) > 300 * 1024 * 1024 && <p>{l('大文件将优先提示直接写入磁盘，减少浏览器内存占用。',
        'Large videos save directly to disk when supported to reduce memory use.')}</p>}
      {started && session.error != null && <p role="alert">{translationError(session.error, l)}</p>}
    </>}
    <footer>
      <button onClick={cancel}>{finished ? l('关闭', 'Close') : l('取消', 'Cancel')}</button>
      {!busy && <button className="primary" disabled={!choice || !!choice.reason} onClick={() => {
        if (finished) setStarted(false);
        else if (choice) { setStarted(true); void session.export(choice.mode); }
      }}>{finished ? l('再次导出', 'Export again') : l('开始导出', 'Start export')}</button>}
    </footer>
  </WorkbenchDialog>;
}
