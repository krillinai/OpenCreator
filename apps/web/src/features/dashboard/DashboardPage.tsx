import { publicAssetUrl } from '../../app/public-asset-url.js';
import { useAppCapabilities } from '../../app/app-capabilities.js';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CreatorJob, CreatorJson, GatewayAccountState, OpenCreatorIssue } from '@opencreator/protocol';
import { OfficialModelMemoryContext, OfficialServicesContext } from './official-services.js';
import DashboardGenerationAccess from './DashboardGenerationAccess.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import type { PlatformConnectionsService } from '../../services/platform-connections-service.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { createLocalizedCopy } from '../../i18n/localized-copy.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import {
  Captions,
  Clapperboard,
  Download,
  FilePenLine,
  Image,
  ImagePlus,
  Languages,
  Mic2,
  PenLine,
  Newspaper,
  ServerOff,
  Sparkles,
  UserRound,
  WandSparkles,
  type LucideIcon
} from 'lucide-react';
import './dashboard.css';
import AutoClipWorkspace from './AutoClipWorkspace.js';
import CoverGeneratorWorkspace from './CoverGeneratorWorkspace.js';
import DigitalAvatarWorkspace from './DigitalAvatarWorkspace.js';
import DashboardGenerationComposer, {
  dashboardGenerationGroup,
  dashboardGenerationWorkspace,
  readPendingDashboardGenerationMode,
  type DashboardGenerationMode,
  type DashboardGenerationWorkspace
} from './DashboardGenerationComposer.js';
import DashboardImageCarousel from './DashboardImageCarousel.js';
import DashboardVideoDownloadCover from './DashboardVideoDownloadCover.js';
import type { GenerationHistoryType, PendingDownloadProbe } from './DashboardGenerationHistory.js';
import { generationHistoryTypeForWorkspace } from './generation-history-type.js';
import DashboardGenerationSession from './DashboardGenerationSession.js';
import ImageGenerationWorkspace from './ImageGenerationWorkspace.js';
import ShortVideoScriptWorkspace from './ShortVideoScriptWorkspace.js';
import SmartDubbingWorkspace from './SmartDubbingWorkspace.js';
import TranscriptionWorkspace from './TranscriptionWorkspace.js';
import XiaohongshuPostWorkspace from './XiaohongshuPostWorkspace.js';
import WechatArticleWorkspace from './WechatArticleWorkspace.js';
import VideoDownloadBatchWorkspace from './VideoDownloadBatchWorkspace.js';
import VideoTranslationWorkspace, { resultVersionsFromArtifacts } from './VideoTranslationWorkspace.js';
import VideoGenerationWorkspace from './VideoGenerationWorkspace.js';
import type { CreatorWebService } from '../../services/creator-service.js';
import { ApiClientError } from '../../runtime/errors.js';
import { createCreatorSnapshotSubscription, type CreatorConnectionState } from '../../runtime/creator-sse.js';
import { RuntimeRecoveryNotice } from '../../runtime/runtime-recovery.js';
import type { RuntimeDependenciesController } from '../../app/use-runtime-dependencies.js';
import { CreatorSessionProvider } from './creator-session-store.js';
import type {
  CreatorRuntimeWorkspace,
  CreatorSkillLaunch,
  CreatorWorkspace
} from './creator-workspace.js';
import {
  creatorTemplateForWorkspace,
  creatorTemplateVersionForWorkspace,
  creatorWorkspaceForTemplate,
  isVisibleCreatorWorkspace
} from './creator-workspace.js';
import type { VideoMetadataService } from '../../services/video-metadata-service.js';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';
import type { CreatorProjectType } from '../projects/project-types.js';
import { IssueList } from '../issues/IssuePresenter.js';
import { usePageIssueState } from '../issues/page-issue-state.js';
import { timePeriodGreeting } from '../conversation/ConversationEmptyState.js';

type DashboardCategory = '视频创作' | '图像创作' | '文案创作' | '音频处理' | '视频编辑' | '数字人';

type DashboardEntry = {
  title: string;
  description: string;
  prompt: string;
  category: DashboardCategory;
  icon: LucideIcon;
  badge?: 'NEW' | 'HOT' | 'LANGUAGE' | 'LABS';
  workspace?: CreatorWorkspace;
};

const creatorTools: DashboardEntry[] = [
  {
    title: '视频下载',
    description: '下载公开视频，或提取 MP3 音频',
    prompt: '帮我下载这个视频链接，支持 YouTube、Bilibili 等平台，并保存为可用的视频文件。',
    category: '视频编辑',
    icon: Download,
    workspace: 'video-download'
  },
  {
    title: '视频翻译',
    description: '影视级字幕 · 配音 · 唇形同步',
    prompt: '帮我把这段视频翻译成目标语言，保留原片语气，并生成匹配的字幕和配音。',
    category: '视频编辑',
    icon: Languages,
    badge: 'LANGUAGE',
    workspace: 'video-translation'
  },
  {
    title: '视频生成',
    description: '文字或参考图生成视频片段',
    prompt: '根据我的创意和参考素材生成一段 AI 视频，请先帮我梳理主体动作、镜头和画面风格。',
    category: '视频创作',
    icon: WandSparkles,
    workspace: 'video-generation'
  },
  {
    title: '图像生成',
    description: '生成创意图片与视觉素材',
    prompt: '根据我的创意生成一组图片，请先确认画面主体、风格、构图和使用场景。',
    category: '图像创作',
    icon: Image,
    workspace: 'image-generation'
  },
  {
    title: '文章写作',
    description: '公众号、X 等平台文章',
    prompt: '帮我根据内容灵感写一篇适合公众号、X 等平台发布的文章，先给出选题和大纲，再完成正文。',
    category: '文案创作',
    icon: Newspaper,
    badge: 'NEW',
    workspace: 'wechat-article'
  },
  {
    title: '视频切片',
    description: 'AI 识别长视频高光片段',
    prompt: '帮我从这段长视频中识别适合独立传播的高光片段，并生成多个短视频切片。',
    category: '视频编辑',
    icon: Clapperboard,
    badge: 'LABS',
    workspace: 'auto-clips'
  },
  {
    title: '封面生成',
    description: '生成视频与内容封面',
    prompt: '根据我的内容主题生成一张封面，请先规划标题层级、主体画面、构图和视觉风格。',
    category: '图像创作',
    icon: ImagePlus,
    workspace: 'cover-generator'
  },
  {
    title: '小红书帖子',
    description: '从主题和素材生成完整帖子',
    prompt: '帮我写一篇小红书帖子，请先确认主题、目标读者、内容类型和篇幅。',
    category: '文案创作',
    icon: PenLine,
    badge: 'NEW',
    workspace: 'xiaohongshu-post'
  },
  {
    title: '短视频脚本',
    description: '生成分段口播与画面建议',
    prompt: '帮我写一份短视频脚本，请先确认主题、目标受众、发布平台、时长和语气。',
    category: '文案创作',
    icon: FilePenLine,
    badge: 'NEW',
    workspace: 'short-video-script'
  },
  {
    title: '文本转语音',
    description: '自然音色与情绪表达',
    prompt: '帮我为这段内容制作配音，请根据使用场景优化文本、语速、停顿和情绪。',
    category: '音频处理',
    icon: Mic2,
    workspace: 'smart-dubbing'
  },
  {
    title: '视频转录',
    description: '视频语音转文字与 SRT 字幕',
    prompt: '帮我转录这个视频，保留原文并生成可下载的文本和 SRT 字幕。',
    category: '音频处理',
    icon: Captions,
    badge: 'NEW',
    workspace: 'transcription'
  },
  {
    title: '数字人口播',
    description: '快速制作专业口播',
    prompt: '帮我制作一支数字人口播视频，请先优化文案，再规划人物、声音和画面。',
    category: '数字人',
    icon: UserRound,
    workspace: 'digital-avatar'
  }
];

const categories = ['推荐', '视频创作', '视频编辑', '图像创作', '文案创作', '音频处理'] as const;
type CategoryFilter = typeof categories[number];
const recommendedTabWorkspaces = new Set<CreatorWorkspace>([
  'video-download',
  'video-translation',
  'video-generation',
  'image-generation'
]);

const creatorToolImages: Record<CreatorWorkspace, string> = {
  'video-translation': publicAssetUrl('dashboard/templates/video-translation-example.png'),
  'video-download': publicAssetUrl('dashboard/templates/video-download-cover.png'),
  'auto-clips': publicAssetUrl('dashboard/templates/intelligent-clipping-cover.png'),
  'smart-dubbing': publicAssetUrl('dashboard/templates/intelligent-clipping-cover.png'),
  'transcription': publicAssetUrl('dashboard/templates/video-localization.jpg'),
  'xiaohongshu-post': publicAssetUrl('dashboard/templates/image-generation-cover.png'),
  'short-video-script': publicAssetUrl('skill-market/examples/seedance-2-video-ad.png'),
  'wechat-article': publicAssetUrl('dashboard/templates/animated-story.jpg'),
  'digital-avatar': publicAssetUrl('dashboard/templates/digital-presenter.jpg'),
  'cover-generator': publicAssetUrl('dashboard/templates/peter-openclaw-cover.png'),
  'image-generation': publicAssetUrl('dashboard/templates/image-generation-cover.png'),
  'video-generation': publicAssetUrl('dashboard/templates/animated-story.jpg')
};

const creatorToolVideos: Partial<Record<CreatorWorkspace, string>> = {
  'video-generation': publicAssetUrl('dashboard/templates/seedance-2.5-demo.mp4'),
  'video-translation': publicAssetUrl('dashboard/templates/video-translation-demo.mp4')
};

const CREATOR_JOB_CREATE_ATTEMPT_TIMEOUT_MS = 4_000;
const CREATOR_JOB_CREATE_ATTEMPTS = 3;
const CREATOR_JOB_CREATE_RECOVERY_TIMEOUT_MS = 30_000;
const CREATOR_JOB_CREATION_STORAGE_PREFIX = 'opencreator.creator.pending-job:';

export default function DashboardPage(props: {
  onSelectPrompt?(prompt: string): void;
  renderStandaloneWorkspace?(workspace: DashboardGenerationWorkspace, tabs: ReactNode, mode: DashboardGenerationMode): ReactNode;
  onBackToHome?(): void;
  onWorkspaceModeChange?(active: boolean): void;
  onGenerationModeChange?(mode: DashboardGenerationMode): void;
  skillLaunch?: CreatorSkillLaunch;
  creatorServicesService?: CreatorServicesSettingsService | null;
  platformConnectionsService?: PlatformConnectionsService | null;
  gatewayState?: GatewayAccountState | null;
  gatewayAccountService?: GatewayAccountSettingsService | null;
  onGatewayStateChange?(state: GatewayAccountState): void;
  openExternal?(url: string): Promise<void> | void;
  videoMetadataService?: VideoMetadataService;
  workspace?: CreatorWorkspace;
  jobId?: string;
  returnTo?: 'projects';
  projectId?: string;
  creatorService?: CreatorWebService | null;
  runtimeDependencies?: RuntimeDependenciesController;
  onJobCreated?(job: CreatorJob): void;
  onOpenGenerationHistory?(): void;
  onAskIssue?(issue: OpenCreatorIssue, question: string): void;
  onCreateProject?(projectType: CreatorProjectType): boolean | void | Promise<boolean | void>;
  createProjectError?: string;
  historyView?: {
    initialType?: GenerationHistoryType;
    onBackCreation(): void;
    onTypeChange?(type: GenerationHistoryType): void;
    onOpenJob?(job: CreatorJob): void;
  };
  onWorkspaceNavigate?(
    workspace: CreatorWorkspace | null,
    jobId?: string,
    options?: { replace?: boolean }
  ): void;
}) {
  const { language, t } = useAppLanguage();
  const { allowedWorkspaces, defaultComposerWorkspace } = useAppCapabilities();
  const allowed = useCallback((workspace: CreatorWorkspace) =>
    allowedWorkspaces?.includes(workspace) ?? true, [allowedWorkspaces]);
  const l = useLocalizedCopy();
  const greeting = timePeriodGreeting(new Date());
  const accountNickname = props.gatewayState?.authState === 'signed_in'
    ? props.gatewayState.account?.email.split('@')[0]?.trim()
    : undefined;
  const greetingText = greetingWithNickname(t(`home.greeting.${greeting}`), accountNickname);
  const launchIssues = usePageIssueState('creator-launch');
  const [selectedWorkspace, setActiveWorkspace] = useState<CreatorWorkspace | null>(
    () => props.skillLaunch?.workspace ?? props.workspace ?? (props.historyView ? 'image-generation' : null)
  );
  const activeWorkspace = selectedWorkspace && allowed(selectedWorkspace) ? selectedWorkspace : null;
  const [activePromptHint, setActivePromptHint] = useState(
    () => props.skillLaunch?.promptHint
  );
  const generationJobIdsRef = useRef<Partial<Record<CreatorWorkspace, string>>>(
    props.workspace && props.jobId ? { [props.workspace]: props.jobId } : {}
  );
  const [activeJobId, setActiveJobId] = useState(props.jobId);
  const [showGenerationResult, setGenerationResultActive] = useState(props.workspace === 'image-generation' && props.jobId !== undefined);
  const generationResultActive = !props.renderStandaloneWorkspace && showGenerationResult;
  const [generationHistoryActive, setGenerationHistoryActive] = useState(Boolean(props.historyView));
  const [generationSessionActive, setGenerationSessionActive] = useState(false);
  const [historySubmission, setHistorySubmission] = useState<{ type: GenerationHistoryType }>();
  const [pendingDownloadProbe, setPendingDownloadProbe] = useState<PendingDownloadProbe>();
  const generationSessionReturnRef = useRef<{ workspace: CreatorWorkspace; jobId?: string }>();
  const historyJobRef = useRef<CreatorJob>();
  const generationHistoryOriginRef = useRef<{
    workspace: CreatorWorkspace;
    jobId?: string;
    creationWorkspace: CreatorWorkspace | null;
    creationJobId?: string;
    type: GenerationHistoryType;
    visibleCount?: number;
  } | undefined>(props.historyView ? {
    workspace: 'image-generation',
    creationWorkspace: null,
    type: props.historyView.initialType ?? 'all'
  } : undefined);
  const internalWorkspaceNavigationRef = useRef<CreatorWorkspace | undefined>(undefined);
  const [workspaceOrigin, setWorkspaceOrigin] = useState<'home' | 'dashboard'>(
    () => props.skillLaunch === undefined ? 'dashboard' : 'home'
  );
  const [category, setCategory] = useState<CategoryFilter>('推荐');
  const localize = (value: string) => createLocalizedCopy(language)(value, englishDashboardLabels[value] ?? value);
  const visibleCategories = useMemo(() => categories.filter(item => (
    item === '推荐'
      ? creatorTools.some(tool => (
          tool.workspace !== undefined
          && isVisibleCreatorWorkspace(tool.workspace)
          && allowed(tool.workspace)
          && recommendedTabWorkspaces.has(tool.workspace)
        ))
      : creatorTools.some(tool => (
          tool.workspace !== undefined
          && isVisibleCreatorWorkspace(tool.workspace)
          && allowed(tool.workspace)
          && tool.category === item
        ))
  )), [allowed]);
  const visibleTools = useMemo(() => creatorTools.filter(tool => {
    if (tool.workspace === undefined || !isVisibleCreatorWorkspace(tool.workspace) || !allowed(tool.workspace)) return false;
    return category === '推荐' ? recommendedTabWorkspaces.has(tool.workspace) : tool.category === category;
  }), [category, allowed]);
  const unifiedComposerActive = !generationResultActive && activeWorkspace !== null && [
    'video-translation', 'transcription', 'image-generation', 'cover-generator', 'video-generation', 'video-download', 'auto-clips', 'smart-dubbing', 'short-video-script'
  ].includes(activeWorkspace);

  useEffect(() => {
    if (props.createProjectError === undefined) launchIssues.resolveOperation('creator-launch.create-project');
    else launchIssues.captureOperationFailure(
      'creator-launch.create-project',
      new Error(props.createProjectError),
      l('新建项目失败，请重试。', 'Could not create the project. Try again.')
    );
  }, [
    l,
    launchIssues.captureOperationFailure,
    launchIssues.resolveOperation,
    props.createProjectError
  ]);

  useEffect(() => {
    props.onWorkspaceModeChange?.(activeWorkspace !== null && !unifiedComposerActive && !generationSessionActive);
    return () => props.onWorkspaceModeChange?.(false);
  }, [activeWorkspace, generationSessionActive, props.onWorkspaceModeChange, unifiedComposerActive]);

  useEffect(() => {
    if (props.skillLaunch?.workspace === undefined && internalWorkspaceNavigationRef.current !== undefined && internalWorkspaceNavigationRef.current === props.workspace) {
      internalWorkspaceNavigationRef.current = undefined;
      return;
    }
    internalWorkspaceNavigationRef.current = undefined;
    setPendingDownloadProbe(undefined);
    setGenerationResultActive(props.workspace === 'image-generation' && props.jobId !== undefined);
    setGenerationHistoryActive(Boolean(props.historyView));
    setGenerationSessionActive(false);
    if (props.skillLaunch?.workspace !== undefined) {
      setWorkspaceOrigin('home');
      setActiveWorkspace(props.skillLaunch.workspace);
      setActivePromptHint(props.skillLaunch.promptHint);
      return;
    }
    setWorkspaceOrigin('dashboard');
    setActiveWorkspace(props.workspace ?? (props.historyView ? 'image-generation' : null));
  }, [props.historyView !== undefined, props.skillLaunch?.promptHint, props.skillLaunch?.workspace, props.workspace]);

  useEffect(() => {
    setActiveJobId(props.jobId);
    if (props.workspace === undefined) {
      generationJobIdsRef.current = {};
      return;
    }
    if (props.jobId === undefined) delete generationJobIdsRef.current[props.workspace];
    else generationJobIdsRef.current[props.workspace] = props.jobId;
  }, [props.jobId, props.workspace]);

  useEffect(() => {
    const clipWorkspace = props.workspace === 'auto-clips';
    if ((!clipWorkspace && ((props.workspace !== 'video-generation' && props.workspace !== 'video-translation')
      || props.returnTo !== 'projects')) || !props.jobId || !props.creatorService) return;
    const controller = new AbortController();
    void props.creatorService.getJob(props.jobId, { signal: controller.signal }).then(({ job }) => {
      if (controller.signal.aborted) return;
      if (clipWorkspace) {
        if (job.templateId === 'auto-clip' && job.templateVersion >= 3
          && (job.status === 'failed' || job.status === 'needs_input')
          && [...job.stages].reverse().find(stage => stage.stageId === 'clip')?.status === 'failed') {
          setGenerationResultActive(true);
          setGenerationSessionActive(false);
        }
        return;
      }
      const hasActiveOrResumableTranslation = job.status === 'running'
        || job.stages.some(stage => ['subtitle', 'tts', 'render-horizontal', 'render-vertical'].includes(stage.stageId)
          && ['queued', 'running', 'canceled', 'interrupted'].includes(stage.status));
      setGenerationResultActive(props.workspace === 'video-generation'
        ? job.stages.some(stage => stage.stageId === 'generate')
        : hasActiveOrResumableTranslation
          || (job.status === 'failed' || job.status === 'needs_input')
            && job.stages.some(stage => stage.status === 'failed')
            && resultVersionsFromArtifacts(job.artifacts, job.state).length === 0);
      setGenerationSessionActive(false);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [props.creatorService, props.jobId, props.returnTo, props.workspace]);

  const resetCreationSession = (workspace: CreatorWorkspace | null) => {
    historyJobRef.current = undefined;
    setActiveJobId(undefined);
    if (workspace) delete generationJobIdsRef.current[workspace];
  };

  const closeWorkspace = () => {
    setPendingDownloadProbe(undefined);
    historyJobRef.current = undefined;
    const sessionReturn = generationSessionReturnRef.current;
    if (sessionReturn) {
      generationSessionReturnRef.current = undefined;
      setActiveWorkspace(sessionReturn.workspace);
      setActiveJobId(sessionReturn.jobId);
      setGenerationResultActive(true);
      setGenerationSessionActive(true);
      return;
    }
    if (generationSessionActive) {
      setGenerationSessionActive(false);
      setGenerationResultActive(false);
      resetCreationSession(activeWorkspace);
      props.onWorkspaceNavigate?.(activeWorkspace);
      return;
    }
    const historyOrigin = generationHistoryActive && generationResultActive ? generationHistoryOriginRef.current : undefined;
    if (historyOrigin) {
      setActiveWorkspace(historyOrigin.workspace);
      setActivePromptHint(undefined);
      setActiveJobId(historyOrigin.jobId);
      setGenerationResultActive(false);
      internalWorkspaceNavigationRef.current = historyOrigin.workspace !== props.workspace ? historyOrigin.workspace : undefined;
      props.onWorkspaceNavigate?.(historyOrigin.workspace, historyOrigin.jobId);
      return;
    }
    setActiveWorkspace(null);
    setActivePromptHint(undefined);
    setActiveJobId(undefined);
    setGenerationResultActive(false);
    setGenerationHistoryActive(false);
    if (workspaceOrigin === 'home') {
      props.onBackToHome?.();
    } else {
      props.onWorkspaceNavigate?.(null);
    }
  };

  const openWorkspace = (workspace: CreatorWorkspace, jobId?: string, generated = false, historyJob?: CreatorJob) => {
    if (!allowed(workspace)) return;
    setPendingDownloadProbe(undefined);
    historyJobRef.current = historyJob;
    setWorkspaceOrigin('dashboard');
    setActivePromptHint(undefined);
    setActiveJobId(jobId);
    setActiveWorkspace(workspace);
    setGenerationResultActive(generated);
    setGenerationSessionActive(generated && !generationHistoryActive);
    internalWorkspaceNavigationRef.current = workspace !== props.workspace ? workspace : undefined;
    props.onWorkspaceNavigate?.(workspace, jobId);
  };

  const openJobEditor = (workspace: CreatorWorkspace, job: CreatorJob) => {
    if (activeWorkspace) generationSessionReturnRef.current = { workspace: activeWorkspace, jobId: activeJobId };
    openWorkspace(workspace, job.id, true, job);
    setGenerationSessionActive(false);
  };

  const openNewAutoClip = () => {
    resetCreationSession('auto-clips');
    setGenerationHistoryActive(false);
    generationSessionReturnRef.current = undefined;
    openWorkspace('auto-clips');
  };

  const openGenerationHistory = () => {
    if (props.renderStandaloneWorkspace && props.onOpenGenerationHistory) {
      props.onOpenGenerationHistory();
      return;
    }
    setPendingDownloadProbe(undefined);
    setHistorySubmission(undefined);
    const workspace = activeWorkspace ?? 'image-generation';
    const jobId = generationJobIdsRef.current[workspace];
    generationHistoryOriginRef.current = {
      workspace,
      jobId,
      creationWorkspace: activeWorkspace,
      creationJobId: activeJobId,
      type: generationHistoryTypeForWorkspace(activeWorkspace)
    };
    setWorkspaceOrigin('dashboard');
    setActivePromptHint(undefined);
    setActiveWorkspace(workspace);
    setActiveJobId(jobId);
    setGenerationResultActive(false);
    setGenerationSessionActive(false);
    generationSessionReturnRef.current = undefined;
    setGenerationHistoryActive(true);
    internalWorkspaceNavigationRef.current = workspace !== props.workspace ? workspace : undefined;
    props.onWorkspaceNavigate?.(workspace, jobId);
  };

  const handleJobCreated = (workspace: CreatorRuntimeWorkspace, job: CreatorJob) => {
    setActiveJobId(job.id);
    props.onJobCreated?.(job);
    props.onWorkspaceNavigate?.(workspace, job.id, { replace: true });
  };

  const renderCreatorWorkspace = (
    workspace: CreatorRuntimeWorkspace,
    content: ReactNode,
    options?: { key?: string; jobId?: string; onJobCreated?(job: CreatorJob): void }
  ) => {
    if (!props.projectId || !props.creatorService) {
      return (
        <CreatorRuntimeBlocker
          reason={props.creatorService ? 'project' : 'runtime'}
          onBack={closeWorkspace}
        />
      );
    }
    return (
      <CreatorWorkspaceSession
        key={options?.key}
        projectId={props.projectId}
        service={props.creatorService}
        templateId={creatorTemplateForWorkspace(workspace)}
        templateVersion={creatorTemplateVersionForWorkspace(workspace)}
        jobId={options ? options.jobId : activeJobId}
        initialJob={historyJobRef.current}
        onJobCreated={job => options?.onJobCreated ? options.onJobCreated(job) : handleJobCreated(workspace, job)}
        onAskIssue={props.onAskIssue}
        onBack={closeWorkspace}
      >
        <DashboardGenerationAccess
          gatewayState={props.gatewayState}
          gatewayAccountService={props.gatewayAccountService}
          onGatewayStateChange={props.onGatewayStateChange}
          openExternal={props.openExternal}
        >
          <OfficialModelMemoryContext.Provider value={props.gatewayAccountService?.rememberTaskModel ? {
            service: { getState: props.gatewayAccountService.getState, rememberTaskModel: props.gatewayAccountService.rememberTaskModel },
            onStateChange: props.onGatewayStateChange
          } : null}>
            <OfficialServicesContext.Provider value={props.gatewayState}>{content}</OfficialServicesContext.Provider>
          </OfficialModelMemoryContext.Provider>
        </DashboardGenerationAccess>
      </CreatorWorkspaceSession>
    );
  };

  const renderEmbeddedGenerationWorkspace = (
    workspace: DashboardGenerationWorkspace,
    tabs: ReactNode,
    mode: DashboardGenerationMode
  ) => {
    if (props.renderStandaloneWorkspace) return props.renderStandaloneWorkspace(workspace, tabs, mode);
    const onGenerated = (jobId?: string) => {
      if (jobId) generationJobIdsRef.current[workspace] = jobId;
      if (generationHistoryActive && !generationResultActive) {
        setHistorySubmission({ type: generationHistoryTypeForWorkspace(workspace) });
        return;
      }
      openWorkspace(workspace, jobId ?? generationJobIdsRef.current[workspace], true);
    };
    return renderCreatorWorkspace(workspace, workspace === 'image-generation' ? (
      <ImageGenerationWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ) : workspace === 'cover-generator' ? (
      <CoverGeneratorWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ) : workspace === 'video-generation' ? (
      <VideoGenerationWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ) : workspace === 'video-translation' ? (
      <VideoTranslationWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        initialDubbing={mode === 'voiceover' ? true : mode === 'translation-subtitles' ? false : undefined}
        initialComposeVideo={mode === 'voiceover' ? true : mode === 'translation-subtitles' ? false : undefined}
        runtimeDependencies={props.runtimeDependencies}
        openSourceCover={props.creatorService?.openProjectCover}
        videoMetadataService={props.videoMetadataService}
        creatorServicesService={props.creatorServicesService}
        platformConnectionsService={props.platformConnectionsService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        backToParentOnExit={props.returnTo === 'projects'}
        onBack={closeWorkspace}
      />
    ) : workspace === 'smart-dubbing' ? (
      <SmartDubbingWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ) : workspace === 'transcription' ? (
      <TranscriptionWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ) : workspace === 'auto-clips' ? (
      <AutoClipWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        startInResults={generationResultActive && !generationSessionActive && !generationHistoryActive}
        onNewClip={openNewAutoClip}
        onGenerated={onGenerated}
        service={props.creatorService!}
        gatewayAccountService={props.gatewayAccountService}
        videoMetadataService={props.videoMetadataService}
        onBack={closeWorkspace}
      />
    ) : workspace === 'short-video-script' ? (
      <ShortVideoScriptWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={onGenerated}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ) : (
      <VideoDownloadBatchWorkspace
        embedded
        embeddedTabs={tabs}
        forceComposer={generationSessionActive || generationHistoryActive}
        onGenerated={job => {
          onGenerated(job.id);
          if (!generationHistoryActive) setHistorySubmission({ type: 'video' });
          const probe = job.stages.at(-1);
          if (probe?.stageId === 'probe') {
            setPendingDownloadProbe({ projectId: job.projectId, jobId: job.id, stageRunId: probe.id });
          }
        }}
        service={props.creatorService!}
        runtimeDependencies={props.runtimeDependencies}
        platformConnectionsService={props.platformConnectionsService}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ), {
      key: `${workspace}:${activeJobId ?? 'new'}`,
      jobId: generationJobIdsRef.current[workspace],
      onJobCreated: job => {
        generationJobIdsRef.current[workspace] = job.id;
        props.onJobCreated?.(job);
      }
    });
  };

  const unifiedGenerationModes: Partial<Record<CreatorWorkspace, DashboardGenerationMode>> = {
    'video-translation': 'translation',
    transcription: 'transcription',
    'image-generation': 'image',
    'cover-generator': 'cover',
    'video-generation': 'video',
    'video-download': 'download',
    'auto-clips': 'clips',
    'smart-dubbing': 'speech',
    'short-video-script': 'script'
  };
  const pendingGenerationMode = unifiedComposerActive
    ? readPendingDashboardGenerationMode()
    : undefined;
  const initialGenerationMode = activeWorkspace === null || (generationResultActive && !generationSessionActive)
    ? undefined
    : pendingGenerationMode !== undefined && dashboardGenerationWorkspace(pendingGenerationMode) === activeWorkspace
      ? pendingGenerationMode
      : unifiedGenerationModes[activeWorkspace];
  if ((generationSessionActive || (generationHistoryActive && !generationResultActive)) && initialGenerationMode !== undefined && activeWorkspace !== null && props.projectId && props.creatorService) {
    return <DashboardGenerationSession
      onResumeCreating={() => setPendingDownloadProbe(undefined)}
      history={{
        projectId: props.projectId,
        service: props.creatorService,
        initialType: generationHistoryActive ? generationHistoryOriginRef.current?.type : generationHistoryTypeForWorkspace(activeWorkspace),
        submittedTask: historySubmission,
        autoOpenDownload: pendingDownloadProbe,
        initialVisibleCount: generationHistoryActive ? generationHistoryOriginRef.current?.visibleCount : undefined,
        onViewChange: view => {
          if (generationHistoryOriginRef.current) generationHistoryOriginRef.current = { ...generationHistoryOriginRef.current, ...view };
          if (generationHistoryActive && view.type !== (props.historyView?.initialType ?? 'all')) props.historyView?.onTypeChange?.(view.type);
        },
        onBackCreation: props.historyView ? props.historyView.onBackCreation : generationHistoryActive ? () => {
          setPendingDownloadProbe(undefined);
          setHistorySubmission(undefined);
          const creationWorkspace = generationHistoryOriginRef.current ? generationHistoryOriginRef.current.creationWorkspace : activeWorkspace;
          setActiveWorkspace(creationWorkspace);
          setGenerationResultActive(false);
          setGenerationHistoryActive(false);
          resetCreationSession(creationWorkspace);
          internalWorkspaceNavigationRef.current = creationWorkspace !== null && creationWorkspace !== props.workspace ? creationWorkspace : undefined;
          props.onWorkspaceNavigate?.(creationWorkspace);
        } : closeWorkspace,
        onOpenJob: job => {
          setPendingDownloadProbe(undefined);
          if (props.historyView?.onOpenJob) {
            props.historyView.onOpenJob(job);
            return;
          }
          const workspace = creatorWorkspaceForTemplate(job.templateId);
          if (workspace === undefined) return;
          if (generationHistoryActive) openWorkspace(workspace, job.id, true, job);
          else openJobEditor(workspace, job);
        }
      }}
      composer={{
        showExtendedModes: true,
        initialMode: initialGenerationMode,
        modeGroup: dashboardGenerationGroup(initialGenerationMode),
        onModeChange: props.onGenerationModeChange,
        onOpenHistory: openGenerationHistory,
        renderWorkspace: renderEmbeddedGenerationWorkspace
      }}
    />;
  }

  if (initialGenerationMode !== undefined && activeWorkspace !== null) {
    return (
      <main className="opencreator-scroll-page creator-tools-page dashboard-unified-workspace-page">
        <div className="opencreator-page-content creator-tools-page-inner dashboard-unified-workspace-content">
          <DashboardGenerationComposer
            showExtendedModes
            initialMode={initialGenerationMode}
            modeGroup={dashboardGenerationGroup(initialGenerationMode)}
            onModeChange={props.onGenerationModeChange}
            onOpenHistory={openGenerationHistory}
            renderWorkspace={renderEmbeddedGenerationWorkspace}
          />
        </div>
      </main>
    );
  }

  if (activeWorkspace === 'video-translation') {
    return renderCreatorWorkspace('video-translation', (
      <VideoTranslationWorkspace
        runtimeDependencies={props.runtimeDependencies}
        promptHint={activePromptHint}
        openSourceCover={props.creatorService?.openProjectCover}
        videoMetadataService={props.videoMetadataService}
        creatorServicesService={props.creatorServicesService}
        platformConnectionsService={props.platformConnectionsService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        backToParentOnExit={props.returnTo === 'projects' || generationSessionReturnRef.current !== undefined || (generationHistoryActive && generationResultActive)}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'video-download') {
    return renderCreatorWorkspace('video-download', (
      <VideoDownloadBatchWorkspace
        service={props.creatorService!}
        promptHint={activePromptHint}
        runtimeDependencies={props.runtimeDependencies}
        platformConnectionsService={props.platformConnectionsService}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'smart-dubbing') {
    return renderCreatorWorkspace('smart-dubbing', (
      <SmartDubbingWorkspace
        promptHint={activePromptHint}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'transcription') {
    return renderCreatorWorkspace('transcription', (
      <TranscriptionWorkspace
        promptHint={activePromptHint}
        creatorServicesService={props.creatorServicesService}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'xiaohongshu-post') {
    return renderCreatorWorkspace('xiaohongshu-post', (
      <XiaohongshuPostWorkspace
        promptHint={activePromptHint}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'wechat-article') {
    return renderCreatorWorkspace('wechat-article', (
      <WechatArticleWorkspace
        promptHint={activePromptHint}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'short-video-script') {
    return renderCreatorWorkspace('short-video-script', (
      <ShortVideoScriptWorkspace
        promptHint={activePromptHint}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'image-generation') {
    return renderCreatorWorkspace('image-generation', (
      <ImageGenerationWorkspace
        promptHint={activePromptHint}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'video-generation') {
    return renderCreatorWorkspace('video-generation', (
      <VideoGenerationWorkspace
        promptHint={activePromptHint}
        onGenerated={() => {
          if (props.returnTo === 'projects') props.onWorkspaceNavigate?.(null);
          else openGenerationHistory();
        }}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'digital-avatar') {
    return (
      <DigitalAvatarWorkspace
        promptHint={activePromptHint}
        onBack={closeWorkspace}
      />
    );
  }

  if (activeWorkspace === 'auto-clips') {
    return renderCreatorWorkspace('auto-clips', (
      <AutoClipWorkspace
        promptHint={activePromptHint}
        startInResults={generationResultActive && !generationSessionActive}
        gatewayAccountService={props.gatewayAccountService}
        videoMetadataService={props.videoMetadataService}
        onNewClip={openNewAutoClip}
        onRetryStarted={() => {
          if (props.returnTo === 'projects' || (generationHistoryActive && generationHistoryOriginRef.current)) closeWorkspace();
          else (props.onOpenGenerationHistory ?? openGenerationHistory)();
        }}
        onBack={closeWorkspace}
      />
    ));
  }

  if (activeWorkspace === 'cover-generator') {
    return renderCreatorWorkspace('cover-generator', (
      <CoverGeneratorWorkspace
        promptHint={activePromptHint}
        creatorServicesService={props.creatorServicesService}
        gatewayAccountService={props.gatewayAccountService}
        onGatewayStateChange={props.onGatewayStateChange}
        onBack={closeWorkspace}
      />
    ));
  }

  return (
    <main className="opencreator-scroll-page creator-tools-page">
      <div className="opencreator-page-content creator-tools-page-inner">
        <div className="dashboard-primary">
          <header className="creator-tools-page-header">
            <h1>{greetingText}</h1>
            <p>{t('home.question')}</p>
          </header>
          <IssueList issues={launchIssues.issues} onDismiss={launchIssues.dismissIssue} />

          <DashboardGenerationComposer
            initialMode={defaultComposerWorkspace && allowed(defaultComposerWorkspace)
              ? unifiedGenerationModes[defaultComposerWorkspace] : undefined}
            onModeChange={props.onGenerationModeChange}
            onOpenHistory={openGenerationHistory}
            renderWorkspace={renderEmbeddedGenerationWorkspace}
          />
        </div>

        <section className="dashboard-directory" aria-label={t('dashboard.apps')}>
          <div className="dashboard-directory-controls">
            <div
              className="dashboard-category-tabs"
              role="tablist"
              aria-label={t('dashboard.categories')}
            >
              {visibleCategories.map(item => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === item}
                  key={item}
                  onClick={() => setCategory(item)}
                >
                  {localize(item)}
                </button>
              ))}
            </div>
          </div>

          <div className="dashboard-app-grid">
            {visibleTools.map(({ title, description, prompt, icon: Icon, badge, workspace }) => {
              const image = workspace ? creatorToolImages[workspace] : undefined;
              const video = workspace ? creatorToolVideos[workspace] : undefined;
              return (
                <button
                  className="dashboard-app-card"
                  data-has-image={image ? 'true' : 'false'}
                  type="button"
                  key={title}
                  onClick={() => workspace ? openWorkspace(workspace) : props.onSelectPrompt?.(prompt)}
                >
                  {video ? (
                    <span className="dashboard-app-media">
                      <video
                        src={video}
                        poster={image}
                        autoPlay
                        muted
                        loop
                        playsInline
                        preload="metadata"
                        aria-label={workspace === 'video-translation'
                          ? l('视频翻译示例', 'Video translation example')
                          : l('视频生成示例', 'Video generation example')}
                      />
                    </span>
                  ) : workspace === 'video-download' ? <DashboardVideoDownloadCover /> : workspace === 'image-generation' ? <DashboardImageCarousel /> : image ? (
                    <span className="dashboard-app-media"><img src={image} alt="" /></span>
                  ) : (
                    <span className="dashboard-app-icon">
                      <Icon size={19} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                  )}
                  <span className="dashboard-app-copy">
                    <span className="dashboard-app-title">
                      <strong>{localize(title)}</strong>
                      {badge && badge !== 'LANGUAGE' ? (
                        <small data-badge={badge === 'LABS' ? 'experimental' : undefined}>
                          {badge === 'LABS' ? l('实验性', 'Labs') : badge}
                        </small>
                      ) : null}
                    </span>
                    {badge === 'LANGUAGE'
                      ? <span className="dashboard-app-badges">
                        <span className="dashboard-app-badge">{l('120+ 语言互译', '120+ Languages')}</span>
                        <span className="dashboard-app-badge">{l('影视级字幕', 'Hollywood Subtitles')}</span>
                      </span>
                      : workspace === 'video-generation' || workspace === 'image-generation' ? null : <span>{localize(description)}</span>}
                    {workspace === 'video-generation' || workspace === 'image-generation' ? <span className="dashboard-app-badges">
                      {(workspace === 'video-generation'
                        ? ['Seedance', 'Veo', 'Kling']
                        : ['GPT Images', 'Seedream', 'Nano Banana']
                      ).map(model => <span className="dashboard-app-badge" key={model}>{model}</span>)}
                    </span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}

function CreatorRuntimeBlocker(props: {
  reason: 'runtime' | 'project';
  onBack(): void;
}) {
  const l = useLocalizedCopy();
  const runtimeMissing = props.reason === 'runtime';
  return (
    <main className="creator-workspace-page creator-runtime-blocker-page">
      <section className="creator-runtime-blocker" role="alert">
        <span aria-hidden="true"><ServerOff size={24} strokeWidth={1.7} /></span>
        <div>
          <h1>{runtimeMissing
            ? l('本地创作服务未连接', 'Local creator service is disconnected')
            : l('请先选择一个项目', 'Select a project first')}</h1>
          <p>{runtimeMissing
            ? l('视频翻译等创作工具必须连接真实 Runtime，当前不会生成替代结果。', 'Creator tools require the real Runtime. Substitute results will not be generated.')
            : l('创作任务和产出需要保存到项目中，选择项目后再进入工具。', 'Creator jobs and outputs must belong to a project.')}</p>
        </div>
        <button type="button" onClick={props.onBack}>{l('返回工作台', 'Back to Dashboard')}</button>
      </section>
    </main>
  );
}

function CreatorWorkspaceSession(props: {
  projectId: string;
  service: CreatorWebService;
  templateId: string;
  templateVersion: number;
  jobId?: string;
  initialJob?: CreatorJob;
  children: ReactNode;
  onJobCreated(job: CreatorJob): void;
  onAskIssue?(issue: OpenCreatorIssue, question: string): void;
  onBack(): void;
}) {
  const l = useLocalizedCopy();
  const historyJob = props.initialJob !== undefined
    && props.initialJob.id === props.jobId
    && props.initialJob.projectId === props.projectId
    && props.initialJob.templateId === props.templateId
      ? props.initialJob : undefined;
  const [job, setJob] = useState<CreatorJob | undefined>(() => props.jobId === undefined
    ? createPendingCreatorJob(props.projectId, props.templateId, props.templateVersion)
    : historyJob);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [restoreConnection, setRestoreConnection] = useState<CreatorConnectionState>({ status: 'connecting', attempt: 0 });
  const pageIssues = usePageIssueState('creator-launch');
  const jobRef = useRef(job);
  const mountedRef = useRef(false);
  const onJobCreatedRef = useRef(props.onJobCreated);
  const creationRequestsRef = useRef(new Map<string, Promise<CreatorJob>>());
  const capturedCreationFailureRef = useRef(new WeakSet<object>());
  const announcedCreatedJobIdsRef = useRef(new Set<string>());
  const creationIdentityRef = useRef<{ scope: string; key: string }>();
  const createdJobIdRef = useRef<string>();
  const previousRouteJobIdRef = useRef(props.jobId);
  jobRef.current = job;
  onJobCreatedRef.current = props.onJobCreated;

  const creationScope = `${props.projectId}:${props.templateId}:${props.templateVersion}`;
  const startedAnotherNewSession = props.jobId === undefined
    && previousRouteJobIdRef.current !== undefined;
  if (
    props.jobId === undefined
    && (creationIdentityRef.current?.scope !== creationScope || startedAnotherNewSession)
  ) {
    creationIdentityRef.current = {
      scope: creationScope,
      key: readOrCreateCreatorJobCreationKey(
        props.projectId,
        props.templateId,
        props.templateVersion
      )
    };
    createdJobIdRef.current = undefined;
  }
  previousRouteJobIdRef.current = props.jobId;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const ensureJob = useCallback(async (state: Record<string, CreatorJson>): Promise<CreatorJob> => {
    const currentJob = jobRef.current;
    if (currentJob !== undefined && !isPendingCreatorJob(currentJob)) return currentJob;

    const creationKey = creationIdentityRef.current?.key
      ?? readOrCreateCreatorJobCreationKey(
        props.projectId,
        props.templateId,
        props.templateVersion
      );
    const requestKey = `create:${creationKey}`;
    let request = creationRequestsRef.current.get(requestKey);
    if (request === undefined) {
      request = createCreatorJobWithRecovery(props.service, {
        projectId: props.projectId,
        templateId: props.templateId,
        templateVersion: currentJob?.templateVersion,
        creationKey,
        state
      });
      creationRequestsRef.current.set(requestKey, request);
      void request.catch(() => {
        if (creationRequestsRef.current.get(requestKey) === request) {
          creationRequestsRef.current.delete(requestKey);
        }
      });
    }

    let next: CreatorJob;
    try {
      next = await request;
      pageIssues.resolveOperation('creator-launch.create-job');
    } catch (cause) {
      if (typeof cause === 'object' && cause !== null) capturedCreationFailureRef.current.add(cause);
      pageIssues.captureOperationFailure(
        'creator-launch.create-job',
        cause,
        l('无法创建创作项目，请检查 Runtime 连接后再次启动。', 'Could not create the creator project. Check the Runtime connection and start it again.')
      );
      throw cause;
    }
    if (next.projectId !== props.projectId) {
      throw new Error('Creator job does not belong to the active project');
    }
    if (next.templateId !== props.templateId) {
      throw new Error('Creator job does not match the active template');
    }
    if (!mountedRef.current) return next;
    createdJobIdRef.current = next.id;
    jobRef.current = next;
    setJob(next);
    if (!announcedCreatedJobIdsRef.current.has(next.id)) {
      announcedCreatedJobIdsRef.current.add(next.id);
      clearCreatorJobCreationKey(
        props.projectId,
        props.templateId,
        props.templateVersion,
        creationKey
      );
      onJobCreatedRef.current(next);
    }
    return next;
  }, [
    l,
    pageIssues.captureOperationFailure,
    pageIssues.resolveOperation,
    props.projectId,
    props.service,
    props.templateId,
    props.templateVersion
  ]);

  useEffect(() => {
    let canceled = false;
    if (props.jobId === undefined) {
      pageIssues.resolveOperation('creator-launch.restore-job');
      setJob(current => (
        current !== undefined
        && isPendingCreatorJob(current)
        && current.projectId === props.projectId
        && current.templateId === props.templateId
        && current.templateVersion === props.templateVersion
          ? current
          : createPendingCreatorJob(
              props.projectId,
              props.templateId,
              props.templateVersion
            )
      ));
      return () => { canceled = true; };
    }

    if (props.jobId !== createdJobIdRef.current) createdJobIdRef.current = undefined;
    if (jobRef.current?.id === props.jobId) return;
    if (historyJob !== undefined) {
      pageIssues.resolveOperation('creator-launch.restore-job');
      setJob(historyJob);
      return;
    }
    const jobId = props.jobId;
    setJob(current => current?.id === props.jobId ? current : undefined);
    const subscription = createCreatorSnapshotSubscription<CreatorJob>({
      loadSnapshot: async options => {
        const next = (await props.service.getJob(jobId, options)).job;
        if (next.projectId !== props.projectId || next.templateId !== props.templateId) {
          throw new ApiClientError({ status: 409, code: 'CREATOR_SESSION_MISMATCH', message: 'This creation project does not match the current working directory or template' });
        }
        return next;
      },
      subscribe: () => ({ close() {} }),
      onSnapshot(next) {
        if (canceled) return;
        pageIssues.resolveOperation('creator-launch.restore-job');
        setJob(next);
        subscription.close();
      },
      onState(next) {
        if (canceled) return;
        setRestoreConnection(next);
        if (next.status === 'failed') {
          pageIssues.captureOperationFailure(
            'creator-launch.restore-job', next.error,
            l('无法恢复创作项目，请重试。', 'Could not restore the creator project. Try again.'),
            { retryable: true }
          );
        }
      }
    });
    void subscription.start();
    return () => {
      canceled = true;
      subscription.close();
    };
  }, [
    l,
    historyJob,
    loadAttempt,
    pageIssues.captureOperationFailure,
    pageIssues.resolveOperation,
    props.jobId,
    props.projectId,
    props.service,
    props.templateId,
    props.templateVersion
  ]);

  const restoreIssue = pageIssues.issues.some(issue => issue.operation === 'creator-launch.restore-job');
  if (restoreIssue) {
    return (
      <main className="creator-workspace-loading">
        <RuntimeRecoveryNotice blocking session={restoreConnection} onRetrySession={async () => setLoadAttempt(attempt => attempt + 1)} />
        <IssueList
          issues={pageIssues.issues}
          actions={{ retryOperations: {
            'creator-launch.restore-job': () => setLoadAttempt(attempt => attempt + 1)
          } }}
          onDismiss={pageIssues.dismissIssue}
        />
        <div className="creator-workspace-loading-actions">
          <button type="button" onClick={props.onBack}>{l('返回工作台', 'Back to Dashboard')}</button>
        </div>
      </main>
    );
  }
  if (!job) {
    return (
      <main className="creator-workspace-loading" aria-busy="true">
        {l('正在恢复创作项目', 'Restoring creator project')}
        <RuntimeRecoveryNotice blocking session={restoreConnection} onRetrySession={async () => setLoadAttempt(attempt => attempt + 1)} />
      </main>
    );
  }
  const creationKey = creationIdentityRef.current?.key;
  const providerKey = isPendingCreatorJob(job) || createdJobIdRef.current === job.id
    ? `create:${creationKey ?? creationScope}`
    : `job:${job.id}`;
  return (
    <CreatorSessionProvider
      key={providerKey}
      initialJob={job}
      service={props.service}
      ensureJob={ensureJob}
      externalIssues={pageIssues.issues}
      onAskPendingIssue={props.onAskIssue}
      onPreJobFailure={(operation, cause, fallbackMessage) => {
        if (typeof cause === 'object' && cause !== null && capturedCreationFailureRef.current.has(cause)) return;
        pageIssues.captureOperationFailure(operation, cause, fallbackMessage);
      }}
    >
      {props.children}
    </CreatorSessionProvider>
  );
}

function createPendingCreatorJob(
  projectId: string,
  templateId: string,
  templateVersion: number
): CreatorJob {
  const now = new Date().toISOString();
  return {
    id: `pending:${projectId}:${templateId}`,
    projectId,
    templateId,
    templateVersion,
    status: 'draft',
    revision: 0,
    state: {},
    presetOrigin: null,
    agentThreadId: null,
    stages: [],
    artifacts: [],
    providerRequests: [],
    activities: [],
    createdAt: now,
    updatedAt: now
  };
}

function isPendingCreatorJob(job: CreatorJob): boolean {
  return job.id.startsWith('pending:');
}

export async function createCreatorJobWithRecovery(
  service: CreatorWebService,
  request: Parameters<CreatorWebService['createJob']>[0]
): Promise<CreatorJob> {
  let lastError: unknown;
  const inFlightRequests: Promise<CreatorJob>[] = [];
  for (let attempt = 0; attempt < CREATOR_JOB_CREATE_ATTEMPTS; attempt += 1) {
    const requestWork = service.createJob(request).then(
      response => response.job,
      error => {
        lastError = error;
        throw error;
      }
    );
    inFlightRequests.push(requestWork);
    try {
      return await withTimeout(
        firstSuccessfulCreatorJob(inFlightRequests, () => lastError),
        CREATOR_JOB_CREATE_ATTEMPT_TIMEOUT_MS
      );
    } catch (error) {
      lastError = error;
      if (error instanceof ApiClientError && error.status !== 0) throw error;
      if (attempt + 1 < CREATOR_JOB_CREATE_ATTEMPTS) {
        await waitForRetry(250 * (attempt + 1));
      }
    }
  }
  try {
    return await withTimeout(
      firstSuccessfulCreatorJob(inFlightRequests, () => lastError),
      CREATOR_JOB_CREATE_RECOVERY_TIMEOUT_MS
    );
  } catch (error) {
    throw lastError ?? error;
  }
}

function firstSuccessfulCreatorJob(
  requests: Promise<CreatorJob>[],
  readLastError: () => unknown
): Promise<CreatorJob> {
  return Promise.any(requests).catch(error => {
    throw readLastError() ?? error;
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(new Error('Creator job creation request timed out')),
      timeoutMs
    );
    promise.then(
      value => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      error => {
        window.clearTimeout(timeout);
        reject(error);
      }
    );
  });
}

function waitForRetry(delayMs: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, delayMs));
}

function readOrCreateCreatorJobCreationKey(
  projectId: string,
  templateId: string,
  templateVersion: number
): string {
  const storageKey = creatorJobCreationStorageKey(projectId, templateId, templateVersion);
  try {
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
  } catch {
    // Continue with an in-memory key when session storage is unavailable.
  }
  const key = `creator_create_${createCreationKeySuffix()}`;
  try {
    window.sessionStorage.setItem(storageKey, key);
  } catch {
    // The caller still keeps the generated key in component memory.
  }
  return key;
}

function clearCreatorJobCreationKey(
  projectId: string,
  templateId: string,
  templateVersion: number,
  expectedKey?: string
): void {
  const storageKey = creatorJobCreationStorageKey(projectId, templateId, templateVersion);
  try {
    if (
      expectedKey === undefined
      || window.sessionStorage.getItem(storageKey) === expectedKey
    ) {
      window.sessionStorage.removeItem(storageKey);
    }
  } catch {
    // Session storage is only a recovery aid.
  }
}

function creatorJobCreationStorageKey(
  projectId: string,
  templateId: string,
  templateVersion: number
): string {
  return [
    CREATOR_JOB_CREATION_STORAGE_PREFIX,
    encodeURIComponent(projectId),
    ':',
    encodeURIComponent(templateId),
    ':',
    templateVersion
  ].join('');
}

function createCreationKeySuffix(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

const englishDashboardLabels: Record<string, string> = {
  推荐: 'Recommended',
  全部: 'All',
  内容创作: 'Content Creation',
  视频创作: 'Video Creation',
  图像创作: 'Image Creation',
  文案创作: 'Writing',
  音频处理: 'Audio',
  视频编辑: 'Video Editing',
  数字人: 'Avatars',
  火柴人动画: 'Stick Figure Animation',
  视频翻译配音: 'Translate & Dub Video',
  数字人口播: 'Digital Avatar',
  视频翻译: 'Video Translation & Dubbing',
  文章写作: 'Article Writer',
  '公众号、X 等平台文章': 'Articles for WeChat, X, and more',
  '影视级字幕 · 配音 · 唇形同步': 'Cinematic subtitles & dubbing',
  视频生成: 'Video Generation',
  文字或参考图生成视频片段: 'Generate video clips from text or a reference image',
  快速制作专业口播: 'Create professional presenter videos quickly',
  '角色、分镜与完整动画': 'Characters, storyboards, and animation',
  自动剪辑: 'Auto Clips',
  语义识别与高光切片: 'Semantic detection and highlight clips',
  短视频脚本: 'Short Video Script',
  生成分段口播与画面建议: 'Generate timed narration and visual suggestions',
  视频切片: 'Video Clips',
  'AI 识别长视频高光片段': 'Find the strongest moments in long videos with AI',
  文本转语音: 'Text to Speech',
  视频转录: 'Video Transcription',
  '视频语音转文字与 SRT 字幕': 'Turn video speech into text and SRT subtitles',
  小红书帖子: 'Xiaohongshu Posts',
  从主题和素材生成完整帖子: 'Turn a topic or source material into a complete post',
  自然音色与情绪表达: 'Natural voices with expressive delivery',
  图像生成: 'Image Generation',
  生成创意图片与视觉素材: 'Generate images and visual assets',
  封面生成: 'Thumbnail Generator',
  生成视频与内容封面: 'Create thumbnails for videos and content',
  视频下载: 'Video Downloader',
  '下载公开视频，或提取 MP3 音频': 'Download public videos or extract MP3 audio'
};

function greetingWithNickname(greeting: string, nickname?: string): string {
  if (!nickname) return greeting;
  const comma = Math.max(greeting.lastIndexOf(','), greeting.lastIndexOf('，'));
  if (comma < 0) return `${greeting}, ${nickname}`;
  const spacing = greeting.slice(comma + 1).match(/^\s*/)?.[0] ?? '';
  return `${greeting.slice(0, comma + 1)}${spacing}${nickname}`;
}
