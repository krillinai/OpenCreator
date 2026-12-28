import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
  type ReactNode
} from 'react';
import type { CreatorSubtitleRenderRequest } from '@opencreator/protocol';
import {
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ArrowLeft,
  Download,
  Ellipsis,
  FileAudio,
  FileVideo,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic2,
  Minus,
  Languages,
  MonitorPlay,
  Headphones,
  PanelRightOpen,
  PanelRightClose,
  PackageOpen,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Square,
  X,
  Redo2,
  Undo2
} from 'lucide-react';
import { useLocalizedCopy, type LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import type { TranslationEditorContext } from './video-translation-continuation.js';
import CreatorResultVersionMenu from './CreatorResultVersionMenu.js';
import { OriginalErrorDetails } from '../issues/OriginalErrorDetails.js';
import SubtitleTimeline from './SubtitleTimeline.js';
import { DubbingRatio, dubbingErrorMessage, dubbingTakeRatio, matchesDubbingWindow, TimelineDubbingPanel, useTimelineDubbing, type TimelineDubbingOptions } from './TimelineDubbing.js';
import SubtitleFindReplace from './SubtitleFindReplace.js';
import { sameSubtitleCues, subtitleCueShortTime, subtitleSeconds, subtitleTimestamp } from './subtitle-editing.js';
import { beginPaneResize, paneInlineDirection } from '../../components/layout/pane-resize-2026-07-29.js';
import './subtitle-editor.css';

export type VideoTranslationResultTab = 'video' | 'subtitles' | 'voice';
export type VideoResultVariant = 'horizontal' | 'vertical' | 'dubbed';
export type SubtitleResultVariant = 'horizontal' | 'vertical';
type EditorSettingsPanel = 'language' | 'style' | 'voice' | 'output';

export type VideoTranslationResultExecution = {
  status: 'queued' | 'running' | 'needs_input' | 'failed' | 'canceled' | 'interrupted';
  stageLabel: string;
};

export type SubtitleCue = {
  id: number;
  start: string;
  end: string;
  text: string;
  sourceText?: string;
};

type VersionItem = {
  value: number;
  description: string;
};

export type VideoResultOutput = {
  artifactId: string;
  variant: VideoResultVariant;
  artifactVersion: number;
  fileName?: string;
  src?: string;
  previewLoading?: boolean;
  previewError?: string;
};

export type SubtitleResultOutput = {
  artifactId: string;
  variant: SubtitleResultVariant;
  artifactVersion: number;
  fileName?: string;
  cues: SubtitleCue[];
  readOnly: boolean;
  translationPosition?: 'top' | 'bottom';
};

export type SubtitleVideoPreview = {
  artifactId: string;
  src?: string;
  previewLoading?: boolean;
  previewError?: string;
  source: boolean;
  needsSubtitleOverlay?: boolean;
};

export type VoiceResultOutput = {
  artifactId: string;
  artifactVersion: number;
  fileName?: string;
  src?: string;
  previewLoading?: boolean;
  previewError?: string;
};

type DubbingPreviewShortCue = {
  startMs: number;
  endMs: number;
  text: string;
  sourceText?: string;
};

type DubbingPreviewSegment = {
  cueIndexes?: number[];
  startMs: number;
  endMs: number;
  text?: string;
  sourceText?: string;
  adopted?: { text: string; actualStartMs?: number; shortCues?: DubbingPreviewShortCue[] };
};

export function dubbingPreviewCues(cues: SubtitleCue[], segments: ReadonlyArray<DubbingPreviewSegment>): SubtitleCue[] {
  const adoptedWithShortCues = segments.length > 0 && segments.every(item => (item.adopted?.shortCues?.length ?? 0) > 0);
  if (adoptedWithShortCues) {
    const sourceByCueId = new Map(cues.map(cue => [cue.id, cue.sourceText] as const));
    const sorted = [...segments].sort((a, b) => (a.adopted?.actualStartMs ?? a.startMs) - (b.adopted?.actualStartMs ?? b.startMs));
    const flattened: SubtitleCue[] = [];
    for (const segment of sorted) {
      const fallbackSource = segment.sourceText?.trim()
        || (segment.cueIndexes ?? []).map(id => sourceByCueId.get(id)).filter(Boolean).join(' ')
        || cues.filter(cue => matchesDubbingWindow(cue, segment)).map(cue => cue.sourceText).filter(Boolean).join(' ')
        || undefined;
      for (const sc of segment.adopted!.shortCues!) {
        const text = sc.text.trim();
        if (!text) continue;
        const src = sc.sourceText?.trim() || fallbackSource;
        flattened.push({
          id: flattened.length + 1,
          start: subtitleTimestamp(sc.startMs / 1000),
          end: subtitleTimestamp(sc.endMs / 1000),
          text,
          ...(src ? { sourceText: src } : {})
        });
      }
    }
    if (flattened.length > 0) return flattened;
  }
  const sameCueText = (left: string, right: string) =>
    left.replace(/\s+/g, ' ').trim() === right.replace(/\s+/g, ' ').trim();
  return cues.map(cue => {
    const segment = segments.find(item => matchesDubbingWindow(cue, item));
    const text = segment?.adopted?.text.trim();
    if ((segment?.cueIndexes?.length ?? 1) > 1 && text && segment?.text && sameCueText(text, segment.text)) {
      return cue;
    }
    return text ? { ...cue, text } : cue;
  });
}

const resultTabs: Array<{
  value: VideoTranslationResultTab;
  label: string;
  icon: typeof FileVideo;
}> = [
  { value: 'video', label: '作品', icon: PackageOpen },
  { value: 'subtitles', label: '字幕', icon: Captions },
  { value: 'voice', label: '配音', icon: Mic2 }
];

export default function VideoTranslationResultWorkspace(props: {
  workbench?: boolean;
  onBack?(): void;
  onRequestOutput?(type: 'video' | 'voice'): void;
  outputUpToDate?: boolean;
  outputActionDetail?: string;
  generationLabel?: string;
  outputBusyLabel?: string;
  taskProgress?: ReactNode;
  videoPreviewRequest?: { key: string; version: number };
  outputDisabled?: boolean;
  configurationAction?: ReactNode;
  initialEditorContext?: TranslationEditorContext;
  onEditorContextChange?(context: TranslationEditorContext): void;
  generationSummary?: string;
  staleOutputs?: string[];
  subtitleAutosave?: boolean;
  subtitleSaveError?: string;
  subtitleOnly?: boolean;
  subtitleDownloads?: Array<{ artifactId: string; label: string }>;
  subtitleExportMenu?: { label: string; items: Array<{ id: string; label: string; onSelect(): void }> };
  activeTab: VideoTranslationResultTab;
  version: number;
  versions: VersionItem[];
  targetLanguage: string;
  outputLabel: string;
  subtitleStyleLabel: string;
  dubbing: boolean;
  hasVoiceArtifact: boolean;
  videoOutputs: VideoResultOutput[];
  preferCompletedVideoPreview?: boolean;
  subtitleOutputs: SubtitleResultOutput[];
  subtitleVideoPreviews: Partial<Record<SubtitleResultVariant, SubtitleVideoPreview>>;
  previewPreparation?: { pending: boolean; blocked?: boolean; error?: string; errorDetail?: string; progress?: ReactNode };
  voiceOutput?: VoiceResultOutput;
  timelineDubbing?: TimelineDubbingOptions;
  compositionReview?: boolean;
  workflowStage?: number;
  workflowStageComplete?: boolean;
  requiresReviewedTakes?: boolean;
  voiceGenerationPending?: boolean;
  subtitleDirty: boolean;
  subtitleDirtyByVariant: Partial<Record<SubtitleResultVariant, boolean>>;
  subtitleSavePending?: boolean;
  subtitleReadOnly?: boolean;
  immersive?: boolean;
  assistantOpen?: boolean;
  editorSettings?: {
    language?: ReactNode; style: ReactNode; voice: ReactNode; output?: ReactNode;
    subtitleEmbedMode?: 'target' | 'bilingual' | 'none';
    onSubtitleEmbedModeChange?(mode: 'target' | 'bilingual' | 'none'): void;
    canDisableSubtitles?: boolean;
    previewFormat?: SubtitleResultVariant; onPreviewFormatChange?(variant: SubtitleResultVariant): void; previewTitles?: ReactNode;
    previewTitleCard?: CreatorSubtitleRenderRequest['titleCard'];
    disabled: boolean; onOpen(): void; onQuickEnableDubbing?(): void; onDismissVoiceSetup?(): void;
  };
  renderSubtitlePreview?(cues: SubtitleCue[], width: number, height: number, videoRef: RefObject<HTMLVideoElement>, variant: SubtitleResultVariant, captionMode?: 'source' | 'target' | 'bilingual' | 'none', titleCard?: CreatorSubtitleRenderRequest['titleCard']): ReactNode;
  onImmersiveChange?(value: boolean): void;
  onToggleAssistant?(): void;
  onSubtitleCuesChange?(variant: SubtitleResultVariant, cues: SubtitleCue[]): void;
  nextVersion: number;
  affectedArtifacts: string[];
  hasPendingChanges: boolean;
  regenerationPending: boolean;
  execution?: VideoTranslationResultExecution;
  notice?: string;
  onTabChange(tab: VideoTranslationResultTab): void;
  onVersionChange(version: number): void;
  onSubtitleChange(variant: SubtitleResultVariant, id: number, text: string, field?: 'text' | 'sourceText'): void;
  onSaveSubtitles(variant: SubtitleResultVariant): void;
  onAdjustSettings(): void;
  onExport(type: 'video' | 'subtitles' | 'voice', artifactId?: string): void;
  onReloadVoice(): void;
  onPrepareSourceVideo?(): void;
  onRequestRegenerate(): void;
  onCancelRegenerate(): void;
  onConfirmRegenerate(): void;
}) {
  const l = useLocalizedCopy();
  const { workflowStage } = props;
  const reviewLayout = Boolean(props.workbench && props.compositionReview && props.immersive && !props.subtitleOnly);
  const availableSubtitleVariants = props.subtitleOutputs.map(output => output.variant);
  const availableSubtitleVariantKey = availableSubtitleVariants.join('|');
  const [selectedSubtitleVariant, setSelectedSubtitleVariant] = useState<SubtitleResultVariant>('horizontal');
  const [dubbingOpen, setDubbingOpen] = useState<boolean>();
  const reviewed = props.timelineDubbing?.reviewed === true;
  const dubbingVisible = dubbingOpen ?? reviewed;
  const [subtitleTiming, setSubtitleTiming] = useState(false);
  const [reviewSelection, setReviewSelection] = useState<string>();
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'fast'>('all');
  const [segmentClipPlayingId, setSegmentClipPlayingId] = useState<string>();
  const segmentPlaybackRangeRef = useRef<{ segmentId: string; start: number; end: number }>();
  const pendingSegmentAutoPlayRef = useRef(false);
  const pendingLocateSegmentRef = useRef<{ id: string; focusEditor?: boolean }>();
  const [segmentUpdate, setSegmentUpdate] = useState<
    { id: string; status: 'generating' | 'rewriting' | 'restoring' | 'updated' | 'rewritten' | 'restored' }
    | { id: string; status: 'failed'; error: unknown }
  >();
  const [dialogueDrafts, setDialogueDrafts] = useState<Record<string, string>>({});
  const [takePreview, setTakePreview] = useState<{ segment: string; take: string; url: string }>();
  const takePreviewRequest = useRef(0);
  const reviewRowRefs = useRef(new Map<string, HTMLElement>());
  const [segmentedVoice, setSegmentedVoice] = useState<string>();
  const timelineDubbing = useTimelineDubbing((reviewLayout || dubbingVisible || reviewed) && props.immersive ? props.timelineDubbing : undefined);
  const adoptedTrackKey = timelineDubbing.segments.length && timelineDubbing.segments.every(segment => segment.adopted)
    ? timelineDubbing.segments.map(segment => segment.adopted!.id).join(',') : '';
  const [loadedTrackKey, setLoadedTrackKey] = useState('');
  const [trackError, setTrackError] = useState(false);
  const [trackRetry, setTrackRetry] = useState(0);
  const { service, jobId } = props.timelineDubbing ?? {};
  useEffect(() => {
    if (!reviewed || !service || !jobId || !adoptedTrackKey) return;
    const load = new AbortController();
    setTrackError(false);
    void service.open(jobId, props.version, undefined, load.signal).then(response => response.blob()).then(blob => {
      if (!load.signal.aborted) {
        setSegmentedVoice(URL.createObjectURL(blob));
        setLoadedTrackKey(adoptedTrackKey);
      }
    }).catch(() => { if (!load.signal.aborted) setTrackError(true); });
    return () => load.abort();
  }, [reviewed, service, jobId, props.version, adoptedTrackKey, trackRetry]);
  const voicePreviewSrc = segmentedVoice ?? props.voiceOutput?.src;
  useEffect(() => () => {
    if (!segmentedVoice) return;
    const url = segmentedVoice;
    window.setTimeout(() => URL.revokeObjectURL(url), 3_000);
  }, [segmentedVoice]);
  useEffect(() => {
    setSegmentedVoice(undefined);
    setLoadedTrackKey('');
    setDubbingOpen(undefined);
    setDialogueDrafts({});
    setSubtitleTiming(false);
    setReviewSelection(undefined);
    setReviewFilter('all');
    setSegmentUpdate(undefined);
    clearSegmentClipPlayback();
    stopTakePreview();
  }, [props.version, props.timelineDubbing?.jobId, props.timelineDubbing?.subtitleId, props.timelineDubbing?.trackId]);
  useEffect(() => { if (!reviewLayout) { clearSegmentClipPlayback(); stopTakePreview(); setSegmentUpdate(undefined); } }, [reviewLayout]);
  useEffect(() => () => {
    if (!takePreview) return;
    const url = takePreview.url;
    window.setTimeout(() => URL.revokeObjectURL(url), 3_000);
  }, [takePreview]);
  const [subtitlePlaybackTime, setSubtitlePlaybackTime] = useState(props.initialEditorContext?.time ?? 0);
  const [subtitleDuration, setSubtitleDuration] = useState(0);
  const [subtitlePlaying, setSubtitlePlaying] = useState(false);
  const defaultEditorPanel = props.workbench && props.editorSettings ? 'style' : undefined;
  const [editorPanel, setEditorPanel] = useState<EditorSettingsPanel | undefined>(props.initialEditorContext?.panel ?? defaultEditorPanel);
  const [quickVoiceSetup, setQuickVoiceSetup] = useState(false);
  const [settingsRailExpanded, setSettingsRailExpanded] = useState(false);
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const settingsOpen = !reviewLayout && Boolean(editorPanel) && !settingsCollapsed;
  const timelineLayoutRef = useRef({ collapsed: false, height: props.compositionReview ? 178 : 200 });
  const editorPanels = (props.workbench ? ['style', 'voice', 'output', 'language'] as const : ['language', 'output', 'style', 'voice'] as const)
    .filter(panel => props.editorSettings?.[panel] !== undefined);
  const editorPanelLabel = (panel: EditorSettingsPanel) => panel === 'language'
    ? props.workbench ? l('任务设置', 'Task settings', 'Uppgiftsinställningar') : l('翻译语言', 'Languages') : panel === 'style' ? l('字幕样式', 'Subtitle style', 'Undertextstil')
    : panel === 'voice' ? l('配音', 'Dubbing', 'Dubbning') : props.workbench ? l('视频输出', 'Video output', 'Videoutdata') : l('输出格式', 'Output format');
  const [subtitleVideoSize, setSubtitleVideoSize] = useState({ width: 16, height: 9 });
  const [auditionVoice, setAuditionVoice] = useState(false);
  const [captionModeOverride, setCaptionModeOverride] = useState<'source' | 'target' | 'bilingual' | 'none'>();
  useEffect(() => {
    if (props.editorSettings?.subtitleEmbedMode !== undefined) {
      setCaptionModeOverride(current => current === 'source' ? undefined : current);
    }
  }, [props.editorSettings?.subtitleEmbedMode]);
  const [voicePlaybackFailed, setVoicePlaybackFailed] = useState(false);
  const [selectedCueId, setSelectedCueId] = useState<number | undefined>(props.initialEditorContext?.cueId);
  const [findOpen, setFindOpen] = useState(false);
  const findButtonRef = useRef<HTMLButtonElement>(null);
  const findPanelRef = useRef<HTMLDivElement>(null);
  const [editorWidth, setEditorWidth] = useState(45);
  const maxEditorWidth = props.editorSettings ? 60 : 75;
  const [, setHistoryRevision] = useState(0);
  const history = useRef(new Map<string, { past: SubtitleCue[][]; future: SubtitleCue[][] }>());
  const rootRef = useRef<HTMLElement>(null);
  const previewLayoutRef = useRef<HTMLDivElement>(null);
  const immersiveButtonRef = useRef<HTMLButtonElement>(null);
  const returnButtonRef = useRef<HTMLButtonElement>(null);
  const subtitleVideoRef = useRef<HTMLVideoElement>(null);
  const subtitleFrameRef = useRef<HTMLDivElement>(null);
  const subtitleAudioRef = useRef<HTMLAudioElement>(null);
  const subtitleCueRefs = useRef(new Map<number, HTMLElement>());
  const activeSubtitleVariant = availableSubtitleVariants.includes(selectedSubtitleVariant)
    ? selectedSubtitleVariant
    : availableSubtitleVariants.includes('horizontal')
      ? 'horizontal'
      : availableSubtitleVariants[0];
  const activeSubtitleOutput = props.subtitleOutputs.find(output => output.variant === activeSubtitleVariant);
  const hasOriginalCaptions = activeSubtitleOutput?.cues.some(cue => cue.sourceText !== undefined);
  const requestedCaptionMode = captionModeOverride === 'source'
    ? 'source'
    : props.editorSettings?.subtitleEmbedMode
      ?? captionModeOverride
      ?? (hasOriginalCaptions ? 'bilingual' : 'target');
  const effectiveCaptionMode: 'source' | 'target' | 'bilingual' | 'none' = (
    (requestedCaptionMode === 'source' || requestedCaptionMode === 'bilingual') && !hasOriginalCaptions
  ) ? 'target' : requestedCaptionMode;
  const previewCues = auditionVoice
    ? dubbingPreviewCues(activeSubtitleOutput?.cues ?? [], timelineDubbing.segments)
    : activeSubtitleOutput?.cues ?? [];
  const captionCues = effectiveCaptionMode === 'source'
    ? previewCues.map(cue => ({ ...cue, text: cue.sourceText ?? '', sourceText: undefined }))
    : previewCues;
  const selectedDubbingCue = activeSubtitleOutput?.cues.find(cue => cue.id === selectedCueId);
  const selectedDubbingSegment = selectedDubbingCue && timelineDubbing.segments.find(segment =>
    matchesDubbingWindow(selectedDubbingCue, segment));
  const reviewSegments = reviewLayout && activeSubtitleVariant === 'horizontal' ? timelineDubbing.segments : [];
  const inlineDubbing = !subtitleTiming && reviewSegments.length > 0;
  const reviewRows = reviewSegments.map((segment, index) => {
    const cues = activeSubtitleOutput?.cues.filter(cue => matchesDubbingWindow(cue, segment)) ?? [];
    const take = segment.adopted;
    const baseline = take?.text ?? (cues.length ? cues.map(cue => cue.text).join(' ') : segment.text);
    const text = dialogueDrafts[segment.id] ?? segment.candidate?.text ?? baseline;
    const changed = text !== baseline;
    const windowMs = segment.endMs - segment.startMs;
    const ratio = take ? dubbingTakeRatio(segment, take)
      : windowMs > 0 && baseline === segment.text && segment.translationDurationMs !== undefined
        ? segment.translationDurationMs / windowMs : undefined;
    const overrunBlocked = take?.issueState === 'needs_action_overrun' || (!changed && ratio !== undefined && ratio > 1.105);
    const needsAction = !take || Boolean(segment.candidate) || changed || overrunBlocked;
    const fastSpeech = !changed && ratio !== undefined && ratio > 1.05;
    return { segment, cues, index, take, text, baseline, changed, ratio, overrunBlocked, needsAction, fastSpeech };
  });
  const pendingReviewRows = reviewRows.filter(row => row.needsAction);
  const fastReviewRows = reviewRows.filter(row => row.fastSpeech);
  const attentionReviewRows = reviewRows.filter(row => row.needsAction || row.fastSpeech);
  const visibleReviewRows = reviewFilter === 'pending'
    ? pendingReviewRows
    : reviewFilter === 'fast'
      ? fastReviewRows
      : reviewRows;
  const reviewSearchCues = reviewRows.map(({ segment, index, text, cues }) => ({
    id: index, start: subtitleTimestamp(segment.startMs / 1000), end: subtitleTimestamp(segment.endMs / 1000), text,
    sourceText: cues.map(cue => cue.sourceText).filter(Boolean).join(' ') || undefined
  }));
  const historyKey = `${props.version}:${activeSubtitleVariant}`;
  const currentHistory = history.current.get(historyKey);
  const editReadOnly = props.subtitleReadOnly === true || activeSubtitleOutput?.readOnly === true || (!props.subtitleAutosave && props.subtitleSavePending === true)
    || (props.workbench && props.editorSettings?.disabled && !props.subtitleSavePending) === true;
  const activeSubtitleLabel = props.subtitleOnly ? l('字幕', 'Subtitles')
    : subtitleVariantLabel(activeSubtitleOutput?.variant ?? 'horizontal', l);
  const activeSubtitleDirty = activeSubtitleVariant === undefined
    ? false
    : props.subtitleDirtyByVariant[activeSubtitleVariant] === true;
  const hasSubtitleDrafts = Object.values(props.subtitleDirtyByVariant).some(Boolean);
  const sourceSubtitleVideo = activeSubtitleVariant === undefined
    ? undefined
    : props.subtitleVideoPreviews[activeSubtitleVariant];
  // undefined follows the completed render; null keeps the editable dubbing preview.
  const [generatedPreviewId, setGeneratedPreviewId] = useState<string | null>();
  useEffect(() => { setGeneratedPreviewId(undefined); }, [props.version, props.outputBusyLabel]);
  const effectivePreviewVariant = props.immersive && props.editorSettings?.previewFormat
    ? props.editorSettings.previewFormat
    : activeSubtitleVariant;
  const requestedVideo = props.videoOutputs.find(output => output.variant === effectivePreviewVariant)
    ?? props.videoOutputs.find(output => output.variant === activeSubtitleVariant)
    ?? props.videoOutputs[0];
  useEffect(() => {
    if (props.videoPreviewRequest?.version !== props.version || !requestedVideo) return;
    subtitleVideoRef.current?.pause();
    setGeneratedPreviewId(requestedVideo.artifactId);
    setAuditionVoice(false);
  }, [props.videoPreviewRequest?.key, props.videoPreviewRequest?.version, props.version, requestedVideo?.artifactId]);
  const previewId = generatedPreviewId === undefined && props.preferCompletedVideoPreview && !props.execution && !props.outputBusyLabel
    ? requestedVideo?.artifactId
    : generatedPreviewId;
  const generatedPreview = props.videoOutputs.find(output => output.artifactId === previewId);
  // Saved subtitles need the same live composition as drafts. A rendered
  // output may contain older text or styles and must not replace the source.
  const activeSubtitleVideo = generatedPreview ? { ...generatedPreview, source: false } : sourceSubtitleVideo;
  const showLiveSubtitles = !generatedPreview && (sourceSubtitleVideo?.source === true || sourceSubtitleVideo?.needsSubtitleOverlay === true);
  const draftVideoPreview = props.immersive && showLiveSubtitles;
  const canSwitchVideoPreview = requestedVideo !== undefined
    && (requestedVideo.variant === effectivePreviewVariant || requestedVideo.variant === activeSubtitleVariant)
    && sourceSubtitleVideo !== undefined && sourceSubtitleVideo.artifactId !== requestedVideo.artifactId;
  const videoPreviewVariant = props.immersive && !generatedPreview
    ? effectivePreviewVariant
    : generatedPreview?.variant === 'vertical'
      ? 'vertical'
      : generatedPreview?.variant === 'horizontal'
        ? 'horizontal'
        : activeSubtitleVariant;
  const sourceWidth = subtitleVideoSize.width <= 32 ? 1920 : subtitleVideoSize.width;
  const sourceHeight = subtitleVideoSize.height <= 32 ? 1080 : subtitleVideoSize.height;
  const previewTitleCard = draftVideoPreview && activeSubtitleVideo?.src && videoPreviewVariant === 'horizontal'
    ? props.editorSettings?.previewTitleCard : undefined;
  const convertedPreview = videoPreviewVariant === 'vertical' && sourceWidth > sourceHeight;
  const subtitlePreviewSize = previewTitleCard ? { width: 1280, height: 960 }
    : convertedPreview ? { width: 720, height: 1280 } : { width: sourceWidth, height: sourceHeight };
  const sourcePreviewStyle = convertedPreview ? { position: 'absolute', left: 0, top: `${250 / 1280 * 100}%`, width: '100%', height: `${Math.round(sourceHeight * 720 / sourceWidth / 2) * 2 / 1280 * 100}%`, objectFit: 'fill' } as CSSProperties : undefined;
  const playbackPositionRef = useRef(props.initialEditorContext?.time ?? 0);
  const contextRestoredRef = useRef<string>();
  const autoPositionedKeyRef = useRef<string>();
  const lastAutoPositionedTimeRef = useRef<number>(0);
  const playbackSourceRef = useRef(activeSubtitleVideo?.src);
  const pendingPlaybackPositionRef = useRef<number>();
  if (playbackSourceRef.current !== activeSubtitleVideo?.src) {
    pendingPlaybackPositionRef.current = playbackPositionRef.current;
    playbackSourceRef.current = activeSubtitleVideo?.src;
  }
  playbackPositionRef.current = subtitlePlaybackTime;
  const activeSubtitleCues = activeSubtitleOutput?.cues.filter(cue => (
    subtitlePlaybackTime >= subtitleTimestampSeconds(cue.start)
    && subtitlePlaybackTime < subtitleTimestampSeconds(cue.end)
  )) ?? [];
  const activeSubtitleCueIds = new Set(activeSubtitleCues.map(cue => cue.id));
  const activeSubtitleCueKey = activeSubtitleCues.map(cue => cue.id).join('|');
  const focusedSubtitleCueIds = subtitlePlaying || selectedCueId === undefined
    ? activeSubtitleCueIds
    : new Set([selectedCueId]);
  const playingReviewSegment = inlineDubbing && subtitlePlaying ? reviewSegments.find(segment =>
    subtitlePlaybackTime >= segment.startMs / 1000 && subtitlePlaybackTime < segment.endMs / 1000) : undefined;
  const subtitleCueGroups = activeSubtitleOutput === undefined
    ? []
    : groupSubtitleCues(activeSubtitleOutput.cues, activeSubtitleOutput.variant);
  const generatedArtifactCount = props.videoOutputs.length
    + props.subtitleOutputs.length
    + (props.voiceOutput === undefined ? 0 : 1);
  const outputEmptyTitle = emptyResultTitle('video', props.execution?.status, l);
  const subtitleEmptyTitle = emptyResultTitle('subtitles', props.execution?.status, l);
  const voiceEmptyTitle = props.dubbing
    ? emptyResultTitle('voice', props.execution?.status, l)
    : l('此版本未开启配音', 'Dubbing is disabled for this version');
  const executionDetail = props.execution === undefined ? undefined
    : props.execution.status === 'failed'
      ? l('查看任务面板中的错误详情后重试。', 'Check the error in the task panel and retry.')
      : props.execution.status === 'needs_input'
        ? l('请先处理任务面板中的待办事项。', 'Resolve the pending action in the task panel to continue.')
        : props.execution.status === 'canceled' || props.execution.status === 'interrupted'
          ? l('可在任务面板中继续任务。', 'Resume the task from the task panel.')
          : l(`当前阶段：${props.execution.stageLabel}`, `Current stage: ${props.execution.stageLabel}`);

  useEffect(() => {
    setSelectedSubtitleVariant(availableSubtitleVariants.includes('horizontal')
      ? 'horizontal'
      : availableSubtitleVariants[0] ?? 'horizontal');
  }, [availableSubtitleVariantKey, props.version]);

  useEffect(() => {
    const key = `${props.version}:${activeSubtitleVariant}`;
    if (contextRestoredRef.current === key) return;
    const context = contextRestoredRef.current === undefined ? props.initialEditorContext : undefined;
    contextRestoredRef.current = key;
    autoPositionedKeyRef.current = undefined;
    lastAutoPositionedTimeRef.current = 0;
    setSubtitlePlaybackTime(context?.time ?? 0);
    setSubtitleDuration(0);
    setSubtitlePlaying(false);
    setSelectedCueId(context?.cueId ?? (reviewLayout ? activeSubtitleOutput?.cues[0]?.id : undefined));
    if (!props.workbench || context) setEditorPanel(context?.panel ?? defaultEditorPanel);
    setFindOpen(false);
    playbackPositionRef.current = context?.time ?? 0;
    if (pendingPlaybackPositionRef.current !== undefined) pendingPlaybackPositionRef.current = context?.time ?? 0;
  }, [activeSubtitleVariant, props.version]);

  useEffect(() => {
    props.onEditorContextChange?.({ panel: editorPanel, time: subtitlePlaybackTime, cueId: selectedCueId });
  }, [editorPanel, subtitlePlaybackTime, selectedCueId]);
  useEffect(() => {
    if (props.workbench && props.editorSettings) props.editorSettings.onOpen();
  }, [props.version, Boolean(props.editorSettings)]);

  useEffect(() => { setSubtitlePlaying(false); }, [activeSubtitleVideo?.src, props.activeTab, props.immersive]);

  useEffect(() => {
    if (!props.immersive || props.activeTab !== 'subtitles') setEditorPanel(undefined);
    else if (defaultEditorPanel) setEditorPanel(panel => panel ?? props.initialEditorContext?.panel ?? defaultEditorPanel);
  }, [props.immersive, props.activeTab, reviewLayout, defaultEditorPanel]);

  useEffect(() => {
    setQuickVoiceSetup(false);
  }, [props.version]);

  useEffect(() => {
    if (props.hasVoiceArtifact || reviewed || editorPanel !== 'voice') {
      setQuickVoiceSetup(false);
    }
  }, [props.hasVoiceArtifact, reviewed, editorPanel]);

  function dismissQuickVoiceIfNeeded(nextPanel?: EditorSettingsPanel) {
    if (editorPanel === 'voice' && nextPanel !== 'voice') {
      setQuickVoiceSetup(false);
      props.editorSettings?.onDismissVoiceSetup?.();
    }
  }

  function closeReviewEditorSettings() {
    dismissQuickVoiceIfNeeded(undefined);
    setEditorPanel(undefined);
  }

  function collapseEditorSettings() {
    dismissQuickVoiceIfNeeded(undefined);
    setSettingsCollapsed(true);
    if (!props.workbench) setEditorPanel(undefined);
  }

  function openEditorSettings(panel: EditorSettingsPanel) {
    dismissQuickVoiceIfNeeded(panel);
    setGeneratedPreviewId(null);
    if (subtitleVideoRef.current && !subtitleVideoRef.current.paused) subtitleVideoRef.current.pause();
    props.editorSettings?.onOpen();
    setEditorPanel(panel);
    setSettingsCollapsed(false);
  }

  function openVoiceSetup() {
    const shouldQuickEnable = !props.dubbing && !props.hasVoiceArtifact && !reviewed;
    openEditorSettings('voice');
    if (shouldQuickEnable) {
      setQuickVoiceSetup(true);
      props.editorSettings?.onQuickEnableDubbing?.();
    }
  }

  useEffect(() => { setAuditionVoice(reviewed); setVoicePlaybackFailed(false); }, [reviewed, props.version]);
  useEffect(() => {
    if (!reviewed && segmentedVoice) { setAuditionVoice(true); setVoicePlaybackFailed(false); }
  }, [reviewed, segmentedVoice]);

  useLayoutEffect(() => {
    if (!findOpen || reviewLayout) return;
    const place = () => {
      const root = rootRef.current?.getBoundingClientRect();
      const button = findButtonRef.current?.getBoundingClientRect();
      const panel = findPanelRef.current;
      if (!root || !button || !panel) return;
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const left = Math.max(root.left, viewportLeft) + 12;
      const right = Math.min(root.right, viewportLeft + (viewport?.width ?? window.innerWidth)) - 12;
      const bottom = Math.min(root.bottom, viewportTop + (viewport?.height ?? window.innerHeight)) - 12;
      const width = Math.max(0, Math.min(440, right - left));
      const start = getComputedStyle(findButtonRef.current!).direction === 'rtl' ? button.right - width : button.left;
      const top = button.bottom + 8;
      Object.assign(panel.style, {
        left: `${Math.max(left, Math.min(start, right - width)) - root.left}px`,
        top: `${top - root.top}px`, width: `${width}px`, maxHeight: `${Math.max(0, bottom - top)}px`
      });
    };
    place();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
    for (const node of [rootRef.current, findButtonRef.current?.closest('.video-result-pane-heading'), findButtonRef.current?.parentElement]) {
      if (node) observer?.observe(node);
    }
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [findOpen, reviewLayout, props.activeTab, props.immersive, editorPanel, props.hasPendingChanges, props.regenerationPending, props.subtitleSavePending, props.subtitleDirty]);

  useEffect(() => {
    const video = subtitleVideoRef.current;
    if (!props.immersive || !auditionVoice || !voicePreviewSrc || !video || generatedPreview) return;
    const muted = video.muted;
    video.muted = true;
    return () => { video.muted = muted; };
  }, [props.immersive, auditionVoice, voicePreviewSrc, activeSubtitleVideo?.src, activeSubtitleVariant, props.version, generatedPreview?.artifactId]);

  useEffect(() => {
    const audio = subtitleAudioRef.current;
    if (!audio) return;
    let active = true;
    if (props.immersive && auditionVoice && subtitlePlaying && !generatedPreview) {
      audio.currentTime = subtitleVideoRef.current?.currentTime ?? 0;
      audio.playbackRate = subtitleVideoRef.current?.playbackRate ?? 1;
      void audio.play().catch(() => { if (active) { setVoicePlaybackFailed(true); setAuditionVoice(false); } });
    } else audio.pause();
    return () => { active = false; audio.pause(); };
  }, [props.immersive, auditionVoice, subtitlePlaying, voicePreviewSrc, activeSubtitleVideo?.src, activeSubtitleVariant, props.version, generatedPreview?.artifactId]);

  useEffect(() => {
    if (!props.immersive) return;
    returnButtonRef.current?.focus({ preventScroll: true });
    const main = rootRef.current?.closest('.video-translation-page');
    const siblings: HTMLElement[] = [];
    let node: Element | null | undefined = main;
    while (node && node !== document.body) {
      for (const sibling of Array.from(node.parentElement?.children ?? [])) {
        if (sibling !== node && sibling instanceof HTMLElement && !sibling.hasAttribute('inert')
          && !sibling.matches('.desktop-titlebar-drag-region, .opencreator-main-titlebar')) {
          sibling.setAttribute('inert', ''); siblings.push(sibling);
        }
      }
      node = node.parentElement;
    }
    return () => {
      siblings.forEach(sibling => sibling.removeAttribute('inert'));
      immersiveButtonRef.current?.focus();
    };
  }, [props.immersive]);

  useEffect(() => {
    if (!props.workbench && props.immersive && (props.activeTab !== 'subtitles' || !activeSubtitleOutput)) props.onImmersiveChange?.(false);
  }, [props.immersive, props.activeTab, activeSubtitleOutput === undefined]);

  useEffect(() => {
    if (activeSubtitleCues.length === 0) return;
    subtitleCueRefs.current.get(activeSubtitleCues[0]!.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeSubtitleCueKey]);
  useEffect(() => {
    if (playingReviewSegment) reviewRowRefs.current.get(playingReviewSegment.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [playingReviewSegment?.id]);

  useEffect(() => {
    if (subtitlePlaying && !dubbingVisible) setSelectedCueId(activeSubtitleCues[0]?.id);
  }, [subtitlePlaying, activeSubtitleCueKey, dubbingVisible]);

  const seekToSubtitleCue = (cue: SubtitleCue) => {
    selectSubtitleCue(cue.id);
    if (reviewed) {
      setDubbingOpen(true);
      subtitleVideoRef.current?.pause();
      setGeneratedPreviewId(null);
    }
    const start = subtitleTimestampSeconds(cue.start);
    seekSubtitle(start);
  };

  function selectSubtitleCue(id: number) {
    setSelectedCueId(id);
  }

  const selectedReviewSegment = reviewSegments.find(segment => segment.id === reviewSelection) ?? selectedDubbingSegment ?? reviewSegments[0];
  const activeReviewSegment = subtitlePlaying ? playingReviewSegment : selectedReviewSegment;

  function clearSegmentClipPlayback() {
    segmentPlaybackRangeRef.current = undefined;
    pendingSegmentAutoPlayRef.current = false;
    setSegmentClipPlayingId(undefined);
  }

  useEffect(() => {
    const pending = pendingLocateSegmentRef.current;
    if (!pending) return;
    const node = reviewRowRefs.current.get(pending.id);
    if (!node) return;
    pendingLocateSegmentRef.current = undefined;
    node.scrollIntoView?.({ block: 'nearest' });
    if (pending.focusEditor) node.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  }, [reviewFilter, visibleReviewRows.length]);

  useEffect(() => {
    if (!subtitlePlaying || !segmentClipPlayingId) return;
    let frame = 0;
    const check = () => {
      const video = subtitleVideoRef.current;
      const range = segmentPlaybackRangeRef.current;
      if (!video || !range) return;
      if (video.currentTime >= range.end - 0.02) {
        clearSegmentClipPlayback();
        video.pause();
        const capped = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(range.end, video.duration) : range.end;
        video.currentTime = capped;
        syncVoiceTime(capped, true);
        setSubtitlePlaybackTime(capped);
        return;
      }
      if (!video.paused && typeof window.requestAnimationFrame === 'function') {
        frame = window.requestAnimationFrame(check);
      }
    };
    if (typeof window.requestAnimationFrame === 'function') frame = window.requestAnimationFrame(check);
    return () => {
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    };
  }, [subtitlePlaying, segmentClipPlayingId]);

  function selectDubbingSegment(id: string, options?: { reveal?: boolean; focusEditor?: boolean }) {
    const segment = timelineDubbing.segments.find(item => item.id === id);
    const cue = segment && activeSubtitleOutput?.cues.find(item => matchesDubbingWindow(item, segment));
    if (segmentPlaybackRangeRef.current && segmentPlaybackRangeRef.current.segmentId !== id) {
      clearSegmentClipPlayback();
    }
    subtitleVideoRef.current?.pause();
    setGeneratedPreviewId(null);
    if (inlineDubbing) {
      if (selectedReviewSegment?.id !== id) stopTakePreview();
      setReviewSelection(id);
      const hiddenByFilter = reviewFilter !== 'all' && !visibleReviewRows.some(row => row.segment.id === id);
      if (hiddenByFilter || options?.reveal) {
        pendingLocateSegmentRef.current = { id, focusEditor: options?.focusEditor };
        if (hiddenByFilter) setReviewFilter('all');
      }
      const rowNode = reviewRowRefs.current.get(id);
      rowNode?.scrollIntoView?.({ block: 'nearest' });
      if (options?.focusEditor && rowNode) {
        pendingLocateSegmentRef.current = undefined;
        rowNode.querySelector<HTMLTextAreaElement>('textarea')?.focus();
      }
    }
    if (cue) {
      selectSubtitleCue(cue.id);
      subtitleCueRefs.current.get(cue.id)?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  function stopTakePreview() {
    takePreviewRequest.current++;
    setTakePreview(undefined);
  }

  function segmentPreviewSeekTime(segment: typeof reviewSegments[number]): number {
    if (auditionVoice) {
      const shortCue = segment.adopted?.shortCues?.find(sc => sc.text.trim().length > 0);
      return (shortCue?.startMs ?? segment.adopted?.actualStartMs ?? segment.startMs) / 1000;
    }
    return segment.startMs / 1000;
  }

  function findVisibleSubtitleTime(cues: readonly SubtitleCue[], currentTime: number): number | undefined {
    if (!cues.length) return undefined;
    const ranges = cues.flatMap(cue => {
      const start = subtitleTimestampSeconds(cue.start);
      const end = subtitleTimestampSeconds(cue.end);
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? [{ cue, start, end }] : [];
    });
    if (!ranges.length) return undefined;
    if (ranges.some(({ start, end }) => start <= currentTime && currentTime < end)) return undefined;
    if (selectedReviewSegment) {
      const segTime = segmentPreviewSeekTime(selectedReviewSegment);
      if (ranges.some(({ start, end }) => start <= segTime && segTime < end)) return segTime;
    }
    if (selectedCueId !== undefined) {
      const selectedRange = ranges.find(({ cue }) => cue.id === selectedCueId);
      if (selectedRange) return selectedRange.start;
    }
    const upcoming = ranges.find(({ start }) => start >= currentTime);
    return (upcoming ?? ranges[0])?.start;
  }

  function ensureVisibleSubtitleTime(cues: readonly SubtitleCue[] = previewCues) {
    if (subtitlePlaying) return;
    const nextTime = findVisibleSubtitleTime(cues, playbackPositionRef.current);
    if (nextTime !== undefined) seekSubtitle(nextTime, true);
  }

  function seekSubtitle(time: number, keepTake = false, preserveClipRange = false) {
    if (!Number.isFinite(time)) return;
    if (!keepTake) stopTakePreview();
    if (!preserveClipRange && segmentPlaybackRangeRef.current
      && (time < segmentPlaybackRangeRef.current.start - 0.25 || time > segmentPlaybackRangeRef.current.end + 0.25)) {
      clearSegmentClipPlayback();
    }
    playbackPositionRef.current = time;
    if (pendingPlaybackPositionRef.current !== undefined) pendingPlaybackPositionRef.current = time;
    if (subtitleVideoRef.current !== null) subtitleVideoRef.current.currentTime = Math.min(time, subtitleDuration || time);
    syncVoiceTime(time, true);
    setSubtitlePlaybackTime(time);
  }

  const autoPositionDubbedMode = auditionVoice && timelineDubbing.segments.length > 0 ? 'dubbed' : 'base';
  useEffect(() => {
    if (!showLiveSubtitles || effectiveCaptionMode === 'none' || !activeSubtitleVideo?.src || subtitlePlaying
      || props.initialEditorContext?.time !== undefined || !previewCues.length) {
      return;
    }
    const key = `${props.version}:${activeSubtitleVariant}:${autoPositionDubbedMode}`;
    if (autoPositionedKeyRef.current === key) return;
    autoPositionedKeyRef.current = key;
    if (playbackPositionRef.current !== 0 && playbackPositionRef.current !== lastAutoPositionedTimeRef.current) return;
    const nextTime = findVisibleSubtitleTime(previewCues, playbackPositionRef.current);
    if (nextTime !== undefined) {
      lastAutoPositionedTimeRef.current = nextTime;
      seekSubtitle(nextTime, true);
    }
  }, [showLiveSubtitles, effectiveCaptionMode, activeSubtitleVideo?.src, subtitlePlaying, props.initialEditorContext?.time,
    props.version, activeSubtitleVariant, autoPositionDubbedMode, previewCues]);

  const previousSubtitleEmbedModeRef = useRef(props.editorSettings?.subtitleEmbedMode);
  useEffect(() => {
    const previous = previousSubtitleEmbedModeRef.current;
    const current = props.editorSettings?.subtitleEmbedMode;
    previousSubtitleEmbedModeRef.current = current;
    if (previous === undefined || current === undefined || previous === current) return;
    setGeneratedPreviewId(null);
    if (current === 'target' || current === 'bilingual') {
      ensureVisibleSubtitleTime();
    }
  }, [props.editorSettings?.subtitleEmbedMode]);

  function playSegmentContext(segment: typeof reviewSegments[number]) {
    if (!activeSubtitleVideo?.src) return;
    if (subtitlePlaying && segmentClipPlayingId === segment.id) {
      clearSegmentClipPlayback();
      subtitleVideoRef.current?.pause();
      return;
    }
    stopTakePreview();
    if (voicePreviewSrc) {
      setVoicePlaybackFailed(false);
      setAuditionVoice(true);
    }
    const start = Math.max(0, segment.startMs / 1000 - 0.4);
    const rawEnd = segment.endMs / 1000 + 0.6;
    const end = subtitleDuration > 0 ? Math.min(subtitleDuration, rawEnd) : rawEnd;
    const switchingSource = generatedPreview !== undefined;
    if (switchingSource) setGeneratedPreviewId(null);
    setReviewSelection(segment.id);
    segmentPlaybackRangeRef.current = { segmentId: segment.id, start, end };
    setSegmentClipPlayingId(segment.id);
    seekSubtitle(start, false, true);
    if (switchingSource) {
      pendingSegmentAutoPlayRef.current = true;
      return;
    }
    const video = subtitleVideoRef.current;
    if (video) {
      void video.play().catch(() => {
        clearSegmentClipPlayback();
        setSubtitlePlaying(false);
      });
    }
  }

  function stepAttentionSegment(direction: 1 | -1) {
    const pool = reviewFilter === 'pending'
      ? pendingReviewRows
      : reviewFilter === 'fast'
        ? fastReviewRows
        : attentionReviewRows;
    if (!pool.length) return;
    const currentId = activeReviewSegment?.id ?? selectedReviewSegment?.id;
    const currentIndex = pool.findIndex(row => row.segment.id === currentId);
    const nextRow = currentIndex === -1
      ? (direction === 1 ? (pool.find(row => row.needsAction) ?? pool[0]!) : pool.at(-1)!)
      : pool[(currentIndex + direction + pool.length) % pool.length]!;
    selectDubbingSegment(nextRow.segment.id, { reveal: true });
    seekSubtitle(segmentPreviewSeekTime(nextRow.segment));
  }

  function syncVoiceTime(time: number, force = false) {
    const audio = subtitleAudioRef.current;
    if (audio && (force || auditionVoice) && Math.abs(audio.currentTime - time) > .25) {
      audio.currentTime = Math.min(time, Number.isFinite(audio.duration) ? audio.duration : time);
    }
  }

  function updatePlaybackTime(video: HTMLVideoElement, seeked = false) {
    // Source changes briefly report zero before the saved position can be restored.
    if (pendingPlaybackPositionRef.current !== undefined) return;
    const range = segmentPlaybackRangeRef.current;
    if (range && !seeked && video.currentTime >= range.end - 0.02) {
      clearSegmentClipPlayback();
      video.pause();
      const capped = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(range.end, video.duration) : range.end;
      video.currentTime = capped;
      setSubtitlePlaybackTime(capped);
      syncVoiceTime(capped, true);
      return;
    }
    if (range && seeked && (video.currentTime < range.start - 0.25 || video.currentTime > range.end + 0.25)) {
      clearSegmentClipPlayback();
    }
    setSubtitlePlaybackTime(video.currentTime);
    syncVoiceTime(video.currentTime, seeked);
  }

  function replaceCues(cues: SubtitleCue[]) {
    if (!activeSubtitleOutput || editReadOnly || !props.onSubtitleCuesChange || sameSubtitleCues(activeSubtitleOutput.cues, cues)) return;
    setGeneratedPreviewId(null);
    const entry = history.current.get(historyKey) ?? { past: [], future: [] };
    entry.past = [...entry.past.slice(-59), activeSubtitleOutput.cues];
    entry.future = [];
    history.current.set(historyKey, entry);
    setHistoryRevision(value => value + 1);
    props.onSubtitleCuesChange(activeSubtitleOutput.variant, cues);
  }

  function editText(cue: SubtitleCue, text: string, field: 'text' | 'sourceText' = 'text') {
    if (!activeSubtitleOutput || editReadOnly) return;
    setGeneratedPreviewId(null);
    if (props.onSubtitleCuesChange) replaceCues(activeSubtitleOutput.cues.map(item => item.id === cue.id ? { ...item, [field]: text } : item));
    else if (field === 'sourceText') props.onSubtitleChange(activeSubtitleOutput.variant, cue.id, text, field);
    else props.onSubtitleChange(activeSubtitleOutput.variant, cue.id, text);
  }

  function travelHistory(direction: 'past' | 'future') {
    if (!activeSubtitleOutput || editReadOnly || !props.onSubtitleCuesChange) return;
    setGeneratedPreviewId(null);
    const entry = history.current.get(historyKey);
    const next = entry?.[direction].pop();
    if (!next || !entry) return;
    entry[direction === 'past' ? 'future' : 'past'].push(activeSubtitleOutput.cues);
    setHistoryRevision(value => value + 1);
    props.onSubtitleCuesChange(activeSubtitleOutput.variant, next);
  }

  function closeFind() {
    setFindOpen(false);
    findButtonRef.current?.focus();
  }

  const workbenchOutputAction = props.workbench && !props.subtitleOnly && editorPanel !== 'language';
  const enablingDubbing = editorPanel === 'voice' && !props.dubbing && (!reviewLayout || props.voiceGenerationPending !== false);
  const inlineVoiceGeneration = Boolean(
    reviewLayout && editorPanel === 'voice'
    && (enablingDubbing || props.voiceGenerationPending || (props.dubbing && !props.hasVoiceArtifact && !reviewed))
  );
  const outputActionLabel = enablingDubbing
    ? props.compositionReview ? l('生成配音', 'Generate dubbing', 'Skapa dubbning') : l('配音并合成视频', 'Dub and compose video')
    : props.generationLabel ?? (props.videoOutputs.length ? l('重新合成视频', 'Recompose video') : l('合成视频', 'Compose video'));
  const outputActionDisabled = props.outputDisabled || props.subtitleSavePending || props.editorSettings?.disabled
    || (props.subtitleAutosave && hasSubtitleDrafts) || (workbenchOutputAction && props.outputUpToDate && !enablingDubbing)
    || (!enablingDubbing && props.requiresReviewedTakes && (!props.timelineDubbing?.onRender || props.timelineDubbing.disabled
      || timelineDubbing.loading || timelineDubbing.busy || !adoptedTrackKey || loadedTrackKey !== adoptedTrackKey
      || timelineDubbing.segments.some(segment => segment.candidate)
      || reviewRows.some(row => row.text !== row.baseline || row.overrunBlocked)));
  function requestWorkbenchOutput() {
    if (props.requiresReviewedTakes && !enablingDubbing) {
      void timelineDubbing.execute(async options => options.onRender?.(timelineDubbing.segments.map(segment => segment.adopted!.id)));
      return;
    }
    setQuickVoiceSetup(false);
    const requestingVoice = props.compositionReview
      ? Boolean(enablingDubbing || props.voiceGenerationPending)
      : editorPanel === 'voice';
    props.onRequestOutput?.(requestingVoice ? 'voice' : 'video');
  }
  const missingDubbingRows = reviewRows.filter(row => !row.take);
  const candidateDubbingRows = reviewRows.filter(row => Boolean(row.segment.candidate));
  const overrunDubbingRows = reviewRows.filter(row => row.overrunBlocked);
  const draftDubbingRows = reviewRows.filter(row => row.changed);
  const blockingReviewIssue = !enablingDubbing && props.requiresReviewedTakes && inlineDubbing
    && !timelineDubbing.loading && !timelineDubbing.busy && !props.outputDisabled && !props.subtitleSavePending
    && !props.editorSettings?.disabled && !(props.subtitleAutosave && hasSubtitleDrafts)
    ? missingDubbingRows.length > 0
      ? {
          segment: missingDubbingRows[0]!.segment,
          reason: l(
            `${missingDubbingRows.length} 段缺少配音`,
            `${missingDubbingRows.length} segments missing dubbing`,
            `${missingDubbingRows.length} klipp saknar dubbning`
          )
        }
      : candidateDubbingRows.length > 0
        ? {
            segment: candidateDubbingRows[0]!.segment,
            reason: l(
              `${candidateDubbingRows.length} 段候选配音待确认`,
              `${candidateDubbingRows.length} candidate takes need review`,
              `${candidateDubbingRows.length} kandidater väntar på granskning`
            )
          }
        : overrunDubbingRows.length > 0
          ? {
              segment: overrunDubbingRows[0]!.segment,
              reason: l(
                `${overrunDubbingRows.length} 段配音超出 1.10x 倍速上限`,
                `${overrunDubbingRows.length} segments exceed the 1.10x speed limit`,
                `${overrunDubbingRows.length} klipp överskrider maxgränsen på 1,10x`
              )
            }
          : draftDubbingRows.length > 0
          ? {
              segment: draftDubbingRows[0]!.segment,
              reason: l(
                `${draftDubbingRows.length} 段台词修改未更新配音`,
                `${draftDubbingRows.length} edited lines need dubbing update`,
                `${draftDubbingRows.length} ändrade repliker behöver uppdateras`
              )
            }
          : undefined
    : undefined;
  const trackPreparingNotice = !enablingDubbing && props.requiresReviewedTakes && !blockingReviewIssue
    && !timelineDubbing.loading && !timelineDubbing.busy && Boolean(adoptedTrackKey)
    && loadedTrackKey !== adoptedTrackKey && !trackError
    ? l('正在准备配音音轨…', 'Preparing dubbing track…', 'Förbereder dubbningsspår…')
    : undefined;
  const regenerationControls = (props.hasPendingChanges || props.regenerationPending || workbenchOutputAction) ? (
    <div className="video-result-regenerate" data-confirming={props.regenerationPending}
      role={props.regenerationPending ? 'group' : 'region'}
      aria-label={props.regenerationPending ? l('确认生成新版本', 'Confirm new version') : l('生成新版本', 'Generate new version')}>
      {props.configurationAction}
      {!props.regenerationPending && blockingReviewIssue ? (
        <div className="video-result-blocking-notice" role="status">
          <span>{blockingReviewIssue.reason}</span>
          <button type="button" className="video-result-locate-issue" onClick={() => {
            selectDubbingSegment(blockingReviewIssue.segment.id, { reveal: true, focusEditor: true });
            seekSubtitle(segmentPreviewSeekTime(blockingReviewIssue.segment));
          }}>{l('定位问题', 'Locate issue', 'Hitta problem')}</button>
        </div>
      ) : !props.regenerationPending && trackPreparingNotice ? (
        <span className="video-result-blocking-notice" role="status">{trackPreparingNotice}</span>
      ) : null}
      {props.regenerationPending ? <>
        <span className={props.immersive ? 'subtitle-editor-regenerate-summary' : 'app-visually-hidden'}>
          {props.workbench ? props.generationSummary : l(`将更新${props.affectedArtifacts.join('、')}，V${props.version} 的全部产出会保留`,
            `Will update ${props.affectedArtifacts.join(', ')}. All V${props.version} outputs will be preserved`)}
        </span>
        <div className="video-result-regenerate-actions">
          <button type="button" onClick={props.onCancelRegenerate}>{l('取消', 'Cancel')}</button>
          <button type="button" disabled={props.outputDisabled || props.subtitleSavePending || props.editorSettings?.disabled || (props.subtitleAutosave && hasSubtitleDrafts)} onClick={props.onConfirmRegenerate}>{props.workbench
            ? l(`确认${props.generationLabel ?? '生成'}`, `Confirm: ${props.generationLabel ?? 'Generate'}`)
            : l(`确认生成 V${props.nextVersion}`, `Confirm and generate V${props.nextVersion}`)}</button>
        </div>
    </> : <>
      {props.workbench && !props.regenerationPending && !blockingReviewIssue && !trackPreparingNotice && props.outputActionDetail && !settingsOpen ? (
        <small className="video-result-action-detail">{props.outputActionDetail}</small>
      ) : null}
      <button type="button" disabled={outputActionDisabled}
        onClick={() => workbenchOutputAction ? requestWorkbenchOutput() : props.onRequestRegenerate()}>
        {props.outputBusyLabel ?? (props.workbench ? workbenchOutputAction ? outputActionLabel : props.generationLabel
          : props.subtitleDirty ? l(`保存并生成 V${props.nextVersion}`, `Save and generate V${props.nextVersion}`) : l(`生成 V${props.nextVersion}`, `Generate V${props.nextVersion}`))}
      </button>
    </>}
    </div>
  ) : null;

  const editingAction = !props.immersive && activeSubtitleOutput && props.onImmersiveChange ? (
    <div className="video-result-pane-actions">
      <button ref={immersiveButtonRef} type="button" onClick={() => props.onImmersiveChange?.(true)}>
        <Maximize2 size={15} aria-hidden="true" />{props.workbench ? l('返回工作区', 'Back to workspace') : l('深度编辑', 'Advanced editing')}
      </button>
    </div>
  ) : null;

  const previewSegmentTarget = selectedReviewSegment ?? activeReviewSegment;
  const isSegmentContextPlaying = Boolean(
    subtitlePlaying && previewSegmentTarget && segmentClipPlayingId === previewSegmentTarget.id
  );
  const previewFormatControl = props.immersive && props.editorSettings?.onPreviewFormatChange ? (
    <div className="subtitle-preview-control" role="group" aria-label={l('预览画幅', 'Preview format', 'Förhandsgranskningsformat')}>
      <span>{l('画幅', 'Format', 'Format')}</span>
      <div className="creator-tool-segmented">
        {([
          ['horizontal', l('横屏 16:9', 'Horizontal 16:9', 'Liggande 16:9')],
          ['vertical', l('竖屏 9:16', 'Vertical 9:16', 'Stående 9:16')]
        ] as const).map(([variant, label]) => (
          <button type="button" key={variant}
            aria-pressed={(props.editorSettings?.previewFormat ?? 'horizontal') === variant}
            onClick={() => {
              setGeneratedPreviewId(null);
              props.editorSettings?.onPreviewFormatChange?.(variant);
            }}>{label}</button>
        ))}
      </div>
    </div>
  ) : null;
  const subtitlePreviewSelectors = (props.compositionReview && showLiveSubtitles && activeSubtitleVideo?.src) || previewFormatControl ? <div className="subtitle-preview-selectors">
        {props.compositionReview && showLiveSubtitles && activeSubtitleVideo?.src ? <>
          {props.immersive ? <div className="subtitle-preview-control" role="group" aria-label={l('音轨', 'Audio', 'Ljudspår')}>
            <span>{l('音轨', 'Audio', 'Ljudspår')}</span>
            <div className="creator-tool-segmented">
              <button type="button" aria-pressed={!auditionVoice || !voicePreviewSrc} onClick={() => setAuditionVoice(false)}>{l('原声', 'Source', 'Originalljud')}</button>
              {!voicePreviewSrc && !props.hasVoiceArtifact && !props.timelineDubbing && props.editorSettings?.voice !== undefined ? (
                <button
                  type="button"
                  className="subtitle-preview-add-dubbing"
                  disabled={props.editorSettings.disabled}
                  title={l('添加配音', 'Add dubbing', 'Lägg till dubbning')}
                  onClick={openVoiceSetup}
                >
                  <Plus size={12} aria-hidden="true" />{l('配音', 'Dubbing', 'Dubbning')}
                </button>
              ) : (
                <button type="button" aria-pressed={auditionVoice && Boolean(voicePreviewSrc)} disabled={!voicePreviewSrc}
                  onClick={() => { setVoicePlaybackFailed(false); setAuditionVoice(true); }}>{l('配音', 'Dubbing', 'Dubbning')}</button>
              )}
            </div>
          </div> : null}
          <div className="subtitle-preview-control" role="group" aria-label={l('字幕', 'Subtitles', 'Undertexter')}>
            <span>{l('字幕', 'Subtitles', 'Undertexter')}</span>
            <div className="creator-tool-segmented">
              {([
                ['source', l('原文', 'Original text', 'Original')],
                ['target', l('译文', 'Translation', 'Översättning')],
                ['bilingual', l('双语', 'Bilingual subtitles', 'Tvåspråkig')],
                ['none', l('无字幕', 'No subtitles', 'Inga undertexter')]
              ] as const).map(([mode, label]) => <button type="button" key={mode}
                aria-pressed={mode === effectiveCaptionMode}
                disabled={((mode === 'source' || mode === 'bilingual') && !hasOriginalCaptions) || (mode === 'none' && props.editorSettings?.canDisableSubtitles === false)}
                title={mode === 'none' && props.editorSettings?.canDisableSubtitles === false
                  ? l('添加配音后可导出无字幕成片', 'Available when dubbing is enabled', 'Tillgängligt när dubbning är aktiverat')
                  : undefined}
                onClick={() => {
                  setGeneratedPreviewId(null);
                  if (mode === 'source') {
                    setCaptionModeOverride('source');
                    ensureVisibleSubtitleTime(previewCues.filter(cue => Boolean(cue.sourceText)));
                    return;
                  }
                  setCaptionModeOverride(undefined);
                  if (props.editorSettings?.onSubtitleEmbedModeChange) {
                    props.editorSettings.onSubtitleEmbedModeChange(mode);
                  } else {
                    setCaptionModeOverride(mode);
                  }
                  if (mode !== 'none') {
                    ensureVisibleSubtitleTime(previewCues);
                  }
                }}>{label}</button>)}
            </div>
          </div>
        </> : null}
        {previewFormatControl}
        {inlineDubbing && previewSegmentTarget && activeSubtitleVideo?.src ? (
          <div className="subtitle-preview-control">
            <button type="button" className="subtitle-preview-segment-play" aria-pressed={isSegmentContextPlaying}
              onClick={() => playSegmentContext(previewSegmentTarget)}>
              {isSegmentContextPlaying ? <Square size={12} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              {isSegmentContextPlaying
                ? l('停止本段', 'Stop segment', 'Stoppa klipp')
                : l('播放当前段', 'Play segment', 'Spela klipp')}
            </button>
          </div>
        ) : null}
      </div> : null;
  const subtitlePlayerFrame = activeSubtitleOutput ? (
      <div
        ref={subtitleFrameRef}
        className="video-result-player-frame"
        data-ratio={previewTitleCard ? '4:3' : videoPreviewVariant === 'vertical' ? '9:16' : '16:9'}
        style={{ '--video-preview-ratio': `${subtitlePreviewSize.width} / ${subtitlePreviewSize.height}`, '--video-preview-aspect': subtitlePreviewSize.width / subtitlePreviewSize.height } as CSSProperties}
        data-preview-empty={activeSubtitleVideo?.src === undefined || undefined}
      >
        {activeSubtitleVideo?.src !== undefined ? (
          <div className="video-result-preview-composition">
            <video
              className="video-result-player"
              style={sourcePreviewStyle}
              key={`${props.version}-${activeSubtitleVariant}`}
              ref={subtitleVideoRef}
              src={activeSubtitleVideo.src}
              controls
              controlsList="nofullscreen"
              disablePictureInPicture
              playsInline
              preload="metadata"
              onLoadedMetadata={event => {
                const video = event.currentTarget;
                const duration = Number.isFinite(video.duration) ? video.duration : 0;
                const time = pendingPlaybackPositionRef.current ?? playbackPositionRef.current;
                video.currentTime = Math.min(time, duration || time);
                pendingPlaybackPositionRef.current = undefined;
                setSubtitlePlaybackTime(video.currentTime);
                setSubtitleDuration(duration);
                setSubtitleVideoSize({ width: video.videoWidth || 16, height: video.videoHeight || 9 });
                if (pendingSegmentAutoPlayRef.current) {
                  pendingSegmentAutoPlayRef.current = false;
                  if (segmentPlaybackRangeRef.current && duration > 0) {
                    segmentPlaybackRangeRef.current.end = Math.min(duration, segmentPlaybackRangeRef.current.end);
                  }
                  void video.play().catch(() => {
                    clearSegmentClipPlayback();
                    setSubtitlePlaying(false);
                  });
                }
              }}
              onDurationChange={event => setSubtitleDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
              onPlay={() => { stopTakePreview(); setSubtitlePlaying(true); }}
              onPause={() => {
                setSubtitlePlaying(false);
                if (!pendingSegmentAutoPlayRef.current) clearSegmentClipPlayback();
              }}
              onEnded={() => {
                setSubtitlePlaying(false);
                clearSegmentClipPlayback();
              }}
              onRateChange={event => { if (subtitleAudioRef.current) subtitleAudioRef.current.playbackRate = event.currentTarget.playbackRate; }}
              onSeeked={event => updatePlaybackTime(event.currentTarget, true)}
              onTimeUpdate={event => updatePlaybackTime(event.currentTarget)}
              aria-label={l(
                `${subtitleVariantLabel(videoPreviewVariant ?? activeSubtitleOutput.variant, l)}视频预览`,
                `${subtitleVariantLabel(videoPreviewVariant ?? activeSubtitleOutput.variant, l)} video preview`
              )}
            />
            {showLiveSubtitles && (previewTitleCard || effectiveCaptionMode !== 'none') && props.renderSubtitlePreview ? <div className="subtitle-editor-styled-overlay" key={`${props.version}-${activeSubtitleVariant}-${activeSubtitleVideo.src}-${Boolean(previewTitleCard)}`}>
              {props.renderSubtitlePreview(effectiveCaptionMode === 'none' ? [] : captionCues, subtitlePreviewSize.width, subtitlePreviewSize.height, subtitleVideoRef,
                videoPreviewVariant ?? activeSubtitleOutput.variant, effectiveCaptionMode, ...(previewTitleCard ? [previewTitleCard] as const : []))}
            </div> : showLiveSubtitles && effectiveCaptionMode !== 'none' && activeSubtitleCues.length > 0 ? (
              <div className="video-result-subtitle-overlay" aria-hidden="true">
                {activeSubtitleCues.map(cue => (
                  <span key={cue.id}>
                    {effectiveCaptionMode === 'source' ? cue.sourceText : effectiveCaptionMode === 'target' ? cue.text
                      : subtitleCueDisplayText(cue, activeSubtitleOutput.translationPosition)}
                  </span>
                ))}
              </div>
            ) : null}
            {draftVideoPreview && videoPreviewVariant === 'vertical' && !props.renderSubtitlePreview ? props.editorSettings?.previewTitles : null}
          </div>
        ) : (
          <div className="video-result-player-status" role="status">
            {props.onPrepareSourceVideo !== undefined && !generatedPreview && !activeSubtitleVideo?.previewLoading ? (
              <div className="video-result-preview-empty">
                <strong>{l('字幕已翻译完成', 'Subtitle translation is complete')}</strong>
                <p>{props.previewPreparation?.pending
                  ? l('原视频下载中，字幕可以继续编辑。', 'Downloading the source video. You can continue editing subtitles.')
                  : props.previewPreparation?.error ?? (activeSubtitleVideo?.previewError
                    ? l('视频预览加载失败，请检查诊断信息后重试。', 'Video preview failed to load. Check the diagnostics and retry.', 'Det gick inte att läsa in videoförhandsvisningen. Kontrollera diagnostiken och försök igen.') : undefined)
                    ?? (props.workbench ? l('字幕可直接编辑和下载。加载原视频后，可以边播放边校对字幕。', 'Edit and download your subtitles now. Load the source video to review them during playback.')
                      : l('为节省下载时间，尚未下载原视频。下载后可同步播放和校对字幕，不影响字幕编辑与下载。', 'The source video has not been downloaded to save time. Download it to play and review subtitles in sync. Subtitle editing and export remain available.'))}</p>
                {props.previewPreparation?.pending ? props.previewPreparation.progress : null}
                {!props.previewPreparation?.pending ? <OriginalErrorDetails detail={props.previewPreparation?.errorDetail ?? activeSubtitleVideo?.previewError} /> : null}
                <button className="video-translation-secondary-action" type="button"
                  disabled={props.previewPreparation?.pending || props.previewPreparation?.blocked}
                  onClick={props.onPrepareSourceVideo}>
                  <Download size={15} aria-hidden="true" />
                  {props.previewPreparation?.pending ? l('正在准备…', 'Preparing…')
                    : props.previewPreparation?.error || activeSubtitleVideo?.previewError
                      ? l('重试下载原视频', 'Retry source video download')
                      : props.workbench ? l('下载原视频并预览', 'Download source video and preview') : l('下载原视频并预览', 'Download source video and preview')}
                </button>
                {props.previewPreparation?.blocked && !props.previewPreparation.pending
                  ? <small>{l('请等待当前任务结束后再准备预览视频', 'Wait for the current task to finish before preparing the preview')}</small> : null}
              </div>
            ) : (
              <>
                {activeSubtitleVideo?.previewLoading
                  ? l('正在加载视频...', 'Loading video...')
                  : activeSubtitleVideo?.previewError
                    ?? (generatedPreview ? l('成片预览暂时不可用，可直接下载文件。', 'Video preview is unavailable. You can still download the file.')
                      : l('当前版本没有可用于字幕同步预览的视频。', 'This version has no video available for synchronized subtitle preview.'))}
              </>
            )}
          </div>
        )}
        {activeSubtitleVideo?.src && document.fullscreenEnabled ? <button className="video-result-composition-fullscreen" type="button"
          title={l('全屏预览', 'Fullscreen preview')} aria-label={l('全屏预览', 'Fullscreen preview')}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void subtitleFrameRef.current?.requestFullscreen();
          }}><Maximize2 size={16} aria-hidden="true" /></button> : null}
      </div>
  ) : null;
  const showAddDubbingCta = !props.hasVoiceArtifact && !reviewed && (!props.dubbing || quickVoiceSetup);
  const overflowEditorPanels = editorPanels.filter(panel => panel !== 'style' && panel !== 'voice');
  const interactReviewSettings = () => {
    setGeneratedPreviewId(null);
    if (editorPanel === 'style' && effectiveCaptionMode !== 'none' && playbackPositionRef.current === 0) {
      ensureVisibleSubtitleTime();
    }
  };
  const previewSettings = reviewLayout ? <header className="subtitle-review-pane-heading">
    <h3>{l('视频预览', 'Video preview', 'Videoförhandsvisning')}</h3>
    <div className="subtitle-review-list-actions">
      {props.editorSettings?.style !== undefined ? <button type="button" aria-expanded={editorPanel === 'style'}
        aria-controls={editorPanel === 'style' ? 'subtitle-review-settings' : undefined}
        onClick={() => editorPanel === 'style' ? closeReviewEditorSettings() : openEditorSettings('style')}>
        <Settings2 size={15} aria-hidden="true" />{l('字幕样式', 'Subtitle style', 'Undertextstil')}
      </button> : null}
      {props.editorSettings?.voice !== undefined ? <button type="button"
        className={showAddDubbingCta ? 'subtitle-review-add-dubbing' : undefined}
        aria-expanded={editorPanel === 'voice'}
        aria-controls={editorPanel === 'voice' ? 'subtitle-review-settings' : undefined}
        onClick={() => editorPanel === 'voice' ? closeReviewEditorSettings() : openVoiceSetup()}>
        <Mic2 size={15} aria-hidden="true" />
        {showAddDubbingCta
          ? l('添加配音', 'Add dubbing', 'Lägg till dubbning')
          : l('配音', 'Dubbing', 'Dubbning')}
      </button> : null}
      {overflowEditorPanels.length > 0 ? <details className="subtitle-download-menu subtitle-review-settings-menu">
        <summary aria-label={l('项目设置', 'Settings', 'Projektinställningar')}
          title={l('项目设置', 'Settings', 'Projektinställningar')}><Ellipsis size={16} aria-hidden="true" /></summary>
        <div>{overflowEditorPanels.map(panel => <button type="button" key={panel}
          onClick={event => {
            const menu = event.currentTarget.closest('details');
            menu?.removeAttribute('open');
            menu?.querySelector('summary')?.focus();
            openEditorSettings(panel);
          }}>{editorPanelLabel(panel)}</button>)}</div>
      </details> : null}
    </div>
  </header> : null;
  function renderVideoPreview() {
    return activeSubtitleOutput && !props.subtitleOnly ? (
    <section className={props.activeTab === 'video' ? 'video-result-output-column' : 'video-result-subtitle-video'} aria-label={l('同步视频预览', 'Synchronized video preview')}>
      {previewSettings}
      {props.immersive && voicePreviewSrc ? <audio ref={subtitleAudioRef} src={voicePreviewSrc} preload="metadata" hidden
        onLoadedMetadata={() => syncVoiceTime(subtitlePlaybackTime, true)}
        onError={event => {
          if (!voicePreviewSrc || event.currentTarget.getAttribute('src') !== voicePreviewSrc) return;
          setVoicePlaybackFailed(true);
          setAuditionVoice(false);
        }} /> : null}
      {subtitlePreviewSelectors}
      {reviewLayout ? <div className="subtitle-review-preview-body">
        <div className="subtitle-review-player-fit">{subtitlePlayerFrame}</div>
        {editorPanel && props.editorSettings ? <div id="subtitle-review-settings"
          className="subtitle-editor-settings-body subtitle-review-settings" key={editorPanel}>
          <header>
            <h4>{editorPanelLabel(editorPanel)}</h4>
            <button type="button" onClick={closeReviewEditorSettings} aria-label={l('关闭设置', 'Close settings', 'Stäng inställningar')}>
              <X size={15} aria-hidden="true" />
            </button>
          </header>
          <fieldset
            disabled={props.editorSettings.disabled}
            aria-label={editorPanelLabel(editorPanel)}
            onClickCapture={interactReviewSettings}
            onChangeCapture={interactReviewSettings}
            onInputCapture={interactReviewSettings}
          >
            {props.editorSettings[editorPanel]}
          </fieldset>
          {voiceSettingsStatus}
          {inlineVoiceGeneration && regenerationControls ? (
            <div className="subtitle-review-voice-cta">{regenerationControls}</div>
          ) : null}
        </div> : null}
      </div> : subtitlePlayerFrame}
      {canSwitchVideoPreview ? <div className="creator-tool-segmented video-result-preview-modes" role="group" aria-label={l('视频预览模式', 'Video preview mode')}>
        <button type="button" aria-pressed={generatedPreview !== undefined} onClick={() => {
          if (requestedVideo) setGeneratedPreviewId(requestedVideo.artifactId);
        }}>
          {l('已生成成片', 'Rendered video')}
        </button>
        <button type="button" aria-pressed={generatedPreview === undefined} onClick={() => {
          setGeneratedPreviewId(null);
          if (effectiveCaptionMode !== 'none' && playbackPositionRef.current === 0) {
            ensureVisibleSubtitleTime();
          }
        }}>
          {l('当前样式', 'Current style')}
        </button>
      </div> : generatedPreview ? <small>{l('成片预览', 'Completed video preview')} · V{props.version}</small> : activeSubtitleVideo?.source ? (
        <small>{l('当前使用原视频同步预览', 'Using the source video for synchronized preview')}</small>
      ) : props.immersive && showLiveSubtitles ? (
        <small>{l('当前样式', 'Current style')} · V{props.version}</small>
      ) : null}
      {reviewLayout ? <div className="subtitle-review-preview-footer">{trackRetryAction}{dubbingPanel}</div> : null}
    </section>
    ) : null;
  }

  const findAction = activeSubtitleOutput ? <button ref={findButtonRef} type="button" aria-label={l('查找与替换', 'Find and replace', 'Sök och ersätt')}
    title={l('查找与替换', 'Find and replace', 'Sök och ersätt')} aria-expanded={findOpen} aria-controls="subtitle-editor-find-panel"
    aria-keyshortcuts={props.immersive ? 'Control+f Meta+f Control+h' : undefined}
    onClick={() => findOpen ? closeFind() : setFindOpen(true)}><Search size={16} aria-hidden="true" /></button> : null;
  const historyActions = <div className="subtitle-editor-history">
    <button type="button" aria-label={l('撤销', 'Undo')} title={l('撤销', 'Undo')} disabled={editReadOnly || !currentHistory?.past.length} onClick={() => travelHistory('past')}><Undo2 size={16} /></button>
    <button type="button" aria-label={l('重做', 'Redo')} title={l('重做', 'Redo')} disabled={editReadOnly || !currentHistory?.future.length} onClick={() => travelHistory('future')}><Redo2 size={16} /></button>
  </div>;
  const findPanel = findOpen && activeSubtitleOutput && props.activeTab === 'subtitles' ? <div ref={findPanelRef}
    id="subtitle-editor-find-panel" className={reviewLayout ? 'subtitle-review-find' : 'subtitle-editor-find-anchor'}>
    <SubtitleFindReplace key={`${historyKey}:${inlineDubbing}`} cues={inlineDubbing ? reviewSearchCues : activeSubtitleOutput.cues}
      textLabel={inlineDubbing ? l('台词', 'Dialogue', 'Replik') : undefined}
      canReplace={inlineDubbing ? match => match.field === 'text' : undefined}
      readOnly={inlineDubbing ? Boolean(props.timelineDubbing?.disabled || timelineDubbing.busy) : editReadOnly || !props.onSubtitleCuesChange}
      onChange={cues => {
        if (!inlineDubbing) { replaceCues(cues); return; }
        setDialogueDrafts(previous => {
          const next = { ...previous };
          cues.forEach((cue, index) => {
            const row = reviewRows[index];
            if (row && cue.text !== row.text) next[row.segment.id] = cue.text;
          });
          return next;
        });
      }} onClose={closeFind} onLocate={match => {
        if (!match) return;
        if (inlineDubbing) {
          const row = reviewRows[match.cueIndex];
          if (!row) return;
          selectDubbingSegment(row.segment.id, { reveal: true });
          seekSubtitle(segmentPreviewSeekTime(row.segment));
          const selectRange = () => reviewRowRefs.current.get(row.segment.id)?.querySelector('textarea')?.setSelectionRange(match.start, match.end);
          if (match.field === 'text') {
            if (reviewRowRefs.current.has(row.segment.id)) selectRange();
            else window.setTimeout(selectRange, 0);
          }
          return;
        }
        const cue = activeSubtitleOutput.cues[match.cueIndex];
        if (!cue) return;
        subtitleVideoRef.current?.pause();
        seekToSubtitleCue(cue);
        const row = subtitleCueRefs.current.get(cue.id);
        row?.scrollIntoView?.({ block: 'nearest' });
        const group = subtitleCueGroups.find(items => items.some(item => item.cue.id === cue.id));
        const cueIndex = group?.findIndex(item => item.cue.id === cue.id) ?? 0;
        const pair = row?.querySelectorAll('.video-subtitle-cue-pair')[cueIndex];
        pair?.querySelector<HTMLTextAreaElement>(`textarea[data-subtitle-field="${match.field}"]`)?.setSelectionRange(match.start, match.end);
      }} />
  </div> : null;
  const dubbingPanel = props.timelineDubbing && activeSubtitleOutput && activeSubtitleVariant === 'horizontal'
    && (reviewLayout || dubbingVisible || (reviewed && timelineDubbing.error)) ? <TimelineDubbingPanel
      options={props.timelineDubbing} controller={timelineDubbing}
      segment={reviewLayout ? undefined : selectedDubbingSegment} cues={activeSubtitleOutput.cues}
      onPreviewTrack={url => { setGeneratedPreviewId(null); setSegmentedVoice(url); }}
      onTrackChanged={() => { if (!reviewed) setSegmentedVoice(undefined); }}
      onAudition={() => { subtitleVideoRef.current?.pause(); }}
    /> : null;
  const trackRetryAction = trackError && reviewed ? <button type="button" onClick={() => setTrackRetry(value => value + 1)}>
    {l('重试加载配音', 'Retry loading dubbing', 'Försök läsa in dubbningen igen')}
  </button> : null;
  const voiceSettingsStatus = editorPanel === 'voice' && props.voiceOutput ? <div className="subtitle-editor-voice-status">
    <span>{props.voiceOutput.fileName ?? l('目标语言配音', 'Target-language dubbing')} · V{props.voiceOutput.artifactVersion}</span>
    {props.voiceOutput.previewLoading ? <p role="status">{l('正在加载配音...', 'Loading dubbing...')}</p> : null}
    {props.voiceOutput.previewError || voicePlaybackFailed ? <>
      <p role="status">{l('配音试听暂时不可用，可直接下载文件。', 'Dubbing preview is unavailable. You can still download the file.')}</p>
      <button type="button" onClick={props.onReloadVoice}>{l('重新加载配音', 'Reload dubbing')}</button>
    </> : null}
  </div> : null;

  function auditionTake(segment: typeof reviewSegments[number], take: string) {
    selectDubbingSegment(segment.id);
    seekSubtitle(segmentPreviewSeekTime(segment));
    const request = takePreviewRequest.current;
    void timelineDubbing.execute(async ({ service, jobId, version }, signal) => {
      const blob = await (await service.open(jobId, version, take, signal)).blob();
      if (!signal.aborted && request === takePreviewRequest.current) {
        setTakePreview({ segment: segment.id, take, url: URL.createObjectURL(blob) });
      }
    });
  }

  function clearDialogueDraft(id: string) {
    setDialogueDrafts(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  function editDialogue(id: string, text: string) {
    setDialogueDrafts(previous => ({ ...previous, [id]: text }));
    setSegmentUpdate(previous => previous?.id === id ? undefined : previous);
  }

  function updateSegment(segment: typeof reviewSegments[number], status: 'generating' | 'rewriting' | 'restoring',
    work: (options: TimelineDubbingOptions, signal: AbortSignal) => Promise<typeof segment>) {
    selectDubbingSegment(segment.id);
    seekSubtitle(segmentPreviewSeekTime(segment));
    void timelineDubbing.execute(async (options, signal) => {
      const id = segment.id;
      setSegmentUpdate({ id, status });
      try {
        const result = await work(options, signal);
        if (signal.aborted) return;
        timelineDubbing.update(result, signal);
        clearDialogueDraft(id);
        if (!reviewed) setSegmentedVoice(undefined);
        setSegmentUpdate({ id, status: status === 'rewriting' ? 'rewritten' : status === 'restoring' ? 'restored' : 'updated' });
      } catch (error) {
        if (!signal.aborted) setSegmentUpdate({ id, status: 'failed', error });
      } finally {
        if (signal.aborted) setSegmentUpdate(previous =>
          previous?.id === id && previous.status === status ? undefined : previous);
      }
    });
  }

  function regenerateSegment(segment: typeof reviewSegments[number], text: string) {
    if (!text) return;
    updateSegment(segment, 'generating', async ({ service, jobId, version, speech }, signal) => {
      const result = segment.candidate?.text === text ? segment
        : (await service.generate(jobId, version, segment.id, { ...speech, text }, signal)).segment;
      if (!result.candidate) return result;
      signal.throwIfAborted();
      try {
        return (await service.decide(jobId, version, segment.id, result.candidate.id, true, signal)).segment;
      } catch (error) {
        // Preserve a generated candidate when only adoption failed.
        timelineDubbing.update(result, signal);
        throw error;
      }
    });
  }

  function changeAiDubbing(segment: typeof reviewSegments[number], undo: boolean, draftText?: string) {
    const takeId = segment.adopted?.id;
    if (!service?.rewrite || (undo && (!takeId || !service.undoRewrite)) || (!undo && !takeId && !draftText)) return;
    const { rewrite, undoRewrite } = service;
    updateSegment(segment, undo ? 'restoring' : 'rewriting', async ({ jobId, version, speech }, signal) =>
      (await (undo ? undoRewrite!(jobId, version, segment.id, takeId!, signal)
        : draftText !== undefined
          ? rewrite(jobId, version, segment.id, takeId, { ...speech, text: draftText }, signal)
          : rewrite(jobId, version, segment.id, takeId!, speech, signal))).segment);
  }

  function decideCandidateTake(segment: typeof reviewSegments[number], adopt: boolean) {
    const candidateId = segment.candidate?.id;
    if (!candidateId) return;
    updateSegment(segment, 'generating', async ({ service, jobId, version }, signal) =>
      (await service.decide(jobId, version, segment.id, candidateId, adopt, signal)).segment);
  }

  const navigationPool = reviewFilter === 'pending'
    ? pendingReviewRows
    : reviewFilter === 'fast'
      ? fastReviewRows
      : attentionReviewRows;
  const dubbingBlocked = Boolean(props.timelineDubbing?.disabled || timelineDubbing.busy || timelineDubbing.loading);
  const reviewList = inlineDubbing ? <>
    <div className="subtitle-review-filter-bar" role="toolbar" aria-label={l('片段筛选', 'Segment filters', 'Klippfilter')}>
      <div className="subtitle-review-filter-chips" role="group" aria-label={l('问题筛选', 'Issue filters', 'Problemfilter')}>
        <button type="button" aria-pressed={reviewFilter === 'all'} onClick={() => setReviewFilter('all')}>
          {l(`全部 ${reviewRows.length}`, `All ${reviewRows.length}`, `Alla ${reviewRows.length}`)}
        </button>
        <button type="button" aria-pressed={reviewFilter === 'pending'} onClick={() => setReviewFilter('pending')}>
          {l(`待处理 ${pendingReviewRows.length}`, `Needs action ${pendingReviewRows.length}`, `Åtgärd krävs ${pendingReviewRows.length}`)}
        </button>
        <button type="button" aria-pressed={reviewFilter === 'fast'} onClick={() => setReviewFilter('fast')}>
          {l(`语速偏快 ${fastReviewRows.length}`, `Fast speech ${fastReviewRows.length}`, `Snabbt tal ${fastReviewRows.length}`)}
        </button>
      </div>
      <div className="subtitle-review-filter-step">
        <button type="button" disabled={navigationPool.length === 0}
          aria-label={l('上一处待关注', 'Previous issue', 'Föregående problem')}
          title={l('上一处待关注', 'Previous issue', 'Föregående problem')}
          onClick={() => stepAttentionSegment(-1)}><ChevronUp size={15} aria-hidden="true" /></button>
        <button type="button" disabled={navigationPool.length === 0}
          aria-label={l('下一处待关注', 'Next issue', 'Nästa problem')}
          title={l('下一处待关注', 'Next issue', 'Nästa problem')}
          onClick={() => stepAttentionSegment(1)}><ChevronDown size={15} aria-hidden="true" /></button>
      </div>
    </div>
    <div className="subtitle-review-columns">
      <span>{l('原文', 'Original text', 'Original')} <DubbingRatio ratio={1} /></span>
      <span>{l(`${props.targetLanguage} · 台词`, `${props.targetLanguage} · Dialogue`, `${props.targetLanguage} · Replik`)}</span>
    </div>
    <div className="video-subtitle-editor subtitle-review-segments" role="list" aria-label={l('片段', 'Segments', 'Klipp')}>
      {visibleReviewRows.length === 0 ? (
        <div className="subtitle-review-filter-empty" role="status">
          <p>{reviewFilter === 'pending'
            ? l('当前没有待处理的阻断片段。', 'No segments currently block composition.', 'Inga klipp blockerar renderingen.')
            : l('当前没有语速偏快的片段。', 'No fast-speech segments found.', 'Inga klipp med snabbt tal hittades.')}</p>
          <button type="button" onClick={() => setReviewFilter('all')}>
            {l('查看全部片段', 'Show all segments', 'Visa alla klipp')}
          </button>
        </div>
      ) : visibleReviewRows.map(({ segment, cues, index, take, text, baseline, changed, ratio }) => {
        const number = index + 1;
        const blocked = dubbingBlocked;
        const update = segmentUpdate?.id === segment.id ? segmentUpdate : undefined;
        const generating = update?.status === 'generating';
        const rewriteAvailable = Boolean(service?.rewrite && service.undoRewrite && take);
        const draftRewriteAvailable = Boolean(service?.rewrite && !segment.candidate);
        const reusableTake = segment.candidate?.text === text.trim();
        const preview = takePreview?.segment === segment.id ? takePreview : undefined;
        const auditionLabel = l(`试听第 ${number} 段`, `Preview segment ${number}`, `Lyssna på klipp ${number}`);
        const generateLabel = reusableTake
          ? l(`应用第 ${number} 段配音`, `Apply dubbing for segment ${number}`, `Använd dubbningen för klipp ${number}`)
          : segment.adopted ? l(`重新生成第 ${number} 段配音`, `Regenerate dubbing for segment ${number}`, `Dubba om klipp ${number}`)
            : l(`生成第 ${number} 段配音`, `Generate dubbing for segment ${number}`, `Dubba klipp ${number}`);
        const rewriteLabel = l(`AI 改写并配音第 ${number} 段`, `AI rewrite and dub segment ${number}`, `Skriv om och dubba klipp ${number} med AI`);
        const undoRewriteLabel = l(`撤销第 ${number} 段 AI 改写`, `Undo AI rewrite for segment ${number}`, `Ångra AI-omskrivning för klipp ${number}`);
        const errorCode = update?.status === 'failed' ? (update.error as { code?: string } | undefined)?.code : undefined;
        const statusText = update?.status === 'rewriting' ? l('正在改写并配音', 'Rewriting and dubbing', 'Skriver om och dubbar')
          : update?.status === 'restoring' ? l('正在恢复上一版配音', 'Restoring previous dubbing', 'Återställer föregående dubbning')
          : generating ? l('正在重新生成配音', 'Regenerating dubbing', 'Dubbar om')
          : changed ? l('配音待更新', 'Dubbing needs updating', 'Dubbningen behöver uppdateras')
          : segment.candidate ? l('候选配音待确认', 'Candidate take awaiting review', 'Kandidat väntar på granskning')
          : update?.status === 'rewritten' ? l('AI 配音已更新', 'AI dubbing updated', 'AI-dubbningen uppdaterad')
          : update?.status === 'restored' ? l('已恢复上一版配音', 'Previous dubbing restored', 'Föregående dubbning återställd')
          : update?.status === 'updated' ? l('配音已更新', 'Dubbing updated', 'Dubbningen uppdaterad') : undefined;
        return <div className="subtitle-review-row" key={segment.id} role="listitem"
          data-selected={activeReviewSegment?.id === segment.id}
          ref={node => { if (node) reviewRowRefs.current.set(segment.id, node); else reviewRowRefs.current.delete(segment.id); }}>
          <div className="subtitle-review-row-heading">
            <button type="button" className="subtitle-review-time" aria-pressed={activeReviewSegment?.id === segment.id}
              onClick={() => { selectDubbingSegment(segment.id); seekSubtitle(segmentPreviewSeekTime(segment)); }}>
              <strong>{String(number).padStart(2, '0')}</strong>
              <span dir="ltr">{subtitleCueShortTime(subtitleTimestamp(segment.startMs / 1000))}
                {' \u2013 '}{subtitleCueShortTime(subtitleTimestamp(segment.endMs / 1000))}</span>
            </button>
            <div className="subtitle-review-list-actions">
              {changed ? <button type="button" disabled={blocked} onClick={() => editDialogue(segment.id, baseline)}
                aria-label={l('撤销台词修改', 'Reset dialogue', 'Återställ repliken')}
                title={l('撤销台词修改', 'Reset dialogue', 'Återställ repliken')}><Undo2 size={15} /></button> : null}
              <DubbingRatio ratio={changed ? undefined : ratio} estimated={!take && segment.translationDurationEstimated} />
              {segment.adopted ? <button type="button" disabled={blocked}
                aria-label={auditionLabel} title={auditionLabel} aria-pressed={preview?.take === segment.adopted.id}
                onClick={() => preview?.take === segment.adopted!.id ? stopTakePreview() : auditionTake(segment, segment.adopted!.id)}>
                {preview?.take === segment.adopted.id ? <Square size={13} /> : <Headphones size={15} />}
              </button> : null}
              {rewriteAvailable ? <button type="button" disabled={blocked || changed || Boolean(segment.candidate)}
                aria-label={rewriteLabel} title={rewriteLabel} onClick={() => changeAiDubbing(segment, false)}>
                {update?.status === 'rewriting' ? <Loader2 size={15} className="subtitle-review-spinner" aria-hidden="true" />
                  : <Sparkles size={15} aria-hidden="true" />}
              </button> : null}
              <button type="button" disabled={blocked || !text.trim()}
                aria-label={generateLabel} title={generateLabel} data-pending={changed || reusableTake}
                onClick={() => regenerateSegment(segment, text.trim())}>
                {generating ? <Loader2 size={15} className="subtitle-review-spinner" aria-hidden="true" />
                  : reusableTake ? <Check size={15} aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <div className="subtitle-review-row-text">
            <p dir="auto">{cues.map(cue => cue.sourceText).filter(Boolean).join(' ') || '\u2014'}</p>
            <textarea rows={2} maxLength={5000} dir="auto" data-subtitle-field="text"
              aria-label={l(`第 ${number} 段台词`, `Segment ${number} dialogue`, `Replik för klipp ${number}`)}
              value={text} readOnly={blocked}
              onFocus={() => { if (selectedReviewSegment?.id !== segment.id) {
                selectDubbingSegment(segment.id); seekSubtitle(segmentPreviewSeekTime(segment));
              } }}
              onChange={event => editDialogue(segment.id, event.target.value)} />
          </div>
          {segment.candidate ? <div className="subtitle-review-candidate-actions">
            <button type="button" disabled={blocked}
              onClick={() => preview?.take === segment.candidate!.id ? stopTakePreview() : auditionTake(segment, segment.candidate!.id)}>
              {preview?.take === segment.candidate.id ? <Square size={12} aria-hidden="true" /> : <Headphones size={13} aria-hidden="true" />}
              {l('试听候选', 'Preview candidate', 'Lyssna på kandidat')}
            </button>
            <button type="button" disabled={blocked} onClick={() => decideCandidateTake(segment, true)}>
              <Check size={13} aria-hidden="true" />{l('采用候选', 'Adopt candidate', 'Använd kandidat')}
            </button>
            <button type="button" disabled={blocked} onClick={() => decideCandidateTake(segment, false)}>
              <X size={13} aria-hidden="true" />{l('放弃候选', 'Discard candidate', 'Förkasta kandidat')}
            </button>
          </div> : null}
          {update?.status === 'failed' ? <div className="subtitle-review-retake" role="alert">
            <span>{dubbingErrorMessage(update.error, l)}</span>
            {errorCode === 'dubbing_segment_too_long' && draftRewriteAvailable ? (
              <button type="button" disabled={blocked || !text.trim()}
                onClick={() => changeAiDubbing(segment, false, text.trim())}>
                <Sparkles size={13} aria-hidden="true" />{l('AI 改写并配音', 'AI rewrite and dub', 'Skriv om och dubba med AI')}
              </button>
            ) : null}
            {errorCode === 'dubbing_take_changed' ? (
              <button type="button" disabled={blocked} onClick={() => { setSegmentUpdate(undefined); timelineDubbing.reload(); }}>
                {l('重新加载', 'Reload', 'Läs in igen')}
              </button>
            ) : null}
          </div> : statusText ? <div className="subtitle-review-retake" role="status">{statusText}</div> : null}
          {rewriteAvailable && segment.canUndoRewrite ? <div className="subtitle-review-undo">
            <button type="button" disabled={blocked || changed || Boolean(segment.candidate)}
              aria-label={undoRewriteLabel} title={undoRewriteLabel} onClick={() => changeAiDubbing(segment, true)}>
              <Undo2 size={13} aria-hidden="true" />{l('撤销 AI 改写', 'Undo AI rewrite', 'Ångra AI-omskrivning')}
            </button>
          </div> : null}
          {preview ? <audio controls autoPlay src={preview.url} onEnded={stopTakePreview}
            aria-label={l('片段配音试听', 'Dubbing segment preview', 'Förhandslyssning av klipp')} /> : null}
        </div>;
      })}
    </div>
  </> : null;
  const subtitleVideoPreview = renderVideoPreview();

  return (
    <section ref={rootRef} className="video-result-workspace" data-immersive={props.immersive || undefined}
      data-workbench={props.workbench || undefined}
      data-review-layout={reviewLayout || undefined}
      data-preview-unavailable={props.workbench && !props.subtitleOnly && !activeSubtitleVideo?.src || undefined}
      data-settings-open={props.immersive && Boolean(props.editorSettings) && settingsOpen || undefined}
      aria-label={l('视频翻译项目产出', 'Video translation project outputs')}
      onKeyDown={event => {
        if (!props.immersive || event.defaultPrevented) return;
        const findShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f'
          || event.ctrlKey && event.key.toLowerCase() === 'h';
        if (props.activeTab === 'subtitles' && activeSubtitleOutput && findShortcut
          && !(event.target as HTMLElement).closest('.subtitle-editor-settings, .subtitle-review-settings')) {
          event.preventDefault(); setFindOpen(true);
          rootRef.current?.querySelector<HTMLInputElement>('.subtitle-editor-find input')?.focus();
          return;
        }
        if (event.key === 'Escape' && !document.querySelector('[role="dialog"], dialog[open]')) {
          event.preventDefault();
          if (findOpen) closeFind();
          else if (reviewLayout && editorPanel) closeReviewEditorSettings();
          else if (settingsOpen) collapseEditorSettings();
          else if (!props.workbench) props.onImmersiveChange?.(false);
        }
        const target = event.target as HTMLElement;
        if (target.closest('.subtitle-editor-settings, .subtitle-review-settings')) return;
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !target.matches('input, textarea, [contenteditable="true"]')) {
          event.preventDefault(); travelHistory(event.shiftKey ? 'future' : 'past');
        }
      }}>
      {!reviewLayout ? findPanel : null}
      <div className="video-result-toolbar">
        <div className="video-result-tabs" role="tablist" aria-label={l('产出物类型', 'Output types')}>
          {resultTabs.filter(tab => tab.value === (props.subtitleOnly ? 'subtitles' : 'video')).map(tab => {
            const Icon = tab.icon;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={props.activeTab === tab.value}
                key={tab.value}
                onClick={() => props.onTabChange(tab.value)}
              >
                <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                {localizeResultTab(tab.label, l)}
                {tab.value === (props.subtitleOnly ? 'subtitles' : 'video') && hasSubtitleDrafts ? (
                  <span className="video-result-unsaved" aria-label={l('有未保存的字幕修改', 'Unsaved subtitle changes')} />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="video-result-toolbar-actions">
          <CreatorResultVersionMenu
            showCompletion={props.execution === undefined && generatedArtifactCount > 0}
            version={props.version}
            versions={props.versions}
            onVersionChange={props.onVersionChange}
          />
          {!props.immersive ? props.subtitleOnly ? regenerationControls : editingAction : null}
        </div>
      </div>

      {props.notice ? <p className="video-result-notice" role="status">{props.notice}</p> : null}
      {props.activeTab !== 'subtitles' ? props.taskProgress : null}

      {props.activeTab === 'video' ? (
        <div className="video-result-pane">
          {generatedArtifactCount > 0 && props.execution ? (
            <p className="video-result-notice" role="status">{outputEmptyTitle} · {executionDetail}</p>
          ) : null}
          {generatedArtifactCount > 0 ? (
            <div className="video-result-generated-sections">
              {props.videoOutputs.length === 0 && subtitleVideoPreview ? (
                <section className="video-result-generated-section">
                  <div className="video-result-video-grid">{subtitleVideoPreview}</div>
                </section>
              ) : null}
              {props.videoOutputs.length > 0 ? (
                <section className="video-result-generated-section" aria-label={l('成片', 'Videos')}>
                  <div className="video-result-video-grid">
                    {props.videoOutputs.map(output => {
                      const artifactLabel = videoVariantArtifactLabel(output.variant, l);
                      return (
                        <section className="video-result-output-column" aria-label={artifactLabel} data-variant={output.variant} key={output.artifactId}>
                          <div className="video-result-player-frame" data-ratio={output.variant === 'vertical' ? '9:16' : '16:9'}>
                            {output.src !== undefined ? (
                              <video
                                className="video-result-player"
                                src={output.src}
                                controls
                                preload="metadata"
                                onLoadedMetadata={event => {
                                  const video = event.currentTarget;
                                  if (video.videoWidth && video.videoHeight) video.parentElement?.style.setProperty('--video-preview-ratio', `${video.videoWidth} / ${video.videoHeight}`);
                                }}
                                aria-label={l(`${artifactLabel}预览`, `${artifactLabel} preview`)}
                              />
                            ) : (
                              <div className="video-result-player-status" role="status">
                                {output.previewLoading
                                  ? l(`正在加载${artifactLabel}...`, `Loading ${artifactLabel}...`)
                                  : output.previewError ?? l('成片预览暂时不可用，可直接下载文件。', 'Video preview is unavailable. You can still download the file.')}
                              </div>
                            )}
                          </div>
                          <div className="video-result-file-row">
                            <span aria-hidden="true"><FileVideo size={19} strokeWidth={1.7} /></span>
                            <div>
                              <strong title={output.fileName}>{output.fileName ?? `${artifactLabel}-${props.targetLanguage}-V${props.version}.mp4`}</strong>
                              <small>{videoVariantFormatLabel(output.variant, l)}</small>
                            </div>
                            <button
                              type="button"
                              onClick={() => props.onExport('video', output.artifactId)}
                              aria-label={l(`下载${artifactLabel}`, `Download ${artifactLabel}`)}
                              title={l(`下载${artifactLabel}`, `Download ${artifactLabel}`)}
                            >
                              <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                            </button>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {props.subtitleOutputs.length > 0 ? (
                <section className="video-result-generated-section">
                  <h3>{l('字幕', 'Subtitles')}</h3>
                  <div className="video-result-generated-file-grid">
                    {props.subtitleOutputs.map(output => {
                      const variantLabel = subtitleVariantLabel(output.variant, l);
                      return (
                        <div className="video-result-file-row" key={output.artifactId}>
                          <span aria-hidden="true"><Captions size={19} strokeWidth={1.7} /></span>
                          <div>
                            <strong title={output.fileName}>{output.fileName ?? `${variantLabel}-V${props.version}.srt`}</strong>
                            <small>{variantLabel}</small>
                          </div>
                          <button
                            type="button"
                            onClick={() => props.onExport('subtitles', output.artifactId)}
                            aria-label={l(`下载${variantLabel}`, `Download ${variantLabel}`)}
                            title={l(`下载${variantLabel}`, `Download ${variantLabel}`)}
                          >
                            <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {props.voiceOutput !== undefined ? (
                <section className="video-result-generated-section">
                  <h3>{l('配音', 'Dubbing')}</h3>
                  <div className="video-result-generated-file-grid">
                    <div className="video-result-file-row">
                      <span aria-hidden="true"><FileAudio size={19} strokeWidth={1.7} /></span>
                      <div>
                        <strong title={props.voiceOutput.fileName}>{props.voiceOutput.fileName ?? `${l('目标语言配音', 'Target-language-dubbing')}-V${props.version}.wav`}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => props.onExport('voice', props.voiceOutput?.artifactId)}
                        aria-label={l('下载配音文件', 'Download dubbing file')}
                        title={l('下载配音文件', 'Download dubbing file')}
                      >
                        <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          ) : (
            <div className="video-result-empty" role="status">
              <PackageOpen size={26} strokeWidth={1.5} aria-hidden="true" />
              <strong>{outputEmptyTitle}</strong>
              {executionDetail ? <p>{executionDetail}</p> : null}
            </div>
          )}
        </div>
      ) : null}

      {props.activeTab === 'subtitles' ? (
        <div className="video-result-pane video-result-subtitle-pane" data-task-progress={Boolean(props.taskProgress) || undefined}>
          <header className="video-result-pane-heading">
            <div>
              {props.immersive ? <button ref={returnButtonRef} type="button" className="subtitle-editor-back"
                disabled={props.subtitleSavePending} onClick={() => props.workbench ? props.onBack?.() : props.onImmersiveChange?.(false)}>
                <ArrowLeft size={17} />{props.workbench ? l('返回', 'Back') : l('返回项目', 'Back to project')}
              </button> : null}
              <h2>{props.workbench ? props.subtitleOnly ? l('字幕翻译', 'Subtitle Translation') : l('视频翻译', 'Video Translation')
                : props.immersive ? l('字幕编辑', 'Subtitle editor') : l('字幕', 'Subtitles')}</h2>
              <p role={props.subtitleAutosave ? 'status' : undefined}>
                {props.workbench ? props.targetLanguage : `${l('项目', 'Project')} V${props.version}`}
                {' · '}{activeSubtitleOutput?.cues.length ?? 0} {l('条字幕', 'subtitles')}
                {activeSubtitleOutput === undefined
                  ? ''
                  : ` · ${props.subtitleSaveError ? l('保存失败', 'Save failed') : props.subtitleSavePending ? l('保存中…', 'Saving…') : (props.subtitleAutosave ? hasSubtitleDrafts : activeSubtitleDirty)
                    ? props.subtitleAutosave ? l('等待自动保存', 'Waiting to save') : l('有未保存修改', 'Unsaved changes')
                    : l('已保存', 'Saved')}`}
                {activeSubtitleOutput?.readOnly ? ` · ${l('只读', 'Read only')}` : ''}
              </p>
              {props.workbench && Boolean(props.staleOutputs?.length) ? <p className="subtitle-editor-stale" role="status">
                {l(`${props.staleOutputs!.join('、')}待更新，已有文件仍为修改前的内容。`, `${props.staleOutputs!.join(', ')} needs updating. Existing files contain the previous content.`)}
              </p> : null}
              {props.subtitleSaveError ? <p className="subtitle-editor-save-error" role="alert">{props.subtitleSaveError}</p> : null}
            </div>
            <div className="video-result-pane-actions">
              {props.workbench && props.immersive ? <>
                <CreatorResultVersionMenu label={l('历史版本', 'Version history')} disabled={hasSubtitleDrafts || props.subtitleSavePending}
                  showCompletion={false} version={props.version} versions={props.versions} onVersionChange={props.onVersionChange} />
                {!props.subtitleOnly ? <button type="button" onClick={() => props.onImmersiveChange?.(false)}>
                  <PackageOpen size={15} />{l('产出文件', 'Output files')}
                </button> : null}
              </> : null}
              {!reviewLayout ? findAction : null}
              {props.immersive ? <>
                {!reviewLayout ? historyActions : null}
                {props.onToggleAssistant ? <button type="button" aria-pressed={props.assistantOpen} onClick={props.onToggleAssistant}>
                  <MessageSquare size={15} />{props.workbench ? l('AI 助手', 'AI assistant') : l('Agent模式', 'Agent Mode')}
                </button> : null}
              </> : props.subtitleOnly && activeSubtitleOutput && props.onImmersiveChange ? <button ref={immersiveButtonRef} type="button" onClick={() => props.onImmersiveChange?.(true)}>
                <Maximize2 size={15} />{l('深度编辑', 'Advanced editing')}
              </button> : null}
              {(() => {
                const dubbedScriptCues = activeSubtitleOutput && adoptedTrackKey
                  ? dubbingPreviewCues(activeSubtitleOutput.cues, timelineDubbing.segments)
                  : undefined;
                const canDownloadDubbingScript = Boolean(
                  activeSubtitleOutput && dubbedScriptCues
                  && dubbedScriptCues.some((cue, index) => cue.text !== activeSubtitleOutput.cues[index]?.text)
                );
                const downloadDubbingScript = () => {
                  if (!dubbedScriptCues?.length) return;
                  const content = dubbedScriptCues
                    .map((cue, index) => `${index + 1}\n${cue.start} --> ${cue.end}\n${cue.text}\n`)
                    .join('\n');
                  const url = URL.createObjectURL(new Blob([content], { type: 'application/x-subrip;charset=utf-8' }));
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `OpenCreator-dubbing-script-V${props.version}.srt`;
                  link.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                };
                if (props.immersive && props.subtitleExportMenu && activeSubtitleOutput) {
                  return <details className="subtitle-download-menu">
                    <summary><Download size={15} aria-hidden="true" />{props.subtitleExportMenu.label}</summary>
                    <div>
                      {props.subtitleExportMenu.items.map(item => <button key={item.id} type="button"
                        disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                          event.currentTarget.closest('details')?.removeAttribute('open');
                          item.onSelect();
                        }}>{item.label}</button>)}
                      {canDownloadDubbingScript ? <button type="button"
                        disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                          event.currentTarget.closest('details')?.removeAttribute('open');
                          downloadDubbingScript();
                        }}>{l('配音台词 SRT', 'Dubbing script SRT', 'Dubbningsmanus SRT')}</button> : null}
                    </div>
                  </details>;
                }
                if (props.immersive && !props.subtitleExportMenu && !props.subtitleDownloads?.length && activeSubtitleOutput) {
                  return canDownloadDubbingScript ? <details className="subtitle-download-menu">
                    <summary><Download size={15} aria-hidden="true" />{l('下载字幕', 'Download subtitles')}</summary>
                    <div>
                      <button type="button" disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                        event.currentTarget.closest('details')?.removeAttribute('open');
                        props.onExport('subtitles', activeSubtitleOutput.artifactId);
                      }}>{l('译文 SRT', 'Translated SRT')}</button>
                      <button type="button" disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                        event.currentTarget.closest('details')?.removeAttribute('open');
                        downloadDubbingScript();
                      }}>{l('配音台词 SRT', 'Dubbing script SRT', 'Dubbningsmanus SRT')}</button>
                    </div>
                  </details> : <button type="button" className="subtitle-editor-export"
                    aria-label={props.workbench ? l('下载字幕', 'Download subtitles') : l('导出字幕', 'Export subtitles')}
                    title={props.workbench ? l('下载字幕', 'Download subtitles') : l('导出字幕', 'Export subtitles')} disabled={hasSubtitleDrafts || props.subtitleSavePending}
                    onClick={() => props.onExport('subtitles', activeSubtitleOutput.artifactId)}><Download size={15} /><span>{props.workbench ? l('下载字幕', 'Download subtitles') : l('导出字幕', 'Export subtitles')}</span></button>;
                }
                if (props.workbench && (Boolean(props.subtitleDownloads?.length) || canDownloadDubbingScript)) {
                  return <details className="subtitle-download-menu">
                    <summary><Download size={15} aria-hidden="true" />{l('下载字幕', 'Download subtitles')}</summary>
                    <div>
                      {props.subtitleDownloads?.map(download => <button key={download.artifactId} type="button"
                        disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                          event.currentTarget.closest('details')?.removeAttribute('open');
                          props.onExport('subtitles', download.artifactId);
                        }}>{download.label}</button>)}
                      {canDownloadDubbingScript ? <button type="button"
                        disabled={hasSubtitleDrafts || props.subtitleSavePending} onClick={event => {
                          event.currentTarget.closest('details')?.removeAttribute('open');
                          downloadDubbingScript();
                        }}>{l('配音台词 SRT', 'Dubbing script SRT', 'Dubbningsmanus SRT')}</button> : null}
                    </div>
                  </details>;
                }
                return props.subtitleDownloads?.map(download => <button key={download.artifactId} type="button" className="subtitle-editor-export" aria-label={download.label} title={download.label}
                  disabled={hasSubtitleDrafts || props.subtitleSavePending}
                  onClick={() => props.onExport('subtitles', download.artifactId)}>
                  <Download size={15} aria-hidden="true" /><span>{download.label}</span>
                </button>);
              })()}
              {availableSubtitleVariants.length > 1 && !(props.immersive && props.editorSettings?.output !== undefined) ? (
                <div className="video-result-subtitle-variants" role="radiogroup" aria-label={l('字幕画幅', 'Subtitle format')}>
                  {availableSubtitleVariants.map(variant => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={activeSubtitleVariant === variant}
                      key={variant}
                      onClick={() => setSelectedSubtitleVariant(variant)}
                    >
                      {variant === 'horizontal' ? l('横屏', 'Horizontal') : l('竖屏', 'Vertical')}
                    </button>
                  ))}
                </div>
              ) : null}
              {activeSubtitleOutput !== undefined && !activeSubtitleOutput.readOnly && (!props.subtitleAutosave || props.subtitleSaveError) ? (
                <button
                  type="button"
                  disabled={!hasSubtitleDrafts || props.subtitleSavePending}
                  onClick={() => props.onSaveSubtitles(props.subtitleAutosave && props.subtitleDirtyByVariant.horizontal ? 'horizontal' : activeSubtitleOutput.variant)}
                >
                  <Save size={15} strokeWidth={1.8} aria-hidden="true" />
                  {props.subtitleSavePending
                    ? l('正在保存...', 'Saving...')
                    : props.subtitleAutosave ? l('重试保存', 'Retry saving') : props.subtitleOnly || props.immersive ? l('保存字幕', 'Save subtitles') : l(
                        `保存${activeSubtitleOutput.variant === 'horizontal' ? '横屏' : '竖屏'}字幕`,
                        `Save ${activeSubtitleOutput.variant === 'horizontal' ? 'horizontal' : 'vertical'} subtitles`
                      )}
                </button>
              ) : null}
              {props.immersive && !settingsOpen && !inlineVoiceGeneration ? regenerationControls : null}
            </div>
          </header>
          {workflowStage === undefined ? props.taskProgress : <div className="subtitle-workflow-progress">
            <ol className="subtitle-workflow-steps"
              aria-label={l('视频翻译进度', 'Video translation steps', 'Steg för videoöversättning')}>
              {[
                l('素材', 'Source', 'Källa'), l('转录', 'Transcribe', 'Transkribera'), l('翻译', 'Translate', 'Översätt'),
                l('配音', 'Dubbing', 'Dubbning'), l('合成', 'Compose', 'Rendera')
              ].map((label, index) => {
                const completed = index < workflowStage || index === workflowStage && props.workflowStageComplete;
                const current = index === workflowStage && !completed;
                const skipped = index === 3 && completed && !props.dubbing;
                const canQuickAddDubbing = skipped && reviewLayout && props.editorSettings?.voice !== undefined;
                return <li key={label} data-state={skipped ? 'skipped' : completed ? 'completed' : current ? 'current' : 'pending'}
                  aria-current={current ? 'step' : undefined}>
                  {canQuickAddDubbing ? (
                    <button
                      type="button"
                      className="subtitle-workflow-step-action"
                      disabled={props.editorSettings?.disabled}
                      title={l('添加配音', 'Add dubbing', 'Lägg till dubbning')}
                      aria-expanded={editorPanel === 'voice'}
                      aria-controls={editorPanel === 'voice' ? 'subtitle-review-settings' : undefined}
                      onClick={() => editorPanel === 'voice' ? closeReviewEditorSettings() : openVoiceSetup()}
                    >
                      <span className="subtitle-workflow-step-indicator" aria-hidden="true">
                        <Plus size={11} />
                      </span>
                      {label}
                    </button>
                  ) : <>
                    <span className="subtitle-workflow-step-indicator" aria-hidden="true">
                      {skipped ? <Minus size={12} /> : completed ? <Check size={12} /> : index + 1}
                    </span>
                    {label}
                    {completed ? <span className="subtitle-workflow-step-status">{skipped ? l('已关闭', 'Disabled', 'Inaktiverad') : l('已完成', 'Completed', 'Slutfört')}</span> : null}
                  </>}
                </li>;
              })}
            </ol>
            {props.taskProgress}
          </div>}
          {activeSubtitleOutput !== undefined ? (
            <div className="video-result-subtitle-preview-layout" ref={previewLayoutRef} data-subtitle-only={props.subtitleOnly || undefined}
              data-editor-settings={!reviewLayout && props.immersive && Boolean(props.editorSettings) && !props.subtitleOnly || undefined}
              style={props.immersive ? { '--subtitle-editor-width': `${props.workbench && !activeSubtitleVideo?.src ? 65 : editorWidth}%` } as CSSProperties : undefined}>
              {subtitleVideoPreview}

              {!reviewLayout && props.immersive && props.editorSettings && !props.subtitleOnly ? <div className="subtitle-editor-settings-nav" role="group" aria-label={l('项目设置', 'Project settings')}
                data-expanded={!props.workbench && settingsRailExpanded || undefined}>
                <button type="button" className="subtitle-editor-settings-toggle" aria-expanded={props.workbench ? settingsOpen : settingsRailExpanded}
                  aria-controls={props.workbench ? 'subtitle-editor-settings-panel' : undefined}
                  aria-label={props.workbench ? l('展开设置', 'Expand settings') : settingsRailExpanded ? l('收起侧栏', 'Collapse sidebar') : l('展开侧栏', 'Expand sidebar')}
                  title={props.workbench ? l('展开设置', 'Expand settings') : settingsRailExpanded ? l('收起侧栏', 'Collapse sidebar') : l('展开侧栏', 'Expand sidebar')}
                  onClick={() => props.workbench ? openEditorSettings(editorPanel ?? editorPanels[0] ?? 'style') : setSettingsRailExpanded(value => !value)}>
                  {!props.workbench && settingsRailExpanded ? <PanelRightClose size={18} aria-hidden="true" /> : <PanelRightOpen size={18} aria-hidden="true" />}
                  <span>{l('收起侧栏', 'Collapse sidebar')}</span>
                </button>
                {editorPanels.map(panel => {
                  const Icon = panel === 'language' ? Languages : panel === 'style' ? Captions : panel === 'voice' ? Mic2 : MonitorPlay;
                  return <button key={panel} type="button" aria-expanded={settingsOpen && editorPanel === panel}
                    aria-label={editorPanelLabel(panel)} title={editorPanelLabel(panel)}
                    disabled={props.editorSettings?.disabled}
                    aria-controls="subtitle-editor-settings-panel" onClick={() => openEditorSettings(panel)}>
                    <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                    <span>{editorPanelLabel(panel)}</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>;
                })}
                {!props.compositionReview && voicePreviewSrc && !generatedPreview ? <button type="button" className="subtitle-editor-voice-toggle" aria-pressed={auditionVoice}
                  title={l('目标语言配音试听', 'Target-language dubbing preview')} aria-label={l('目标语言配音试听', 'Target-language dubbing preview')}
                  onClick={() => { setVoicePlaybackFailed(false); setAuditionVoice(value => !value); }}>
                  <Headphones size={17} aria-hidden="true" /><span>{l('目标语言配音', 'Target-language dubbing')}</span>
                </button> : null}
              </div> : null}

              {!reviewLayout && props.immersive && !props.subtitleOnly ? <div className="subtitle-editor-divider" role="separator" aria-orientation="vertical" tabIndex={0}
                aria-label={l('调整字幕和预览宽度', 'Resize subtitles and preview')} aria-valuemin={35} aria-valuemax={maxEditorWidth} aria-valuenow={editorWidth}
                onKeyDown={event => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault(); setEditorWidth(value => Math.max(35, Math.min(maxEditorWidth, value + (event.key === 'ArrowRight' ? 2 : -2) * paneInlineDirection(previewLayoutRef.current))));
                  }
                }} onMouseDown={event => beginPaneResize(event, clientX => {
                  const rect = previewLayoutRef.current?.getBoundingClientRect();
                  if (rect) setEditorWidth(Math.max(35, Math.min(maxEditorWidth, (paneInlineDirection(previewLayoutRef.current) === -1 ? rect.right - clientX : clientX - rect.left) / rect.width * 100)));
                })} /> : null}

              <section className="video-result-output-column" data-variant={activeSubtitleOutput.variant}
                aria-label={reviewLayout ? l('字幕列表', 'Subtitle editor', 'Undertextlista') : undefined}>
                {reviewLayout ? <header className="subtitle-review-pane-heading">
                  <h3>{inlineDubbing ? l('片段编辑', 'Segment editor', 'Klippredigering') : l('字幕列表', 'Subtitle editor', 'Undertextlista')}
                    {inlineDubbing ? <small> · {reviewSegments.length}</small> : null}</h3>
                  <div className="subtitle-review-list-actions">{findAction}{!inlineDubbing ? historyActions : null}</div>
                </header> : null}
                {reviewLayout ? findPanel : null}
                {props.immersive && !reviewLayout ? <div className="subtitle-editor-column-labels">
                  <span>{l('时间', 'Time')}</span>
                  {activeSubtitleOutput.cues.some(cue => cue.sourceText !== undefined) ? <span>{l('原文', 'Original text')}</span> : null}
                  <span>{l('译文', 'Translation')}</span>
                </div> : null}
                {reviewList ?? (activeSubtitleOutput.cues.length > 0 ? (
                  <div
                    className="video-subtitle-editor"
                    role="list"
                    aria-label={l(
                      `${activeSubtitleLabel}内容`,
                      `${activeSubtitleLabel} content`
                    )}
                  >
                    {subtitleCueGroups.map((group, groupIndex) => {
                      const firstCue = group[0]!.cue;
                      return (
                        <div
                          className="video-subtitle-cue"
                          role="listitem"
                          data-active={group.some(({ cue }) => activeSubtitleCueIds.has(cue.id))}
                          data-selected={group.some(({ cue }) => selectedCueId === cue.id)}
                          data-focused={group.some(({ cue }) => focusedSubtitleCueIds.has(cue.id))}
                          data-subtitle-cue="true"
                          key={firstCue.id}
                          onFocusCapture={() => setSelectedCueId(firstCue.id)}
                          ref={node => {
                            for (const { cue } of group) {
                              if (node === null) subtitleCueRefs.current.delete(cue.id);
                              else subtitleCueRefs.current.set(cue.id, node);
                            }
                          }}
                        >
                          <button
                            type="button"
                            className="video-subtitle-cue-time"
                            onClick={() => seekToSubtitleCue(firstCue)}
                            aria-label={l(`跳转到 ${firstCue.start}`, `Jump to ${firstCue.start}`)}
                          >
                            <span>{String(groupIndex + 1).padStart(2, '0')}</span>
                            <small dir="ltr" title={`${firstCue.start} - ${firstCue.end}`}>
                              {subtitleCueShortTime(firstCue.start)}–{subtitleCueShortTime(firstCue.end)}
                            </small>
                          </button>
                          <div className="video-subtitle-cue-lines">
                            {group.map(({ cue, index }, lineIndex) => {
                              const sourceLine = cue.sourceText === undefined ? null : (
                                <textarea
                                  className="video-subtitle-cue-source"
                                  data-subtitle-field="sourceText"
                                  rows={1}
                                  value={cue.sourceText}
                                  dir="auto"
                                  readOnly={editReadOnly}
                                  onFocus={() => selectSubtitleCue(cue.id)}
                                  onChange={editReadOnly ? undefined : event => editText(cue, event.target.value, 'sourceText')}
                                  aria-label={l(
                                    `${activeSubtitleLabel}原文 ${index + 1}`,
                                    `${activeSubtitleLabel} source ${index + 1}`
                                  )}
                                />
                              );
                              const translationLine = (
                                <textarea
                                  className={lineIndex > 0 ? 'video-subtitle-cue-source' : 'video-subtitle-cue-translation'}
                                  data-subtitle-field="text"
                                  rows={1}
                                  value={cue.text}
                                  dir="auto"
                                  readOnly={editReadOnly}
                                  onFocus={() => selectSubtitleCue(cue.id)}
                                  onChange={editReadOnly
                                    ? undefined
                                    : event => editText(cue, event.target.value)}
                                  aria-label={props.subtitleOnly ? `${activeSubtitleLabel} ${index + 1}` : `${subtitleVariantLabel(activeSubtitleOutput.variant, l)} ${index + 1}`}
                                />
                              );
                              return (
                                <div className="video-subtitle-cue-pair" key={cue.id}>
                                  {props.immersive || activeSubtitleOutput.translationPosition === 'bottom' ? sourceLine : null}
                                  {translationLine}
                                  {!props.immersive && activeSubtitleOutput.translationPosition !== 'bottom' ? sourceLine : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="video-result-subtitle-empty" role="status">{l('字幕文件中没有可显示的内容', 'The subtitle file contains no cues')}</div>
                ))}
              </section>
            </div>
          ) : (
            <div className="video-result-subtitle-empty" role="status">
              <strong>{subtitleEmptyTitle}</strong>
              {executionDetail ? <p>{executionDetail}</p> : null}
            </div>
          )}
        </div>
      ) : null}

      {props.immersive && props.activeTab === 'subtitles' && activeSubtitleOutput ? <div className="subtitle-editor-timeline-area">
        {!reviewLayout ? <>{trackRetryAction}{dubbingPanel}</> : null}
        <SubtitleTimeline
        key={`${props.version}-${activeSubtitleVariant}`}
        defaultCollapsed={timelineLayoutRef.current.collapsed}
        defaultHeight={timelineLayoutRef.current.height}
        onLayoutChange={layout => { timelineLayoutRef.current = layout; }}
        cues={activeSubtitleOutput.cues} src={sourceSubtitleVideo?.src ?? activeSubtitleVideo?.src}
        renderedAudio={!sourceSubtitleVideo?.src && generatedPreview !== undefined}
        voiceSrc={!reviewLayout || auditionVoice && !generatedPreview ? voicePreviewSrc : undefined}
        review={reviewLayout ? { timing: subtitleTiming, onToggleTiming: () => {
          stopTakePreview();
          if (subtitleTiming) setReviewSelection(undefined);
          setSubtitleTiming(value => !value);
        } } : undefined}
        dubbing={activeSubtitleVariant === 'horizontal' && props.timelineDubbing ? {
          visible: reviewLayout || dubbingVisible, segments: timelineDubbing.segments, selectedId: reviewLayout ? activeReviewSegment?.id : selectedDubbingSegment?.id,
          onToggle: () => {
            if (!dubbingVisible) {
              subtitleVideoRef.current?.pause();
              const cue = selectedDubbingCue ?? activeSubtitleCues[0] ?? activeSubtitleOutput.cues[0];
              if (cue) selectSubtitleCue(cue.id);
            }
            setDubbingOpen(!dubbingVisible);
          },
          onSelect: id => selectDubbingSegment(id, { reveal: true })
        } : undefined}
        currentTime={subtitlePlaybackTime} duration={subtitleDuration} playing={subtitlePlaying}
        selectedId={selectedCueId} readOnly={editReadOnly || !props.onSubtitleCuesChange}
        onSelect={id => { selectSubtitleCue(id); subtitleCueRefs.current.get(id)?.scrollIntoView?.({ block: 'nearest' }); }}
        onSeek={seekSubtitle} onChange={replaceCues}
        onPlaybackChange={playing => {
          const video = subtitleVideoRef.current;
          if (!video) return;
          if (playing) void video.play().catch(() => setSubtitlePlaying(false));
          else video.pause();
        }}
        onTogglePlay={() => {
          const video = subtitleVideoRef.current;
          if (!video) return;
          if (video.paused) void video.play().catch(() => setSubtitlePlaying(false));
          else video.pause();
        }}
        />
      </div> : null}

      {props.activeTab === 'voice' ? (
        <div className="video-result-pane">
          <header className="video-result-pane-heading">
            <div>
              <h2>{l('目标语言配音', 'Target-language dubbing')}</h2>
              {props.hasVoiceArtifact ? <p>{l('配音文件已生成', 'Dubbing file generated')}</p> : null}
            </div>
          </header>
          {props.hasVoiceArtifact && props.voiceOutput !== undefined ? (
            <div className="video-result-voice-output">
              <div className="video-result-audio-preview">
                {props.voiceOutput.src !== undefined ? (
                  <audio
                    controls
                    preload="metadata"
                    src={props.voiceOutput.src}
                    aria-label={l('目标语言配音试听', 'Target-language dubbing preview')}
                  />
                ) : (
                  <div className="video-result-audio-status" role="status">
                    <span>
                      {props.voiceOutput.previewLoading
                        ? l('正在加载配音...', 'Loading dubbing...')
                        : props.voiceOutput.previewError ?? l('配音试听暂时不可用，可直接下载文件。', 'Dubbing preview is unavailable. You can still download the file.')}
                    </span>
                    {!props.voiceOutput.previewLoading && props.voiceOutput.previewError !== undefined ? (
                      <button type="button" onClick={props.onReloadVoice}>
                        <RotateCcw size={15} strokeWidth={1.8} aria-hidden="true" />
                        {l('重新加载配音', 'Reload dubbing')}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
              <div className="video-result-file-row">
                <span aria-hidden="true"><FileAudio size={19} strokeWidth={1.7} /></span>
                <div>
                  <strong>{props.voiceOutput.fileName ?? `${l('目标语言配音', 'Target-language-dubbing')}-V${props.version}.wav`}</strong>
                  <small>
                    {l('配音', 'Dubbing')} V{props.voiceOutput.artifactVersion}
                    {' · '}{l('项目', 'Project')} V{props.version}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => props.onExport('voice', props.voiceOutput?.artifactId)}
                  aria-label={l('下载配音文件', 'Download dubbing file')}
                  title={l('下载配音文件', 'Download dubbing file')}
                >
                  <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="video-result-empty" role="status">
              <FileAudio size={26} strokeWidth={1.5} aria-hidden="true" />
              <strong>{voiceEmptyTitle}</strong>
              {props.dubbing && executionDetail ? <p>{executionDetail}</p> : null}
              {props.execution === undefined ? (
                <button type="button" onClick={props.onAdjustSettings}>{props.dubbing
                  ? l('调整配音设置', 'Adjust dubbing settings')
                  : l('开启配音并生成新版本', 'Enable dubbing and generate a new version')}</button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {!reviewLayout && props.immersive && props.editorSettings && editorPanel ? <SubtitleEditorSettingsPanel
        open={settingsOpen}
        title={editorPanelLabel(editorPanel)}
        context={props.workbench ? props.outputActionDetail ?? l('设置自动保存，点击合成后开始生成', 'Settings save automatically. Generation requires confirmation.') : l(`正在基于 V${props.version} 调整`, `Adjusting from V${props.version}`)}
        onClose={collapseEditorSettings}
        onInteract={() => setGeneratedPreviewId(null)}
        actions={regenerationControls}
        footer={props.workbench ? undefined : <button type="button" onClick={collapseEditorSettings}>{l('完成', 'Done')}</button>}>
        <div className="subtitle-editor-settings-tabs" role="tablist" aria-label={l('项目设置', 'Project settings')}>
          {editorPanels.map(panel => <button key={panel} type="button" role="tab" aria-selected={editorPanel === panel}
            id={`subtitle-editor-settings-tab-${panel}`} aria-controls="subtitle-editor-settings-content" tabIndex={editorPanel === panel ? 0 : -1}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const direction = paneInlineDirection(event.currentTarget);
              const delta = (event.key === 'ArrowRight' ? 1 : -1) * direction;
              const next = event.key === 'Home' ? editorPanels[0]! : event.key === 'End' ? editorPanels.at(-1)!
                : editorPanels[(editorPanels.indexOf(panel) + delta + editorPanels.length) % editorPanels.length]!;
              setEditorPanel(next);
              document.getElementById(`subtitle-editor-settings-tab-${next}`)?.focus();
            }}
            onClick={() => setEditorPanel(panel)}>{editorPanelLabel(panel)}</button>)}
        </div>
        <fieldset disabled={props.editorSettings.disabled} id="subtitle-editor-settings-content" role="tabpanel" aria-labelledby={`subtitle-editor-settings-tab-${editorPanel}`}>
          {props.editorSettings[editorPanel]}
        </fieldset>
        {voiceSettingsStatus}
      </SubtitleEditorSettingsPanel> : null}
    </section>
  );
}

function SubtitleEditorSettingsPanel(props: {
  onInteract?(): void;
  open: boolean;
  title: string;
  context: string;
  children: ReactNode;
  actions: ReactNode;
  footer?: ReactNode;
  onClose(): void;
}) {
  const l = useLocalizedCopy();
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!props.open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const workspace = panel?.parentElement;
    closeRef.current?.focus();
    return () => {
      if (document.activeElement === document.body || panel?.contains(document.activeElement)) {
        const destination = trigger?.matches(':disabled') ? workspace?.querySelector<HTMLElement>('.subtitle-editor-back')
          : trigger && trigger !== document.body ? trigger : workspace?.querySelector<HTMLElement>('.subtitle-editor-settings-toggle');
        destination?.focus();
      }
    };
  }, [props.open]);
  return (
    <aside className="subtitle-editor-settings" id="subtitle-editor-settings-panel" ref={panelRef} hidden={!props.open}
      onPointerDownCapture={props.onInteract} onFocusCapture={props.onInteract}
      aria-label={props.title}>
      <header><div><h2>{props.title}</h2><p>{props.context}</p></div>
        {props.actions}
        <button ref={closeRef} type="button" className="subtitle-editor-settings-collapse" aria-label={l('收起设置', 'Collapse settings')}
          title={l('收起设置', 'Collapse settings')} aria-expanded={props.open} aria-controls="subtitle-editor-settings-panel"
          onClick={props.onClose}><PanelRightClose size={18} aria-hidden="true" /></button>
      </header>
      <div className="subtitle-editor-settings-body">{props.children}</div>
      {props.footer ? <footer>{props.footer}</footer> : null}
    </aside>
  );
}

function videoVariantFormatLabel(variant: VideoResultVariant, l: LocalizeCopy): string {
  return ({
    horizontal: l('横屏 16:9', 'Horizontal 16:9'),
    vertical: l('竖屏 9:16', 'Vertical 9:16'),
    dubbed: l('无字幕配音底片', 'Dubbed video without subtitles')
  } as const)[variant];
}

function videoVariantArtifactLabel(variant: VideoResultVariant, l: LocalizeCopy): string {
  return ({
    horizontal: l('横屏成片', 'Horizontal video'),
    vertical: l('竖屏成片', 'Vertical video'),
    dubbed: l('配音视频', 'Dubbed video')
  } as const)[variant];
}

function subtitleVariantLabel(variant: SubtitleResultVariant, l: LocalizeCopy): string {
  return variant === 'horizontal'
    ? l('横屏字幕', 'Horizontal subtitles')
    : l('竖屏字幕', 'Vertical subtitles');
}

function subtitleCueDisplayText(
  cue: SubtitleCue,
  translationPosition: SubtitleResultOutput['translationPosition']
): string {
  if (cue.sourceText === undefined) return cue.text;
  return translationPosition === 'bottom'
    ? `${cue.sourceText}\n${cue.text}`
    : `${cue.text}\n${cue.sourceText}`;
}

function localizeResultTab(label: string, l: LocalizeCopy): string {
  const labels: Record<string, string> = {
    '作品': 'Outputs',
    '字幕': 'Subtitles',
    '配音': 'Dubbing'
  };
  return l(label, labels[label] ?? label);
}

function emptyResultTitle(
  tab: 'video' | 'subtitles' | 'voice',
  status: VideoTranslationResultExecution['status'] | undefined,
  l: LocalizeCopy
): string {
  if (status === 'failed') return l('翻译任务失败', 'Translation failed');
  if (status === 'needs_input') return l('翻译任务等待处理', 'Translation needs your attention');
  if (status === 'canceled') return l('翻译任务已终止', 'Translation stopped');
  if (status === 'interrupted') return l('翻译任务已中断', 'Translation interrupted');
  if (status === 'queued') return ({
    video: l('翻译任务等待执行', 'Translation is queued'),
    subtitles: l('字幕等待生成', 'Subtitles are pending'),
    voice: l('配音等待生成', 'Dubbing is pending')
  })[tab];
  if (status === 'running') return ({
    video: l('翻译进行中', 'Translation in progress'),
    subtitles: l('字幕尚未就绪', 'Subtitles are not ready yet'),
    voice: l('配音尚未就绪', 'Dubbing is not ready yet')
  })[tab];
  return ({
    video: l('此版本暂无生成结果', 'No outputs available for this version'),
    subtitles: l('此版本尚未生成字幕', 'Subtitles have not been generated for this version'),
    voice: l('此版本尚未生成配音', 'Dubbing has not been generated for this version')
  })[tab];
}

function subtitleTimestampSeconds(value: string): number {
  return subtitleSeconds(value);
}

function groupSubtitleCues(cues: SubtitleCue[], variant: SubtitleResultVariant) {
  const groups: Array<Array<{ cue: SubtitleCue; index: number }>> = [];
  cues.forEach((cue, index) => {
    const previous = groups[groups.length - 1];
    const firstCue = previous?.[0]?.cue;
    const firstStart = subtitleTimestampSeconds(firstCue?.start ?? '');
    const firstEnd = subtitleTimestampSeconds(firstCue?.end ?? '');
    const start = subtitleTimestampSeconds(cue.start);
    const end = subtitleTimestampSeconds(cue.end);
    const sameTime = firstStart === start && firstEnd === end;
    if (variant === 'vertical' && previous !== undefined
      && Number.isFinite(firstStart) && Number.isFinite(firstEnd)
      && Number.isFinite(start) && Number.isFinite(end) && end > start
      && start >= firstStart && end <= firstEnd
      && (!sameTime || previous.length === 1)) {
      previous.push({ cue, index });
    } else {
      groups.push([{ cue, index }]);
    }
  });
  return groups;
}
