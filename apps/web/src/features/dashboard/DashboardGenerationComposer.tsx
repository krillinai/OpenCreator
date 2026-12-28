import { Captions, Clapperboard, Download, History, Image, Languages, Mic2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import './DashboardGenerationComposer.css';

export type DashboardGenerationMode = 'cover' | 'translation' | 'translation-subtitles' | 'voiceover' | 'transcription' | 'audio-transcription' | 'download' | 'clips' | 'speech';
export type DashboardGenerationWorkspace = 'cover-generator' | 'video-translation' | 'transcription' | 'video-download' | 'auto-clips' | 'smart-dubbing';
export type DashboardGenerationGroup = 'video' | 'image' | 'audio';

const MODE_STORAGE_KEY = 'opencreator.dashboard-generation-mode';
const MODE_EVENT = 'opencreator:select-generation-mode';
const modes: DashboardGenerationMode[] = ['cover', 'translation', 'translation-subtitles', 'voiceover', 'transcription', 'audio-transcription', 'download', 'clips', 'speech'];

export function selectDashboardGenerationMode(mode: DashboardGenerationMode) {
  try {
    window.sessionStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // The in-page event still updates an already mounted composer.
  }
  window.dispatchEvent(new Event(MODE_EVENT));
}

export function readPendingDashboardGenerationMode(): DashboardGenerationMode | undefined {
  try {
    const value = window.sessionStorage.getItem(MODE_STORAGE_KEY) as DashboardGenerationMode | null;
    return value !== null && modes.includes(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function readDashboardGenerationMode(): DashboardGenerationMode {
  const value = readPendingDashboardGenerationMode();
  try {
    window.sessionStorage.removeItem(MODE_STORAGE_KEY);
  } catch {
    // Use the default workspace when storage is unavailable.
  }
  return value ?? 'translation';
}

export function dashboardGenerationWorkspace(mode: DashboardGenerationMode): DashboardGenerationWorkspace {
  switch (mode) {
    case 'cover': return 'cover-generator';
    case 'translation':
    case 'translation-subtitles':
    case 'voiceover': return 'video-translation';
    case 'transcription':
    case 'audio-transcription': return 'transcription';
    case 'speech': return 'smart-dubbing';
    case 'clips': return 'auto-clips';
    default: return 'video-download';
  }
}

export function dashboardGenerationGroup(mode: DashboardGenerationMode): DashboardGenerationGroup {
  if (mode === 'cover') return 'image';
  if (mode === 'speech' || mode === 'audio-transcription') return 'audio';
  return 'video';
}

export default function DashboardGenerationComposer(props: {
  showExtendedModes?: boolean;
  initialMode?: DashboardGenerationMode;
  modeGroup?: DashboardGenerationGroup;
  onModeChange?(mode: DashboardGenerationMode): void;
  onOpenHistory?(): void;
  renderWorkspace(
    workspace: DashboardGenerationWorkspace,
    tabs: ReactNode,
    mode: DashboardGenerationMode
  ): ReactNode;
}) {
  const l = useLocalizedCopy();
  const [mode, setMode] = useState<DashboardGenerationMode>(() => {
    const storedMode = readDashboardGenerationMode();
    return props.initialMode ?? storedMode;
  });
  useEffect(() => {
    props.onModeChange?.(mode);
  }, [mode, props.onModeChange]);
  useEffect(() => {
    const update = () => setMode(readDashboardGenerationMode());
    window.addEventListener(MODE_EVENT, update);
    return () => window.removeEventListener(MODE_EVENT, update);
  }, []);
  useEffect(() => {
    if (props.initialMode !== undefined) setMode(props.initialMode);
  }, [props.initialMode]);
  const workspace = dashboardGenerationWorkspace(mode);
  const showImageModes = props.modeGroup === undefined || props.modeGroup === 'image';
  const showVideoModes = props.modeGroup === undefined || props.modeGroup === 'video';
  const showAudioModes = props.modeGroup === 'audio';
  const tabs = (
    <div className="dashboard-generation-tabs" role="tablist" aria-label={l('生成类型', 'Generation type')}>
      {props.showExtendedModes && showImageModes && mode === 'cover' ? (
        <button
          id="dashboard-generation-cover-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'cover'}
          aria-controls="cover-prompt-input"
          onClick={() => setMode('cover')}
        >
          <Image size={17} strokeWidth={1.8} aria-hidden="true" />
          {l('封面生成', 'Cover Generator')}
        </button>
      ) : null}
      {showVideoModes ? (
        <button
          id="dashboard-generation-translation-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'translation' || mode === 'translation-subtitles' || mode === 'voiceover'}
          aria-controls="dashboard-translation-video-url"
          onClick={() => setMode('translation')}
        >
          <Languages size={17} strokeWidth={1.8} aria-hidden="true" />
          {props.showExtendedModes ? l('视频翻译', 'Video Translation') : l('视频翻译', 'Video Translation')}
        </button>
      ) : null}
      {props.showExtendedModes && (showVideoModes || showAudioModes) ? (
        <button
          id="dashboard-generation-transcription-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'transcription' || mode === 'audio-transcription'}
          aria-controls="dashboard-transcription-video-url"
          onClick={() => setMode(showAudioModes ? 'audio-transcription' : 'transcription')}
        >
          <Captions size={17} strokeWidth={1.8} aria-hidden="true" />
          {showAudioModes ? l('音频转录', 'Audio Transcription') : l('视频转录', 'Video Transcription')}
        </button>
      ) : null}
      {props.showExtendedModes && (props.modeGroup === undefined || showAudioModes) ? (
        <button
          id="dashboard-generation-speech-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'speech'}
          aria-controls="smart-dubbing-script-input"
          onClick={() => setMode('speech')}
        >
          <Mic2 size={17} strokeWidth={1.8} aria-hidden="true" />
          {l('文本转语音', 'Text to Speech')}
        </button>
      ) : null}
      {showVideoModes ? (
        <button
          id="dashboard-generation-download-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'download'}
          aria-controls="dashboard-download-video-url"
          onClick={() => setMode('download')}
        >
          <Download size={17} strokeWidth={1.8} aria-hidden="true" />
          {l('视频下载', 'Video Downloader')}
          <span className="dashboard-generation-free-badge">{l('免费', 'Free', 'Gratis')}</span>
        </button>
      ) : null}
      {props.showExtendedModes && showVideoModes ? (
        <button
          id="dashboard-generation-clips-tab"
          type="button"
          role="tab"
          aria-selected={mode === 'clips'}
          aria-controls="dashboard-clips-video-url"
          onClick={() => setMode('clips')}
        >
          <Clapperboard size={17} strokeWidth={1.8} aria-hidden="true" />
          {l('视频切片', 'Video Clips')}
          <span className="dashboard-app-badge" data-badge="experimental">{l('实验性', 'Labs')}</span>
        </button>
      ) : null}
    </div>
  );

  return (
    <section className="dashboard-generation" aria-label={l('快速生成', 'Quick generation')}>
      {props.onOpenHistory ? <button type="button" className="dashboard-generation-history-trigger" onClick={props.onOpenHistory}><History size={14} aria-hidden="true" />{l('生成记录', 'Generation history')}</button> : null}
      {props.renderWorkspace(workspace, tabs, mode)}
    </section>
  );
}
