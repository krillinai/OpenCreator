import { gatewayModelDisplayName, gatewayModelIdMatches, gatewayModelReady } from '@opencreator/protocol';
import {
  creatorPromptMaxLength,
  defaultVideoGenerationModels,
  gatewayVideoSizes,
  googleOmniVideoDurations,
  googleOmniVideoSizes,
  isPublicErrorFacts,
  readCreatorResultSnapshots,
  sanitizePublicErrorFacts,
  type CreatorArtifact,
  type CreatorJson,
  type CreatorServicesConfig,
  type CreatorServicesCredentialField,
  type CreatorStageRun,
  type GatewayAccountState,
  type GatewayModel,
  type GatewayVideoCatalog,
  type PublicErrorFacts,
  type VideoGenerationDuration,
  type VideoGenerationProvider,
  type VideoGenerationSize
} from '@opencreator/protocol';
import { useGenerationAccess } from './DashboardGenerationAccess.js';
import { fiveSecondVideoPrice } from '../../components/forms/official-model-pricing.js';
import { formatWebCreditQuoteCeil } from '../../web/credit-display.js';
import { useAppCapabilities } from '../../app/app-capabilities.js';
import {
  Clapperboard,
  Download,
  ImagePlus,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Trash2,
  WandSparkles,
  X
} from 'lucide-react';
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocalizedCopy, type LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import { isCreditsInsufficientError, mediaContentSafetyReason, officialGatewayWorkspaceError, publicErrorReason } from '../issues/issue-catalog.js';
import OfficialModelSelect, { compareGatewayModelsByName } from '../../components/forms/OfficialModelSelect.js';
import { OfficialServicesContext, useOfficialServices } from './official-services.js';
import { OfficialCreditGuardBanner, estimateOfficialVideoUnits, useOfficialCreditGuard } from './official-credit-guard.js';
import { reconcileVideoGenerationSettings } from './video-generation-reconcile.js';
import OfficialVideoReferences, { readVideoReferences, videoReferenceIssue } from './OfficialVideoReferences.js';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';
import type { GatewayAccountSettingsService } from '../../services/gateway-account-service.js';
import CreatorResultVersionMenu from './CreatorResultVersionMenu.js';
import ImageGenerationSettings, { type ImageGenerationSettingSection } from './ImageGenerationSettings.js';
import { CreatorTaskProgressNotice } from './CreatorCollaborationPanel.js';
import CreatorTaskSummary from './CreatorTaskSummary.js';
import CreatorToolShell from './CreatorToolShell.js';
import { IssueNotice } from '../issues/IssuePresenter.js';
import {
  captureCreatorClientFailure,
  createCreatorArtifactObjectUrl,
  useOptionalCreatorSession
} from './creator-session-store.js';
import './video-generation-workspace.css';

type VideoResultVersion = {
  value: number;
  description: string;
  artifact: CreatorArtifact;
  state: Record<string, CreatorJson>;
};
const sizes: Array<{ value: VideoGenerationSize; zh: string; en: string; ratio: string }> = [
  { value: '1280x720', zh: '横屏', en: 'Landscape', ratio: '16:9' },
  { value: '720x1280', zh: '竖屏', en: 'Portrait', ratio: '9:16' },
  { value: '1024x1024', zh: '方形', en: 'Square', ratio: '1:1' }
];
const googleOmniSizes = sizes.filter(size => googleOmniVideoSizes.some(value => value === size.value));

const providers: Array<{ value: VideoGenerationProvider; zh: string; en: string }> = [
  { value: 'seedance', zh: 'Seedance', en: 'Seedance' },
  { value: 'kling', zh: '可灵', en: 'Kling' },
  { value: 'veo', zh: 'Gemini Omni Flash', en: 'Gemini Omni Flash' }
];
const localVideoModelId = '__local_video__';

const providerDurations: Record<VideoGenerationProvider, readonly VideoGenerationDuration[]> = {
  seedance: [5, 10],
  kling: [5, 10],
  veo: googleOmniVideoDurations
};
const modelLabels: Record<string, string> = {
  'doubao-seedance-2-5-260628': 'Seedance 2.5',
  'doubao-seedance-2-0-260128': 'Seedance 2.0',
  'doubao-seedance-2-0-fast-260128': 'Seedance 2.0 Fast',
  'doubao-seedance-2-0-mini-260615': 'Seedance 2.0 Mini',
  'doubao-seedance-1-5-pro-251215': 'Seedance 1.5 Pro',
  'doubao-seedance-1-0-pro-fast-251015': 'Seedance 1.0 Pro Fast',
  'doubao-seedance-1-0-pro-250528': 'Seedance 1.0 Pro',
  'kling-v2-1-master': 'Kling 2.1 Master',
  'veo-3.1-generate-preview': 'Veo 3.1',
  [defaultVideoGenerationModels.veo]: 'Gemini Omni 1.2 Flash'
};

const samplePromptZh = '一辆复古红色跑车沿着海岸公路行驶，黄昏金色阳光，低机位跟拍，海风吹动路边植物，电影级真实质感，镜头运动平稳';
const samplePromptEn = 'A vintage red sports car driving along a coastal road at golden hour, low-angle tracking shot, sea breeze moving roadside plants, cinematic realism, smooth camera motion';
const samplePromptSv = 'En röd veteranbil kör längs en kustväg i gyllene kvällsljus, låg följande kamera, havsbrisen rör växterna längs vägen, filmisk realism och mjuka kamerarörelser';
const referenceImageTypes = ['image/jpeg', 'image/png', 'image/webp'] as const;
const maxReferenceImageBytes = 5 * 1024 * 1024;

export default function VideoGenerationWorkspace(props: {
  quoteVideo?(settings: { model: string; size: string; duration: number; generate_audio?: boolean }, signal: AbortSignal): Promise<number>;
  onBack(): void;
  promptHint?: string;
  requireReference?: boolean;
  initialReferenceFile?: File;
  embedded?: boolean;
  embeddedTabs?: ReactNode;
  forceComposer?: boolean;
  onGenerated?(): void;
  creatorServicesService?: CreatorServicesSettingsService | null;
  gatewayAccountService?: GatewayAccountSettingsService | null;
  onGatewayStateChange?(state: GatewayAccountState): void;
}) {
  const l = useLocalizedCopy();
  const requireGenerationAccess = useGenerationAccess();
  const { gatewayOnly, videoPreviewUrl } = useAppCapabilities();
  const session = useOptionalCreatorSession();
  const gatewayAccount = useContext(OfficialServicesContext);
  const official = useOfficialServices('video', true, models => {
    if (gatewayOnly) return preferredWebVideoModel(models, gatewayAccount?.recommendedModels?.video);
    if (session?.job.stages.length === 0 && session.job.artifacts.length === 0) return preferredSeedanceVideoModel(models);
  });
  const mediaPreviewContextRef = useRef({ session, localize: l });
  mediaPreviewContextRef.current = { session, localize: l };
  const mediaPreviewJobId = session?.job.id;
  const canOpenMediaPreview = session?.openArtifact !== undefined;
  const [prompt, setPrompt] = useState(() => readString(session?.state.prompt));
  const [referenceImageFile, setReferenceImageFile] = useState<File | undefined>(props.initialReferenceFile);
  const initialReference = !!referenceImageFile && referenceImageFile === props.initialReferenceFile;
  const [referenceImageUrl, setReferenceImageUrl] = useState('');
  const initialProvider = readProvider(session?.state.provider);
  const settingsRevision = useRef(0);
  const [modelDefaults, setModelDefaults] = useState<Record<VideoGenerationProvider, string>>(
    () => ({ ...defaultVideoGenerationModels })
  );
  const [videoConfig, setVideoConfig] = useState<CreatorServicesConfig['video'] | null>(null);
  const [configuredCredentials, setConfiguredCredentials] = useState<CreatorServicesCredentialField[]>([]);
  const [publicCatalog, setPublicCatalog] = useState<GatewayVideoCatalog | undefined>(() => props.gatewayAccountService?.getCachedVideoCatalog?.());
  const catalogRequest = useRef(0);
  const catalogWork = useRef<{ service: GatewayAccountSettingsService; promise: Promise<GatewayVideoCatalog> }>();
  const [pendingModelId, setPendingModelId] = useState<string | undefined>(() => readOptionalModel(session?.state.pendingVideoModelId));
  const pendingValidation = useRef<string>();
  const [provider, setProvider] = useState<VideoGenerationProvider>(() => (
    initialProvider
  ));
  const [selectedSource, setSelectedSource] = useState<'manual' | 'gateway'>(() => (
    gatewayOnly ? 'gateway' : session?.state.videoServiceSource === 'manual' || session?.state.videoServiceSource === 'gateway'
      ? session.state.videoServiceSource
      : session?.state.officialModels || official.hasRememberedModel
        || (official.ready && official.model?.id === preferredSeedanceVideoModel(official.models)?.id)
        ? 'gateway' : 'manual'
  ));
  const usingOfficial = gatewayOnly || selectedSource === 'gateway';
  const localConfigured = videoConfig !== null && localVideoProviderReady(videoConfig, configuredCredentials, provider);
  const defaultOfficialModel = official.ready ? official.model
    : [...official.models].filter(gatewayModelReady).sort(compareGatewayModelsByName)[0];
  const shouldDefaultOfficial = !gatewayOnly && session?.job.stages.length === 0 && session.job.artifacts.length === 0
    && !session.state.videoServiceSource && !session.state.pendingVideoModelId && official.selectable
    && (official.hasRememberedModel || official.model?.id === preferredSeedanceVideoModel(official.models)?.id
      || (videoConfig !== null && !localConfigured && defaultOfficialModel !== undefined));
  useEffect(() => {
    if (shouldDefaultOfficial && selectedSource === 'manual') {
      setSelectedSource('gateway');
      session?.updateDraft({
        videoServiceSource: 'gateway',
        ...(!official.ready && defaultOfficialModel ? { officialModels: { video: defaultOfficialModel.id } } : {})
      }, {
        persist: session.job.id.startsWith('pending:') ? false : undefined,
        userEdited: false
      });
    }
  }, [shouldDefaultOfficial, selectedSource, defaultOfficialModel?.id, official.ready, session?.job.id]);
  const [model, setModel] = useState(() => readModel(session?.state.model, initialProvider));
  const [size, setSize] = useState<VideoGenerationSize>(() => readSize(session?.state.size, true));
  const [duration, setDuration] = useState<VideoGenerationDuration>(() => (
    readDuration(session?.state.duration, readProvider(session?.state.provider), true)
  ));
  const resultVersion = session?.job.state.resultVersion;
  const [videoUrl, setVideoUrl] = useState('');
  const [previewFailed, setPreviewFailed] = useState(false);
  const [error, setError] = useState('');
  const [submissionErrorIsCredits, setSubmissionErrorIsCredits] = useState(false);
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const videoReferences = readVideoReferences(session?.state.videoReferences);
  const videoImageReferences = videoReferences.filter(ref => ref.role === 'image');
  const [taskControlPending, setTaskControlPending] = useState<'canceling' | 'resuming'>();
  const [recoveryFailureStageId, setRecoveryFailureStageId] = useState<string>();
  const recoveryInFlight = useRef(false);
  const characterCount = useMemo(() => [...prompt.trim()].length, [prompt]);
  const selectedProvider = usingOfficial ? { zh: '官方服务', en: 'Official service' } : { zh: '本地视频服务', en: 'Local video service' };
  const localModel: GatewayModel | undefined = !gatewayOnly && videoConfig ? {
    id: localVideoModelId, name: l('本地视频服务', 'Local video service', 'Lokal videotjänst'),
    vendor: l('本地', 'Local', 'Lokal'), modality: 'video', capabilities: [],
    status: localConfigured ? 'ready' : 'temporarily_unavailable', durations: [...providerDurations[provider]]
  } : undefined;
  const publicModels = publicCatalog?.models ?? [];
  const catalogModels = [...(localModel ? [localModel] : []), ...(official.official ? official.models : publicModels)];
  const loginRequiredModelIds = new Set(official.official ? [] : publicModels.map(item => item.id));
  const selectedCatalogId = usingOfficial ? official.selected ?? official.model?.id ?? '' : pendingModelId ?? (localConfigured ? localVideoModelId : '');
  function loadPublicCatalog() {
    const request = ++catalogRequest.current;
    const service = props.gatewayAccountService;
    const cached = service?.getCachedVideoCatalog?.();
    setPublicCatalog(cached);
    if (!service?.getVideoCatalog) return;
    const promise = catalogWork.current?.service === service
      ? catalogWork.current.promise : service.getVideoCatalog();
    catalogWork.current = { service, promise };
    void promise.then(catalog => {
      if (request === catalogRequest.current) setPublicCatalog(catalog);
    }).catch(() => undefined).finally(() => {
      if (catalogWork.current?.promise === promise) catalogWork.current = undefined;
    });
  }
  useEffect(() => {
    return () => { catalogRequest.current++; };
  }, [props.gatewayAccountService]);
  const localOmni = !usingOfficial && provider === 'veo';
  const unsupportedLocalOmniRatio = localOmni && size === '1024x1024';
  const activeModel = usingOfficial ? official.model?.id ?? '' : localOmni ? defaultVideoGenerationModels.veo : model;
  const selectedModelLabel = usingOfficial && official.model ? gatewayModelDisplayName(official.model, l('官方模型', 'Official model')) : videoModelLabel(activeModel);
  const availableSizes = usingOfficial ? gatewayVideoSizes(official.model).map(videoSizeOption) : localOmni ? googleOmniSizes : sizes;
  const selectedSize = availableSizes.find(item => item.value === size) ?? videoSizeOption(size);
  const availableRatios = [...new Set(availableSizes.map(item => item.ratio))];
  const resolutionSizes = availableSizes.filter(item => item.ratio === selectedSize.ratio);
  const referenceDuration = official.model?.videoOptions?.referenceDuration;
  const hasReferenceImage = !!referenceImageFile || (session?.job.artifacts ?? []).some(artifact => artifact.id === session?.state.referenceImageArtifactId && artifact.kind === 'reference_image') || videoImageReferences.length > 0;
  const referenceSupported = !usingOfficial || !!official.model && (gatewayOnly
    ? supportsWebReference(official.model) : official.model.capabilities.includes('image_to_video'));
  const retainedReference = initialReference && (!referenceSupported || !official.model?.capabilities.includes('image_to_video')
    || official.model.videoOptions?.maxImages === 0);
  const durations = usingOfficial ? (official.model?.durations ?? []).filter(value => !referenceDuration || !hasReferenceImage || value === referenceDuration) : providerDurations[provider];
  const serviceReady = (usingOfficial
    ? official.ready && availableSizes.length > 0 && durations.length > 0 : localConfigured);
  const resultVersions = useMemo(
    () => createVideoResultVersions(session?.job.artifacts ?? [], session?.state.resultSnapshots),
    [session?.job.artifacts, session?.state.resultSnapshots]
  );
  const latestVersion = resultVersions.at(-1)?.value;
  const selectedResult = props.forceComposer
    ? undefined
    : resultVersions.find(version => version.value === resultVersion) ?? resultVersions.at(-1);
  const selectedResultArtifactId = selectedResult?.artifact.id;
  const requestId = selectedResult?.artifact.metadata.requestId;
  const streamUrl = typeof requestId === 'string' ? videoPreviewUrl?.(requestId) : undefined;
  const latestStage = session?.job.stages.filter(stage => stage.stageId === 'generate').at(-1);
  const latestStageIssue = session?.job.issues?.find(issue => (
    issue.stageRunId === latestStage?.id && issue.status !== 'resolved'
  ));
  const pendingVideoRequest = session?.job.providerRequests.find(request => (
    request.provider === 'opencreator-gateway-video'
    && ['registered', 'submitting', 'waiting_remote', 'unknown_remote_acceptance'].includes(request.status)
    && latestStage?.status !== 'queued' && latestStage?.status !== 'running'
    && session.job.stages.some(stage => stage.id === request.stageRunId && stage.stageId === 'generate' && stage.scopeKey === null)
  ));
  const priceChangedRequest = latestStage !== undefined && pendingVideoRequest?.status === 'unknown_remote_acceptance'
    && pendingVideoRequest.remoteTaskId === null
    && pendingVideoRequest.stageRunId === latestStage.id
    && session?.job.issues?.some(issue => issue.stageRunId === latestStage.id
      && issue.publicFacts?.kind === 'http-rejected' && issue.publicFacts.httpStatus === 409
      && issue.publicFacts.upstreamCode === 'video_price_changed');
  const previousRequestClosed = session?.job.providerRequests.some(request => (
    request.stageRunId === latestStage?.id && request.provider === 'opencreator-gateway-video'
    && (request.status === 'failed' || request.status === 'canceled')
  ));
  const recoverableVideoStage = isRecoverableVideoStage(latestStage)
    || (latestStage?.status === 'failed'
      && latestStage.errorCode === 'creator_video_generation_failed'
      && typeof latestStage.progress.videoGenerationResultId === 'string'
      && session?.job.providerRequests.some(request => request.provider === 'opencreator-gateway-video'
        && request.status === 'succeeded'
        && session.job.stages.some(stage => stage.id === request.stageRunId
          && stage.progress.videoGenerationResultId === latestStage.progress.videoGenerationResultId)) === true);
  const generating = latestStage?.status === 'queued' || latestStage?.status === 'running';
  const [uploadingReferences, setUploadingReferences] = useState(false);
  const busy = generating || submitting || uploadingReferences;
  const needsRecovery = !priceChangedRequest && recoveryFailureStageId !== latestStage?.id
    && (pendingVideoRequest !== undefined || (recoverableVideoStage && !previousRequestClosed
      && typeof latestStage?.progress.resumedFromStageRunId !== 'string'));
  const paidResultUnavailable = latestStage?.status === 'failed' && !recoverableVideoStage
    && session?.job.providerRequests.some(request => request.provider === 'opencreator-gateway-video'
      && request.status === 'succeeded' && request.stageRunId === latestStage.id) === true;
  const generationLabel = selectedResult || latestStage
    ? l('重新生成', 'Regenerate', 'Generera igen')
    : l('生成', 'Generate', 'Generera');
  const runtimeError = latestStage?.status === 'failed'
    ? formatVideoError(
        { code: latestStage.errorCode, message: latestStage.errorMessage, publicFacts: latestStageIssue?.publicFacts },
        l,
        selectedModelLabel,
        provider
      )
    : session?.error === null || session?.error === undefined
      ? ''
      : formatVideoError(session.error, l, selectedModelLabel, provider);
  const stageOrSessionCreditsError = usingOfficial && (
    latestStage?.status === 'failed'
      ? isCreditsInsufficientError({ code: latestStage.errorCode, publicFacts: latestStageIssue?.publicFacts })
      : isCreditsInsufficientError(session?.error)
  );
  const hasVideoCreditsError = usingOfficial && (submissionErrorIsCredits || (!needsRecovery && stageOrSessionCreditsError));
  const estimatedVideoUnits = useMemo(
    () => (usingOfficial ? estimateOfficialVideoUnits(official.model, size, duration) : undefined),
    [usingOfficial, official.model, size, duration]
  );
  const creditGuard = useOfficialCreditGuard({
    enabled: !gatewayOnly && usingOfficial && official.authState === 'signed_in',
    accountId: gatewayAccount?.authState === 'signed_in' ? gatewayAccount.account?.id : undefined,
    gatewayAccountService: props.gatewayAccountService,
    estimatedUnits: estimatedVideoUnits,
    hasCreditsError: hasVideoCreditsError
  });
  const previewError = previewFailed ? l(
    '视频预览加载失败，可以稍后重试或直接下载',
    'The video preview failed to load. Retry later or download the file.'
  ) : '';
  const webError = gatewayOnly && latestStage?.status === 'failed'
    ? l('视频生成失败，请检查提示词或更换模型后重试。', 'Video generation failed. Check the prompt or try another model.')
    : '';
  const visibleError = error || webError || (needsRecovery ? '' : paidResultUnavailable
    ? l('原视频已生成，但无法读取结果；可以重新生成',
      'The original video was generated, but its result is unavailable. You can regenerate.',
      'Originalvideon skapades, men resultatet kan inte läsas. Du kan generera igen.')
    : runtimeError) || previewError;
  useEffect(() => {
    if (latestStage?.status === 'failed' || latestStage?.status === 'interrupted') setNotice('');
  }, [latestStage?.id, latestStage?.status]);
  const settingsDeepLink = gatewayOnly ? undefined : readNeedsInputDeepLink(session?.state.needsInput);
  const activeReferenceArtifact = findArtifact(
    session?.job.artifacts ?? [],
    session?.state.referenceImageArtifactId,
    'reference_image'
  );
  const savedVideoImage = referenceImageFile || activeReferenceArtifact
    ? undefined : videoImageReferences[0];
  const multipleImageModel = usingOfficial && referenceSupported && (official.model?.videoOptions?.maxImages ?? 0) > 1
    && !referenceImageFile && !activeReferenceArtifact && Boolean(session?.uploadVideoReference)
    ? official.model : undefined;
  const currentReferenceName = referenceImageFile?.name
    ?? readArtifactString(activeReferenceArtifact, 'fileName')
    ?? savedVideoImage?.fileName;
  const referenceSummaryValue = referenceImageFile?.name
    ?? readArtifactString(activeReferenceArtifact, 'fileName')
    ?? (videoImageReferences.length > 1
      ? l(
          `${videoImageReferences.length} 张参考图（${videoImageReferences[0]!.fileName} 等）`,
          `${videoImageReferences.length} reference images (${videoImageReferences[0]!.fileName}, ...)`,
          `${videoImageReferences.length} referensbilder (${videoImageReferences[0]!.fileName}, ...)`
        )
      : savedVideoImage?.fileName);
  const referencePreviewArtifactId = referenceImageFile === undefined
    ? activeReferenceArtifact?.id
    : undefined;
  const followsReferenceRatio = !usingOfficial && provider === 'seedance' && Boolean(currentReferenceName);
  const resultSettings = selectedResult?.state;
  const resultOfficial = resultSettings?.videoServiceSource === 'gateway' || (!resultSettings?.videoServiceSource && !!resultSettings?.officialModels);
  const resultProvider = resultOfficial ? { value: 'seedance' as const, zh: '官方服务', en: 'Official service' } : providers.find(item => (
    item.value === readProvider(resultSettings?.provider)
  )) ?? providers[0]!;
  const resultSize = readSize(resultSettings?.size, resultOfficial);
  const resultSizeOption = videoSizeOption(resultSize);
  const resultWidth = readArtifactNumber(selectedResult?.artifact, 'width');
  const resultHeight = readArtifactNumber(selectedResult?.artifact, 'height');
  const resultRatio = resultWidth !== undefined && resultHeight !== undefined
    ? formatAspectRatio(resultWidth, resultHeight)
    : resultSizeOption.ratio;
  const resultResolution = resultWidth !== undefined && resultHeight !== undefined
    ? `${resultWidth}x${resultHeight}`
    : videoSizeDisplay(resultSize);
  const resultFormatLabel = resultWidth !== undefined && resultHeight !== undefined
    ? videoFormatLabel(resultWidth, resultHeight, l)
    : l(resultSizeOption.zh, resultSizeOption.en);
  const resultArtifactDuration = readVideoDuration(selectedResult?.artifact.metadata.duration);
  const resultDuration = resultArtifactDuration === undefined
    ? readDuration(resultSettings?.duration, resultProvider.value, resultOfficial)
    : Math.round(resultArtifactDuration * 100) / 100;
  const resultModel = readArtifactString(selectedResult?.artifact, 'model')
    ?? readOptionalModel(resultSettings?.model)
    ?? modelDefaults[resultProvider.value];
  const resultModelLabel = gatewayModelDisplayName(official.models.find(candidate => gatewayModelIdMatches(candidate.id, resultModel)) ?? { id: resultModel, name: modelLabels[resultModel] }, l('官方模型', 'Official model'));
  const shouldLoadDefaultProvider = session !== null && (
    session.state.provider === undefined || (
      session.state.providerSource === undefined
      && session.job.presetOrigin === null
      && session.job.stages.length === 0
      && session.job.artifacts.length === 0
    )
  );

  useEffect(() => {
    if (gatewayOnly || props.creatorServicesService === null || props.creatorServicesService === undefined) {
      return undefined;
    }
    let active = true;
    const revision = settingsRevision.current;
    void (props.creatorServicesService.getLocalVideoConfig?.() ?? props.creatorServicesService.getConfig())
      .then(response => {
        if (!active) return;
        const defaults = videoModelDefaults(response.config);
        setVideoConfig(response.config.video);
        setConfiguredCredentials(response.configuredCredentials ?? []);
        setModelDefaults(defaults);
        if (settingsRevision.current !== revision) return;
        const savedProvider = shouldLoadDefaultProvider ? undefined : readOptionalProvider(session?.state.provider);
        const candidates = [savedProvider, response.config.video.provider, ...providers.map(item => item.value)];
        const nextProvider = candidates.find(candidate => candidate && localVideoProviderReady(response.config.video, response.configuredCredentials ?? [], candidate))
          ?? savedProvider ?? response.config.video.provider;
        const nextModel = (shouldLoadDefaultProvider ? undefined : readOptionalModel(session?.state.model)) ?? defaults[nextProvider];
        const nextDuration = readDuration(session?.state.duration, nextProvider);
        setProvider(nextProvider);
        setModel(nextModel);
        setDuration(nextDuration);
      })
      .catch(cause => {
        if (!active) return;
        session?.captureCreatorFailure(
          'video-generation.load-service-config',
          cause,
          l('无法读取视频生成服务配置，请稍后重试。', 'Could not load video generation settings. Try again later.'),
          'client'
        );
      });
    return () => {
      active = false;
    };
  }, [props.creatorServicesService, session?.job.id]);

  useEffect(() => {
    if (!pendingModelId || official.authState !== 'signed_in' || official.activationState !== 'ready'
      || pendingValidation.current === pendingModelId || !props.gatewayAccountService) return;
    pendingValidation.current = pendingModelId;
    let active = true;
    void props.gatewayAccountService.getState({ refreshModels: true }).then(state => {
      if (!active) return;
      props.onGatewayStateChange?.(state);
      const ready = state.models.filter(item => item.modality === 'video' && gatewayModelReady(item));
      const requested = ready.find(item => gatewayModelIdMatches(item.id, pendingModelId));
      const recommended = ready.find(item => gatewayModelIdMatches(item.id, state.recommendedModels?.video))
        ?? ready.find(item => item.recommended);
      const chosen = requested ?? recommended ?? ready[0];
      if (chosen) {
        setSelectedSource('gateway');
        session?.updateDraft({ videoServiceSource: 'gateway', pendingVideoModelId: null, officialModels: { video: chosen.id }, __creatorUserSelected: true });
      }
      if (!requested) setNotice(chosen
        ? recommended
          ? l('所选模型当前账户不可用，已切换为推荐视频模型。', 'That model is unavailable for this account. A recommended video model is selected.', 'Modellen är inte tillgänglig för kontot. En rekommenderad videomodell har valts.')
          : l('所选模型当前账户不可用，已切换为可用视频模型。', 'That model is unavailable for this account. An available video model is selected.', 'Modellen är inte tillgänglig för kontot. En tillgänglig videomodell har valts.')
        : l('当前账户暂无可用的视频模型。', 'No video model is available for this account.', 'Inga videomodeller är tillgängliga för kontot.'));
      if (!chosen) session?.updateDraft({ pendingVideoModelId: null });
      setPendingModelId(undefined);
    }).catch(() => {
      if (active) { session?.updateDraft({ pendingVideoModelId: null }); setPendingModelId(undefined); setNotice(l('账户模型目录刷新失败，请重新选择模型。', 'Could not refresh your account models. Select a model again.', 'Kunde inte uppdatera kontots modeller. Välj en modell igen.')); }
    });
    return () => { active = false; };
  }, [pendingModelId, official.authState, official.activationState, props.gatewayAccountService, props.onGatewayStateChange, session?.job.id]);

  const hasLegacyReferenceArtifact = (session?.job.artifacts ?? []).some(
    artifact => artifact.id === session?.state.referenceImageArtifactId && artifact.kind === 'reference_image'
  );
  const persistedGenerateAudio = typeof session?.state.generateAudio === 'boolean'
    ? session.state.generateAudio
    : session?.state.generateAudio === null
      ? null
      : undefined;
  useEffect(() => {
    const reconciled = reconcileVideoGenerationSettings({
      usingOfficial,
      provider,
      officialModel: usingOfficial ? official.model : undefined,
      size,
      duration,
      hasLegacyReferenceImage: !!referenceImageFile || hasLegacyReferenceArtifact,
      videoReferences,
      generateAudio: persistedGenerateAudio,
      preserveLegacyLocalVeoSquare: true
    });
    const stateSizeDiffers = session?.state.size !== undefined && session.state.size !== reconciled.size;
    const stateDurationDiffers = session?.state.duration !== undefined && session.state.duration !== reconciled.duration;
    if (!reconciled.adjusted && !stateSizeDiffers && !stateDurationDiffers) return;
    if (reconciled.size !== size) setSize(reconciled.size);
    if (reconciled.duration !== duration) setDuration(reconciled.duration);
    if (reconciled.clearReferenceImage && !initialReference) {
      setReferenceImageFile(undefined);
      setReferenceImageUrl('');
    }
    const patch: Record<string, CreatorJson> = {};
    if (reconciled.size !== size || stateSizeDiffers) {
      patch.size = reconciled.size;
    }
    if (reconciled.duration !== duration || stateDurationDiffers) {
      patch.duration = reconciled.duration;
    }
    if (reconciled.clearReferenceImage) patch.referenceImageArtifactId = null;
    if (reconciled.adjustedFields.includes('references')) patch.videoReferences = reconciled.videoReferences;
    if (reconciled.adjustedFields.includes('generateAudio')) patch.generateAudio = reconciled.generateAudio;
    if (Object.keys(patch).length > 0) {
      session?.updateDraft(patch, {
        persist: session.job.id.startsWith('pending:') ? false : undefined,
        userEdited: false
      });
    }
  }, [
    usingOfficial,
    provider,
    official.model?.id,
    activeModel,
    size,
    duration,
    session?.state.size,
    session?.state.duration,
    referenceImageFile,
    hasLegacyReferenceArtifact,
    persistedGenerateAudio,
    session?.job.id,
    videoReferences.map(ref => `${ref.role}:${ref.assetId}`).join(',')
  ]);

  useEffect(() => {
    const { session, localize } = mediaPreviewContextRef.current;
    if (referenceImageFile === undefined && (
      referencePreviewArtifactId === undefined || session === null || !canOpenMediaPreview
    )) {
      setReferenceImageUrl('');
      return undefined;
    }
    let active = true;
    let objectUrl = '';
    setReferenceImageUrl('');
    const preview = referenceImageFile !== undefined
      ? captureCreatorClientFailure(
          session,
          'video-generation.load-local-reference-preview',
          localize('参考图预览加载失败，请重新选择图片。', 'The reference preview failed to load. Select the image again.'),
          () => URL.createObjectURL(referenceImageFile)
        )
      : createCreatorArtifactObjectUrl(
          session!,
          referencePreviewArtifactId!,
          'video-generation.load-reference-preview',
          localize('参考图预览加载失败，请稍后重试。', 'The reference preview failed to load. Try again later.')
        );
    void preview
      .then(url => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setReferenceImageUrl(objectUrl);
      })
      .catch(() => {
        if (active) setReferenceImageUrl('');
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [canOpenMediaPreview, mediaPreviewJobId, referenceImageFile, referencePreviewArtifactId]);

  useEffect(() => {
    const { session, localize } = mediaPreviewContextRef.current;
    if (streamUrl || selectedResultArtifactId === undefined || session === null || !canOpenMediaPreview) {
      setVideoUrl('');
      setPreviewFailed(false);
      return undefined;
    }
    let active = true;
    let objectUrl = '';
    setVideoUrl('');
    setPreviewFailed(false);
    void createCreatorArtifactObjectUrl(
      session,
      selectedResultArtifactId,
      'video-generation.load-result-preview',
      localize('视频预览加载失败，可以稍后重试或直接下载。', 'The video preview failed to load. Retry later or download the file.')
    )
      .then(url => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setVideoUrl(objectUrl);
      })
      .catch(() => {
        if (active) setPreviewFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [canOpenMediaPreview, mediaPreviewJobId, selectedResultArtifactId, streamUrl]);

  const [quote, setQuote] = useState<string>();
  useEffect(() => {
    setQuote(undefined);
    const request = props.quoteVideo;
    if (!request || !serviceReady || official.authState !== 'signed_in' || generating) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void request({ model: activeModel, size, duration,
        ...(typeof persistedGenerateAudio === 'boolean' ? { generate_audio: persistedGenerateAudio } : {}) },
      controller.signal).then(value => {
        if (!controller.signal.aborted) setQuote(formatWebCreditQuoteCeil(value));
      }).catch(() => undefined);
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [props.quoteVideo, serviceReady, activeModel, size, duration, persistedGenerateAudio, official.authState, generating]);

  useEffect(() => {
    if (latestVersion !== undefined && !generating) {
      setNotice(l('视频已生成，可以预览或下载', 'The video is ready to preview or download'));
    }
  }, [generating, l, latestVersion]);

  function updatePrompt(value: string) {
    setPrompt(value);
    session?.updateDraft({ prompt: value });
    setError('');
  }

  function updateProvider(nextProvider: VideoGenerationProvider) {
    if (usingOfficial) return;
    settingsRevision.current += 1;
    const reconciled = reconcileVideoGenerationSettings({
      usingOfficial: false,
      provider: nextProvider,
      size,
      duration,
      hasLegacyReferenceImage: !!referenceImageFile || hasLegacyReferenceArtifact,
      videoReferences,
      generateAudio: persistedGenerateAudio,
      preserveLegacyLocalVeoSquare: false
    });
    const nextModel = modelDefaults[nextProvider] || defaultVideoGenerationModels[nextProvider];
    setProvider(nextProvider);
    setModel(nextModel);
    setSize(reconciled.size);
    setDuration(reconciled.duration);
    session?.updateDraft({
      provider: nextProvider,
      model: nextModel,
      size: reconciled.size,
      duration: reconciled.duration,
      videoReferences: [],
      generateAudio: null
    });
    creditGuard.clearPreflightBlock();
    setSubmissionErrorIsCredits(false);
    setError('');
    if (reconciled.adjusted) {
      setNotice(l('已根据所选服务自动调整画幅、时长或参考素材。', 'Adjusted format, duration, or references to match the selected provider.', 'Format, längd eller referenser har anpassats efter den valda tjänsten.'));
    }
  }

  function selectCatalogModel(id: string) {
    creditGuard.clearPreflightBlock();
    setSubmissionErrorIsCredits(false);
    setError('');
    if (id === localVideoModelId) {
      setPendingModelId(undefined);
      pendingValidation.current = undefined;
      const reconciled = reconcileVideoGenerationSettings({
        usingOfficial: false,
        provider,
        size,
        duration,
        hasLegacyReferenceImage: !!referenceImageFile || hasLegacyReferenceArtifact,
        videoReferences,
        generateAudio: persistedGenerateAudio,
        preserveLegacyLocalVeoSquare: false
      });
      setSelectedSource('manual');
      setSize(reconciled.size);
      setDuration(reconciled.duration);
      session?.updateDraft({
        videoServiceSource: 'manual',
        pendingVideoModelId: null,
        size: reconciled.size,
        duration: reconciled.duration,
        videoReferences: [],
        generateAudio: null,
        __creatorUserSelected: true
      }, { semantic: true });
      if (reconciled.adjusted) {
        setNotice(l('已根据本地服务自动调整画幅、时长或参考素材。', 'Adjusted format, duration, or references to match the local service.', 'Format, längd eller referenser har anpassats efter den lokala tjänsten.'));
      }
      return;
    }
    if (official.official) {
      const targetModel = official.models.find(candidate => gatewayModelIdMatches(candidate.id, id));
      official.selectModel(id);
      setSelectedSource('gateway');
      const reconciled = reconcileVideoGenerationSettings({
        usingOfficial: true,
        provider,
        officialModel: targetModel,
        size,
        duration,
        hasLegacyReferenceImage: !!referenceImageFile || hasLegacyReferenceArtifact,
        videoReferences,
        generateAudio: persistedGenerateAudio,
        preserveLegacyLocalVeoSquare: false
      });
      setSize(reconciled.size);
      setDuration(reconciled.duration);
      if (reconciled.clearReferenceImage && !initialReference) {
        setReferenceImageFile(undefined);
        setReferenceImageUrl('');
      }
      session?.updateDraft({
        videoServiceSource: 'gateway',
        size: reconciled.size,
        duration: reconciled.duration,
        videoReferences: reconciled.videoReferences,
        generateAudio: reconciled.generateAudio,
        ...(reconciled.clearReferenceImage ? { referenceImageArtifactId: null } : {})
      }, { semantic: true });
      if (reconciled.adjusted) {
        setNotice(l('已根据所选模型自动调整画幅、时长或参考素材。', 'Adjusted format, duration, or references to match the selected model.', 'Format, längd eller referenser har anpassats efter den valda modellen.'));
      }
      return;
    }
    if (!publicModels.some(item => gatewayModelIdMatches(item.id, id) && gatewayModelReady(item))) return;
    setPendingModelId(id);
    pendingValidation.current = undefined;
    session?.updateDraft({ pendingVideoModelId: id, __creatorUserSelected: true }, { semantic: true });
    requireGenerationAccess();
  }

  function updateSize(nextSize: VideoGenerationSize) {
    setSize(nextSize);
    session?.updateDraft({ size: nextSize });
    creditGuard.clearPreflightBlock();
    setSubmissionErrorIsCredits(false);
    setError('');
  }

  function updateDuration(nextDuration: VideoGenerationDuration) {
    settingsRevision.current += 1;
    setDuration(nextDuration);
    session?.updateDraft({ duration: nextDuration });
    creditGuard.clearPreflightBlock();
    setSubmissionErrorIsCredits(false);
    setError('');
  }

  function updateReferenceImage(file: File | null) {
    if (!file) return;
    if (
      !(referenceImageTypes as readonly string[]).includes(file.type)
      || file.size > maxReferenceImageBytes
    ) {
      setError(l(
        '请上传 5MB 以内的 JPG、PNG 或 WebP 图片',
        'Upload a JPG, PNG, or WebP image up to 5 MB'
      ));
      return;
    }
    setReferenceImageFile(file);
    setError('');
    setNotice(l('参考图已添加，将在生成时上传', 'Reference image added and will be uploaded when generation starts'));
  }

  function removeReferenceImage() {
    setReferenceImageFile(undefined);
    setReferenceImageUrl('');
    session?.updateDraft({ referenceImageArtifactId: null, videoReferences: [] }, { semantic: true });
    setError('');
    setNotice(l('参考图已移除', 'Reference image removed'));
  }

  async function generate(recoverLegacyPriceRejection = false) {
    if (busy || retainedReference || (needsRecovery && !recoverLegacyPriceRejection)) return;
    if (!requireGenerationAccess(!usingOfficial && !pendingModelId)) return;
    if (usingOfficial && official.ready && (!availableSizes.length || !durations.length)) {
      setError(l('当前模型缺少画幅或时长配置，请更换模型', 'The selected model has no available format or duration. Select another model.'));
      return;
    }
    if (usingOfficial && !serviceReady) { setError(l('官方视频服务暂不可用，请在账户页面检查连接状态', 'Official video service is unavailable. Check the connection in your account.')); return; }
    if (session === null) {
      setError(l(
        '视频生成服务暂不可用，请检查 Runtime 连接',
        'Video generation is unavailable. Check the Runtime connection.'
      ));
      return;
    }
    if (!prompt.trim()) {
      setError(l('请先描述需要生成的视频', 'Describe the video you want to create'));
      return;
    }
    if (!usingOfficial && !localConfigured) {
      setError(l('请先在设置中配置可用的本地视频服务。', 'Configure a ready local video service in Settings first.', 'Konfigurera en tillgänglig lokal videotjänst i inställningarna först.'));
      return;
    }
    if (unsupportedLocalOmniRatio) {
      setError(l('Gemini Omni Flash 不支持方形画幅，请选择横屏或竖屏。',
        'Gemini Omni Flash does not support square video. Select a landscape or portrait format.',
        'Gemini Omni Flash stöder inte kvadratisk video. Välj liggande eller stående format.'));
      return;
    }
    if (!usingOfficial && savedVideoImage) {
      setError(l('请重新上传参考图后使用本地视频服务', 'Upload the reference image again to use a local video service'));
      return;
    }
    if (usingOfficial && (hasReferenceImage || props.requireReference) && !referenceSupported) {
      setError(l('当前模型不支持参考图', 'The selected model does not support reference images'));
      return;
    }
    const reconciled = reconcileVideoGenerationSettings({
      usingOfficial,
      provider,
      officialModel: usingOfficial ? official.model : undefined,
      size,
      duration,
      hasLegacyReferenceImage: !!referenceImageFile || hasLegacyReferenceArtifact,
      videoReferences,
      generateAudio: persistedGenerateAudio,
      preserveLegacyLocalVeoSquare: false
    });
    if (props.requireReference && !reconciled.videoReferences.length && (reconciled.clearReferenceImage || !hasReferenceImage)) {
      setError(l('图生视频需要上传参考图。', 'Upload a reference for image to video.'));
      return;
    }
    const referenceIssue = usingOfficial
      ? videoReferenceIssue(official.model, reconciled.videoReferences, !reconciled.clearReferenceImage && !!(referenceImageFile || activeReferenceArtifact))
      : undefined;
    if (referenceIssue) {
      setError(referenceIssue === 'frames' ? l('请先添加首帧', 'Add a first frame before a last frame') : referenceIssue === 'mixed' ? l('首尾帧不能与参考素材同时使用', 'First and last frames cannot be combined with reference media') : referenceIssue === 'audio' ? l('参考音频需要搭配参考图片', 'Reference audio requires reference images') : l('参考素材超出当前模型支持范围，请移除多余素材', 'Reference media exceeds the selected model limits. Remove unsupported references.'));
      return;
    }
    setError('');
    setSubmissionErrorIsCredits(false);
    setNotice('');
    setSubmitting(true);
    try {
      if (!gatewayOnly && usingOfficial && !recoverLegacyPriceRejection) {
        const creditCheck = await creditGuard.checkBeforeSubmit(
          estimateOfficialVideoUnits(official.model, reconciled.size, reconciled.duration)
        );
        if (!creditCheck.allowed) return;
      }
      if (reconciled.size !== size) setSize(reconciled.size);
      if (reconciled.duration !== duration) setDuration(reconciled.duration);
      if (reconciled.clearReferenceImage) {
        setReferenceImageFile(undefined);
        setReferenceImageUrl('');
      }
      session.updateDraft({
        prompt: prompt.trim(),
        videoServiceSource: gatewayOnly ? 'gateway' : selectedSource,
        provider: usingOfficial ? 'seedance' : provider,
        model: activeModel,
        size: reconciled.size,
        duration: reconciled.duration,
        videoReferences: usingOfficial ? reconciled.videoReferences : [],
        generateAudio: usingOfficial ? reconciled.generateAudio : null,
        ...(reconciled.clearReferenceImage ? { referenceImageArtifactId: null } : {}),
        ...(usingOfficial ? official.draftPatch : {})
      }, { semantic: true });
      await session.flush();
      if (!reconciled.clearReferenceImage && referenceImageFile !== undefined) {
        setNotice(l('正在上传参考图...', 'Uploading the reference image...'));
        await session.uploadReferenceImage(referenceImageFile);
        setReferenceImageFile(undefined);
      }
      if (recoverLegacyPriceRejection && pendingVideoRequest) {
        await session.applyAction({
          actor: 'user',
          action: 'resolve-provider-request',
          input: { ledgerId: pendingVideoRequest.id, decision: 'cancel-scope' }
        });
      }
      const next = await session.applyAction({
        actor: 'user',
        action: 'run-stage',
        input: { stageId: 'generate' }
      });
      const submittedStage = next.stages.filter(stage => stage.stageId === 'generate').at(-1);
      setNotice(submittedStage?.status === 'failed' || submittedStage?.status === 'interrupted' ? '' : l(
        '视频生成任务已提交，可以离开当前页面，完成后会保留在项目中',
        'Video generation started. You can leave this page and return to the saved result later.'
      ));
      if (submittedStage?.status !== 'failed' && submittedStage?.status !== 'interrupted') props.onGenerated?.();
    } catch (caught) {
      setSubmissionErrorIsCredits(isCreditsInsufficientError(caught as { code?: string | null; publicFacts?: PublicErrorFacts }));
      setError(formatVideoError(caught, l, selectedModelLabel, provider));
    } finally {
      setSubmitting(false);
    }
  }

  async function download() {
    if (selectedResult === undefined || session === null) return;
    try {
      let temporaryUrl: string | undefined;
      if (!videoUrl) {
        temporaryUrl = await createCreatorArtifactObjectUrl(
          session,
          selectedResult.artifact.id,
          'video-generation.download-result',
          l('视频下载失败，请稍后重试。', 'The video download failed. Try again later.')
        );
      }
      const link = document.createElement('a');
      link.href = videoUrl || temporaryUrl!;
      link.download = artifactFileName(selectedResult.artifact, selectedResult.value);
      link.click();
      if (temporaryUrl !== undefined) {
        window.setTimeout(() => URL.revokeObjectURL(temporaryUrl), 0);
      }
      setNotice(l('视频已开始下载', 'Video download started'));
    } catch (caught) {
      session.captureCreatorFailure(
        'video-generation.download-result',
        caught,
        l('视频下载失败，请稍后重试。', 'The video download failed. Try again later.'),
        'client'
      );
    }
  }

  async function cancelTask() {
    if (session === null || !generating || taskControlPending !== undefined) return;
    setTaskControlPending('canceling');
    setError('');
    try {
      await session.cancelJob();
      setNotice(l('已停止跟踪当前视频生成任务', 'Stopped tracking the current video generation task'));
    } catch {
      setError(l('无法停止当前任务，请稍后重试', 'Could not stop the task. Try again later.', 'Det gick inte att stoppa uppgiften. Försök igen senare.'));
    } finally {
      setTaskControlPending(undefined);
    }
  }

  async function resumeTask() {
    if (session === null || !needsRecovery || taskControlPending !== undefined) return;
    setTaskControlPending('resuming');
    setError('');
    let restoringResult = false;
    try {
      if (pendingVideoRequest) {
        const updated = await session.applyAction({
          actor: 'user',
          action: 'resolve-provider-request',
          input: { ledgerId: pendingVideoRequest.id, decision: 'query' }
        });
        const status = updated.providerRequests.find(request => request.id === pendingVideoRequest.id)?.status;
        if (status === 'failed') return;
        if (status !== 'succeeded') {
          return;
        }
        const originalStage = updated.stages.find(stage => stage.id === pendingVideoRequest.stageRunId);
        if (typeof originalStage?.progress.videoGenerationResultId !== 'string'
          || originalStage.progress.videoGenerationResultId.length === 0) {
          setError(l('原视频已生成，但无法读取结果；可以重新生成',
            'The original video was generated, but its result is unavailable. You can regenerate.',
            'Originalvideon skapades, men resultatet kan inte läsas. Du kan generera igen.'));
          return;
        }
        restoringResult = true;
        await session.applyAction({
          actor: 'user',
          action: 'run-stage',
          input: { stageId: 'generate', resumedFromStageRunId: originalStage.id }
        });
      } else if (recoverableVideoStage && latestStage) {
        restoringResult = true;
        await session.applyAction({
          actor: 'user',
          action: 'run-stage',
          input: { stageId: 'generate', resumedFromStageRunId: latestStage.id }
        });
      }
    } catch (caught) {
      if (restoringResult) setRecoveryFailureStageId(latestStage?.id);
      setError(formatVideoError(caught, l, selectedModelLabel, provider));
    } finally {
      setTaskControlPending(undefined);
    }
  }

  useEffect(() => {
    if (!needsRecovery || session === null) return;
    let active = true;
    const recover = () => {
      if (!active || recoveryInFlight.current) return;
      recoveryInFlight.current = true;
      void resumeTask().finally(() => { recoveryInFlight.current = false; });
    };
    recover();
    const timer = pendingVideoRequest ? window.setInterval(recover, 15_000) : undefined;
    return () => {
      active = false;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [session?.job.id, pendingVideoRequest?.id, pendingVideoRequest?.status,
    latestStage?.id, latestStage?.status, needsRecovery]);

  function selectVersion(version: number) {
    setNotice(l(`正在查看 V${version}`, `Viewing V${version}`, `Visar V${version}`));
  }

  function handleCommand(command: string) {
    if (/示例|sample/i.test(command)) {
      updatePrompt(l(samplePromptZh, samplePromptEn, samplePromptSv));
      return l('示例提示词已填入，可以继续设置画幅和时长。', 'The sample prompt is ready. Continue with format and duration.');
    }
    if (/横屏|横版|landscape|16:9/i.test(command)) {
      updateSize('1280x720');
      return l('视频画幅已改为横屏 16:9。', 'Video format changed to landscape 16:9.');
    }
    if (/竖屏|竖版|portrait|9:16/i.test(command)) {
      updateSize('720x1280');
      return l('视频画幅已改为竖屏 9:16。', 'Video format changed to portrait 9:16.');
    }
    if (command.trim().length > 8) {
      updatePrompt(command.trim());
      return l('视频描述已同步，可以继续设置生成参数。', 'The video description is synchronized. Continue with generation settings.');
    }
    return l('请描述主体动作、场景、镜头运动、光线和视觉风格。', 'Describe the action, scene, camera movement, lighting, and visual style.');
  }

  const videoSettingSections: ImageGenerationSettingSection[] = [{
    id: 'format',
    label: l('画幅', 'Format'),
    value: selectedSize.ratio,
    options: availableRatios.map(ratio => ({ value: ratio, label: ratio })),
    ratio: true,
    disabled: followsReferenceRatio,
    onChange: ratio => {
      const sameResolution = availableSizes.find(item => item.ratio === ratio && videoResolutionLabel(item.value) === videoResolutionLabel(size));
      const next = sameResolution ?? availableSizes.find(item => item.ratio === ratio);
      if (next) updateSize(next.value);
    }
  }, {
    id: 'resolution',
    label: l('清晰度', 'Resolution'),
    value: size,
    options: resolutionSizes.map(item => ({ value: item.value, label: videoResolutionLabel(item.value) })),
    disabled: followsReferenceRatio,
    onChange: value => updateSize(value as VideoGenerationSize)
  }, {
    id: 'duration',
    label: l('视频时长', 'Video duration'),
    value: String(duration),
    options: durations.map(value => ({ value: String(value), label: l(`${value} 秒`, `${value}s`, `${value} sekunder`) })),
    slider: true,
    onChange: value => updateDuration(Number(value) as VideoGenerationDuration)
  }];
  const videoSettingsSummary = {
    aspectRatio: followsReferenceRatio ? l('原图', 'Source') : selectedSize.ratio,
    count: l(`${duration} 秒`, `${duration}s`, `${duration} sekunder`),
    resolution: followsReferenceRatio ? l('原图', 'Source') : videoResolutionLabel(size),
    quality: 'MP4'
  };

  return (
    <CreatorToolShell
      title={l('视频生成', 'Video Generation')}
      subtitle={l('根据文字或参考图生成 AI 视频片段', 'Generate an AI video clip from text or a reference image')}
      context={generating
        ? selectedResult
          ? l(`V${selectedResult.value} · 正在生成新版本`, `V${selectedResult.value} · Generating a new version`, `V${selectedResult.value} · Genererar en ny version`)
          : l('视频生成任务进行中', 'Video generation in progress', 'Videogenerering pågår')
        : selectedResult
        ? l(
            `V${selectedResult.value} · ${resultModelLabel} · ${resultRatio} · ${resultDuration} 秒`,
            `V${selectedResult.value} · ${resultModelLabel} · ${resultRatio} · ${resultDuration} seconds`,
            `V${selectedResult.value} · ${resultModelLabel} · ${resultRatio} · ${resultDuration} sekunder`
          )
          : `${selectedModelLabel} · ${followsReferenceRatio
            ? l('跟随参考图', 'Match reference image')
            : selectedSize.ratio} · ${duration}s`}
      taskSummary={<CreatorTaskSummary
        sourceIcon={Clapperboard}
        sourceLabel={l('视频描述', 'Prompt')}
        sourceValue={(selectedResult ? readString(resultSettings?.prompt) : prompt.trim()) || l('待添加', 'Not added', 'Inte tillagt')}
        compactSummary={selectedResult
          ? `${resultModelLabel} · ${resultRatio} · ${resultDuration}s · V${selectedResult.value}`
          : `${selectedModelLabel} · ${followsReferenceRatio ? l('跟随参考图', 'Match reference image') : selectedSize.ratio} · ${duration}s`}
        items={selectedResult ? [
          { label: l('视频服务', 'Provider'), value: l(resultProvider.zh, resultProvider.en) },
          { label: l('模型版本', 'Model version'), value: resultModelLabel },
          { label: l('画幅', 'Format'), value: `${resultFormatLabel} · ${resultRatio}` },
          { label: l('分辨率', 'Resolution'), value: resultResolution },
          { label: l('时长', 'Duration'), value: l(`${resultDuration} 秒`, `${resultDuration} seconds`, `${resultDuration} sekunder`) },
          { label: l('当前版本', 'Version'), value: `V${selectedResult.value}` }
        ] : [
          ...(referenceSummaryValue
            ? [{ label: l('参考图', 'Reference image'), value: referenceSummaryValue }]
            : []),
          { label: l('视频服务', 'Provider'), value: l(selectedProvider.zh, selectedProvider.en) },
          { label: l('模型版本', 'Model version'), value: selectedModelLabel },
          { label: l('画幅', 'Format'), value: followsReferenceRatio
            ? l('跟随参考图', 'Match reference image')
            : `${l(selectedSize.zh, selectedSize.en)} · ${selectedSize.ratio}` },
          { label: l('分辨率', 'Resolution'), value: followsReferenceRatio
            ? l('由模型根据参考图决定', 'Determined from the reference image')
            : videoSizeDisplay(size) },
          { label: l('时长', 'Duration'), value: l(`${duration} 秒`, `${duration} seconds`, `${duration} sekunder`) },
          { label: l('输出格式', 'Output format'), value: 'MP4' }
        ]}
      />}
      initialMessage={l(
        '描述你想生成的视频，包括主体动作、镜头和画面风格。',
        'Describe the video, including subject movement, camera direction, and visual style.'
      )}
      suggestions={[l('填入示例提示词', 'Use a sample prompt'), l('生成竖屏视频', 'Create a portrait video')]}
      placeholder={props.promptHint ?? l('描述需要生成的视频', 'Describe the video to generate')}
      onBack={props.onBack}
      onCommand={handleCommand}
      pageClassName="video-generation-workspace-page"
      contentClassName="media-generation-workspace-content"
      currentIssue={visibleError || undefined}
      workspaceIssue={!error && visibleError && visibleError !== previewError ? {
        title: `${l('视频生成', 'Video generation')} · ${l('失败', 'Failed')}`,
        description: visibleError,
        creditsInsufficient: hasVideoCreditsError && !creditGuard.replenished
      } : undefined}
      onCancelTask={generating ? () => void cancelTask() : undefined}
      taskControlPending={taskControlPending}
      embedded={props.embedded && !selectedResult}
    >
      <div className="creator-tool-stack video-generation-studio">
        {!props.embedded && !gatewayOnly ? <section className="video-generation-intro" aria-label={l('视频生成功能说明', 'Video generation overview')}>
          <p>{l(
            '描述主体动作、镜头和光线，选择模型、画幅与时长，生成可下载的视频片段。',
            'Describe the action, camera, and lighting, then choose a model, aspect ratio, and duration to generate a downloadable video clip.'
          )}</p>
          <div aria-label={l('功能特点', 'Features')}>
            <span>{l('文字或参考图', 'Text or Reference')}</span>
            <span>{l('多模型', 'Multi-Model')}</span>
            <span>{l('自定义画幅', 'Custom Ratios')}</span>
            <span>{l('MP4 输出', 'MP4 Output')}</span>
          </div>
        </section> : null}
        <form className="video-generation-composer" aria-label={l('视频生成', 'Video Generation')} onSubmit={event => {
          event.preventDefault();
          void generate(priceChangedRequest);
        }}>
          <fieldset className="video-generation-fields" disabled={busy}>
            <div className="video-generation-editor">
              <div className="video-generation-composer-heading">
                {props.embeddedTabs ?? <h2 id="video-prompt-title"><Clapperboard size={18} strokeWidth={1.7} aria-hidden="true" />{l('视频', 'Video')}</h2>}
                {!props.embedded ? <span>{props.requireReference ? l('图生视频', 'Image to video') : l('文字或参考图生成视频', 'Text or image to video')}</span> : null}
              </div>
              {multipleImageModel ? (
                <OfficialVideoReferences
                  imagesOnly
                  model={multipleImageModel}
                  references={videoImageReferences}
                  disabled={busy}
                  onBusyChange={setUploadingReferences}
                  onError={setError}
                />
              ) : <div className="video-generation-reference" data-loaded={Boolean(currentReferenceName)}>
                  <label className="video-generation-reference-upload" title={!referenceSupported ? l('当前模型不支持参考图', 'The selected model does not support reference images') : currentReferenceName ? l('更换参考图', 'Replace reference') : l('添加参考图', 'Add reference image')}>
                    <input
                      type="file"
                      disabled={busy || !referenceSupported}
                      accept="image/jpeg,image/png,image/webp"
                      aria-label={l('上传视频参考图', 'Upload video reference image')}
                      onChange={event => {
                        updateReferenceImage(event.target.files?.[0] ?? null);
                        event.target.value = '';
                      }}
                    />
                    <span className="video-generation-reference-thumbnail">
                      {referenceImageUrl
                        ? <img src={referenceImageUrl} alt={l('视频参考图预览', 'Video reference preview')} />
                        : <ImagePlus size={24} strokeWidth={1.5} />}
                    </span>
                    {!currentReferenceName ? <span className="video-generation-reference-copy">
                      <span><strong>{l('参考图', 'Reference', 'Referens')}</strong>
                        <small>{props.requireReference ? l('必填', 'Required') : l('选填', 'Optional')}</small></span>
                      <small>{l('支持 JPG、PNG、WebP，最大 5MB', 'JPG, PNG, or WebP, up to 5 MB')}</small>
                    </span> : savedVideoImage && !referenceImageUrl ? <span className="video-generation-reference-copy">
                      <strong title={savedVideoImage.fileName}>{savedVideoImage.fileName}</strong>
                    </span> : null}
                    <span className="video-generation-reference-count">{currentReferenceName ? 1 : 0}/1</span>
                  </label>
                  {currentReferenceName ? (
                    <button
                      className="video-generation-reference-remove"
                      type="button"
                      disabled={busy}
                      onClick={removeReferenceImage}
                      aria-label={l('移除参考图', 'Remove reference image')}
                      title={l('移除参考图', 'Remove reference image')}
                    >
                      <X size={15} strokeWidth={1.8} />
                    </button>
                  ) : null}
              </div>}
              <label className="creator-tool-field video-generation-prompt-field">
                <span className="video-generation-visually-hidden">{l('提示词', 'Prompt')}</span>
                <textarea
                  id="video-prompt-input"
                  rows={5}
                  disabled={busy}
                  maxLength={creatorPromptMaxLength}
                  value={prompt}
                  onChange={event => updatePrompt(event.target.value)}
                  placeholder={l(
                    '例如：低机位跟随一辆红色跑车驶过海岸公路，黄昏金色光线，镜头平稳',
                    'For example: A low-angle tracking shot following a red sports car along a coastal road at golden hour, smooth camera motion'
                  )}
                />
              </label>
              <div className="video-generation-prompt-tools">
                <button type="button" disabled={busy} title={l('填入示例提示词', 'Use sample prompt')} aria-label={l('填入示例提示词', 'Use sample prompt')} onClick={() => updatePrompt(l(samplePromptZh, samplePromptEn, samplePromptSv))}>
                  <WandSparkles size={16} strokeWidth={1.8} />
                </button>
                <button type="button" disabled={busy || !prompt} title={l('清空提示词', 'Clear prompt', 'Rensa prompt')} aria-label={l('清空提示词', 'Clear prompt', 'Rensa prompt')} onClick={() => updatePrompt('')}>
                  <Trash2 size={16} strokeWidth={1.8} />
                </button>
                <small>{characterCount} / {creatorPromptMaxLength}</small>
              </div>
            </div>
            <div className="video-generation-action-bar">
              <div className="video-generation-model-row">
                  <label className="creator-tool-field">
                    <OfficialModelSelect
                      label={l('模型', 'Model')}
                      value={selectedCatalogId}
                      disabled={busy}
                      layout="grouped"
                      compactOptions
                      loginRequiredModelIds={loginRequiredModelIds}
                      configureModel={localModel && !localConfigured ? {
                        id: localVideoModelId,
                        title: l('配置本地视频服务', 'Configure local video service', 'Konfigurera lokal videotjänst'),
                        onConfigure: () => { window.location.hash = '#/settings?tab=ai-services&section=video'; }
                      } : undefined}
                      onOpen={!official.official ? loadPublicCatalog : undefined}
                      onChange={selectCatalogModel}
                      models={catalogModels}
                    />
                  </label>
              </div>
              <ImageGenerationSettings
                label={l('视频设置', 'Video settings', 'Videoinställningar')}
                summary={videoSettingsSummary}
                sections={videoSettingSections}
                countIcon="clock"
                disabled={busy || !serviceReady}
                hideHeader={props.embedded}
              />
              <div className="video-generation-submit-row">
                {quote !== undefined && <small>{l(`${quote} 积分`, `${quote} credits`)}</small>}
                {!needsRecovery ? <button className="creator-tool-primary" type="submit" disabled={busy || retainedReference || taskControlPending !== undefined}>
                  {busy ? <LoaderCircle className="smart-dubbing-spinner" size={16} /> : selectedResult || latestStage ? <RotateCcw size={16} /> : <Sparkles size={16} />}
                  {generationLabel}
                </button> : null}
              </div>
            </div>
          </fieldset>
        </form>

        {retainedReference && <p className="creator-tool-notice" role="status">{l(
          '已保留首帧图，请选择支持首帧的模型或移除图片。', 'First frame saved in this tab. Choose a compatible model or remove the image.')}</p>}
        {needsRecovery ? <p className="video-generation-recovery" role="status">
          <LoaderCircle className="smart-dubbing-spinner" size={16} />
          {l('正在确认视频结果', 'Checking the video result', 'Kontrollerar videoresultatet')}
        </p> : null}

        {!props.embedded && (selectedResult || generating) ? (
          <section className="video-generation-output" aria-labelledby="video-output-title">
            <div className="creator-tool-panel-heading">
              <div>
                <h2 id="video-output-title">{selectedResult ? l('生成结果', 'Generated video') : l('生成视频', 'Generate video')}</h2>
                <p>{generating
                  ? selectedResult
                    ? l('新版本正在后台生成，可以继续预览和下载当前版本', 'A new version is generating in the background. You can still preview and download the current version.', 'En ny version genereras i bakgrunden. Du kan fortfarande förhandsgranska och ladda ner den nuvarande versionen.')
                    : l('任务正在后台生成，完成后会自动显示', 'The task is running in the background and will appear automatically')
                  : l('预览历史版本并下载需要的成片', 'Preview previous versions and download the video you need')}</p>
              </div>
              {selectedResult ? (
                <CreatorResultVersionMenu
                  version={selectedResult.value}
                  versions={resultVersions.map((version, index) => ({
                    value: version.value,
                    description: index === 0
                      ? l('初次生成', 'Initial generation')
                      : l(`第 ${index + 1} 次生成`, `Generation ${index + 1}`, `Generering ${index + 1}`)
                  }))}
                  onVersionChange={selectVersion}
                />
              ) : null}
            </div>
            {generating ? <CreatorTaskProgressNotice stageId="generate" /> : null}
            {gatewayOnly && generating && latestStage?.progress.videoGenerationResultId && (
              <button type="button" className="creator-tool-secondary" disabled={!!taskControlPending}
                onClick={() => void cancelTask()}>{l('取消生成', 'Cancel generation')}</button>
            )}
            {streamUrl && <p className="creator-tool-notice">{l('生成视频云端保留 7 天，请及时下载保存',
              'Generated videos are kept in the cloud for 7 days. Download to save.')}</p>}
            {selectedResult ? (
              <div className="video-generation-result" data-ratio={resultRatio}>
                {streamUrl || videoUrl ? (
                  <GeneratedVideoPreview src={streamUrl || videoUrl} duration={resultArtifactDuration} />
                ) : (
                  <div className="video-result-player-status" role="status">
                    {previewFailed ? previewError : (
                      <>
                        <LoaderCircle className="smart-dubbing-spinner" size={18} />
                        {l('正在加载视频预览', 'Loading video preview')}
                      </>
                    )}
                  </div>
                )}
                <div>
                  <span>
                    <strong>{artifactFileName(selectedResult.artifact, selectedResult.value)}</strong>
                    <small>
                      {formatBytes(readArtifactBytes(selectedResult.artifact))}
                      {' · '}{resultModelLabel}
                    </small>
                  </span>
                  <div>
                    <button className="creator-tool-primary" type="button" onClick={() => void download()}>
                      <Download size={15} />
                      {l('下载视频', 'Download video')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
        <OfficialCreditGuardBanner
          guard={creditGuard}
          resumeDisabled={busy || taskControlPending !== undefined}
          onResume={() => {
            creditGuard.clearPreflightBlock();
            setSubmissionErrorIsCredits(false);
            setError('');
            void generate(priceChangedRequest);
          }}
        />
        {error ? <IssueNotice title={`${l('视频生成', 'Video generation')} · ${l('失败', 'Failed')}`}
          description={error}
          creditsInsufficient={submissionErrorIsCredits && !creditGuard.replenished}
          settingsLink={settingsDeepLink ? { href: settingsDeepLink, label: l('打开 AI 服务设置', 'Open AI service settings') } : undefined}
        /> : null}
        {notice ? <p className="creator-tool-notice" role="status">{notice}</p> : null}
      </div>
    </CreatorToolShell>
  );
}

function GeneratedVideoPreview(props: { src: string; duration?: number }) {
  const localize = useLocalizedCopy();
  const [playback, setPlayback] = useState<{ src: string; currentTime: number; duration?: number }>({
    src: props.src,
    currentTime: 0
  });
  const currentTime = playback.src === props.src ? playback.currentTime : 0;
  const duration = (playback.src === props.src ? playback.duration : undefined) ?? props.duration;

  function updatePlayback(video: HTMLVideoElement) {
    if (video.currentSrc && video.currentSrc !== video.src) return;
    const currentTime = Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0;
    const measuredDuration = readVideoDuration(video.duration);
    setPlayback(previous => {
      const duration = measuredDuration ?? (previous.src === props.src ? previous.duration : undefined);
      if (previous.src === props.src && previous.currentTime === currentTime && previous.duration === duration) return previous;
      return { src: props.src, currentTime, duration };
    });
  }

  return (
    <figure className="video-generation-preview">
      <video
        controls
        playsInline
        preload="metadata"
        src={props.src}
        aria-label={localize('生成视频预览', 'Generated video preview')}
        onLoadedMetadata={event => updatePlayback(event.currentTarget)}
        onDurationChange={event => updatePlayback(event.currentTarget)}
        onTimeUpdate={event => updatePlayback(event.currentTarget)}
        onSeeked={event => updatePlayback(event.currentTarget)}
      />
      <figcaption>
        <span>{localize('当前时间 / 总时长', 'Position / duration', 'Position / längd')}</span>
        <output aria-label={localize('播放时间', 'Playback time', 'Uppspelningstid')} aria-live="off">
          {formatPlaybackTime(currentTime)} / {formatPlaybackTime(duration)}
        </output>
      </figcaption>
    </figure>
  );
}

function readVideoDuration(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function formatPlaybackTime(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '--:--';
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const remainder = totalSeconds % 60;
  const clock = `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${clock}` : clock;
}

function createVideoResultVersions(
  artifacts: CreatorArtifact[],
  resultSnapshots: CreatorJson | undefined
): VideoResultVersion[] {
  const byId = new Map(artifacts.map(artifact => [artifact.id, artifact]));
  const snapshots = readCreatorResultSnapshots(resultSnapshots);
  const fromSnapshots = snapshots.flatMap(snapshot => {
    const artifact = (snapshot.artifactRefs.generated_video ?? [])
      .map(id => byId.get(id))
      .find((candidate): candidate is CreatorArtifact => candidate !== undefined);
    return artifact === undefined ? [] : [{
      value: snapshot.version,
      description: snapshot.description,
      artifact,
      state: snapshot.state
    }];
  });
  if (fromSnapshots.length > 0) return fromSnapshots;

  return artifacts
    .filter(artifact => (
      artifact.kind === 'generated_video'
      && artifact.path !== null
      && artifact.status !== 'stale'
    ))
    .map(artifact => ({
      value: readPositiveInteger(artifact.metadata.resultVersion) ?? artifact.version,
      description: 'Generate',
      artifact,
      state: {}
    }))
    .sort((left, right) => left.value - right.value);
}

function readString(value: CreatorJson | undefined): string {
  return typeof value === 'string' ? value : '';
}

function readProvider(value: CreatorJson | undefined): VideoGenerationProvider {
  return value === 'kling' || value === 'veo' ? value : 'seedance';
}

function readOptionalProvider(
  value: CreatorJson | undefined
): VideoGenerationProvider | undefined {
  return value === 'seedance' || value === 'kling' || value === 'veo'
    ? value
    : undefined;
}

function readModel(
  value: CreatorJson | undefined,
  provider: VideoGenerationProvider
): string {
  return readOptionalModel(value) ?? defaultVideoGenerationModels[provider];
}

function readOptionalModel(value: CreatorJson | undefined): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function videoModelDefaults(
  config: CreatorServicesConfig
): Record<VideoGenerationProvider, string> {
  return {
    seedance: config.video.seedance.model.trim() === 'doubao-seedance-1-0-pro-250528'
      ? defaultVideoGenerationModels.seedance
      : config.video.seedance.model.trim() || defaultVideoGenerationModels.seedance,
    kling: config.video.kling.model.trim() || defaultVideoGenerationModels.kling,
    veo: defaultVideoGenerationModels.veo
  };
}

function localVideoProviderReady(
  config: CreatorServicesConfig['video'],
  credentials: CreatorServicesCredentialField[],
  provider: VideoGenerationProvider
): boolean {
  if (provider !== 'veo' && !config[provider].model.trim()) return false;
  return provider === 'kling'
    ? credentials.includes('video.kling.accessKey') && credentials.includes('video.kling.secretKey')
    : credentials.includes(`video.${provider}.apiKey` as CreatorServicesCredentialField);
}

function supportsWebReference(model: GatewayModel) {
  return model.capabilities.includes('image_to_video') || (model.videoOptions?.maxImages ?? 0) > 0;
}

function preferredWebVideoModel(ready: readonly GatewayModel[], recommended?: string) {
  const references = ready.filter(supportsWebReference);
  for (const id of ['veo-3.1-fast', 'grok-imagine-video', 'gemini-omni-flash-1.1']) {
    const match = references.find(model => model.id.trim().toLowerCase().split(/[/:]/).at(-1) === id);
    if (match) return match;
  }
  return references.sort((a, b) => fiveSecondVideoPrice(a) - fiveSecondVideoPrice(b))[0]
    ?? ready.find(model => gatewayModelIdMatches(model.id, recommended)) ?? ready[0];
}

function preferredSeedanceVideoModel(models: readonly GatewayModel[]): GatewayModel | undefined {
  const ready = models.filter(gatewayModelReady);
  return ready.find(model => /^seedance[ .-]*2[.-]5$/i.test(model.name?.trim() ?? ''))
    ?? ready.find(model => /seedance[ .-]*2[.-]5/i.test(`${model.name ?? ''} ${model.id}`));
}

function videoModelLabel(model: string): string {
  return modelLabels[model] ?? gatewayModelDisplayName({ id: model }, 'OpenCreator');
}

function videoSizeOption(value: string): typeof sizes[number] {
  const known = sizes.find(item => item.value === value);
  if (known) return known;
  const [resolution, ratio] = value.split('@');
  const match = /^(\d+)x(\d+)$/.exec(value);
  const width = Number(match?.[1]), height = Number(match?.[2]);
  const ratioLabel = ratio ?? (width > 0 && height > 0 ? formatAspectRatio(width, height) : '');
  return { value: value as VideoGenerationSize, zh: resolution!, en: resolution!, ratio: ratioLabel };
}

function videoSizeDisplay(value: string): string { return value.replace('@', ' · '); }

function videoResolutionLabel(value: string): string { return value.split('@')[0] ?? value; }

function readSize(value: CreatorJson | undefined, official = false): VideoGenerationSize {
  if (official && typeof value === 'string' && /^(?:\d+x\d+|[A-Za-z0-9._-]+@\d+:\d+)$/.test(value)) return value as VideoGenerationSize;
  return value === '720x1280' || value === '1024x1024' ? value : '1280x720';
}

function readDuration(
  value: CreatorJson | undefined,
  provider: VideoGenerationProvider,
  official = false
): VideoGenerationDuration {
  if (official && typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 600) return value;
  const allowed = providerDurations[provider];
  return typeof value === 'number' && allowed.includes(value as VideoGenerationDuration)
    ? value as VideoGenerationDuration
    : allowed[0]!;
}

function findArtifact(
  artifacts: CreatorArtifact[],
  artifactId: CreatorJson | undefined,
  kind: string
): CreatorArtifact | undefined {
  return typeof artifactId === 'string'
    ? artifacts.find(artifact => (
        artifact.id === artifactId
        && artifact.kind === kind
        && artifact.status === 'completed'
      ))
    : undefined;
}

function readArtifactString(
  artifact: CreatorArtifact | undefined,
  key: string
): string | undefined {
  const value = artifact?.metadata[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function readArtifactBytes(artifact: CreatorArtifact): number {
  const bytes = artifact.metadata.bytes ?? artifact.metadata.size;
  return typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
}

function readArtifactNumber(
  artifact: CreatorArtifact | undefined,
  key: string
): number | undefined {
  const value = artifact?.metadata[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

const canonicalAspectRatios: ReadonlyArray<readonly [label: string, value: number]> = [
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
  ['4:3', 4 / 3],
  ['3:4', 3 / 4],
  ['1:1', 1],
  ['3:2', 3 / 2],
  ['2:3', 2 / 3],
  ['21:9', 21 / 9]
];
const canonicalAspectRatioTolerance = 0.02;

export function formatAspectRatio(width: number, height: number): string {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const actual = safeWidth / safeHeight;
  let bestLabel: string | undefined;
  let bestError = Number.POSITIVE_INFINITY;
  for (const [label, canonical] of canonicalAspectRatios) {
    const relativeError = Math.abs(actual - canonical) / canonical;
    if (relativeError <= canonicalAspectRatioTolerance && relativeError < bestError) {
      bestError = relativeError;
      bestLabel = label;
    }
  }
  if (bestLabel !== undefined) return bestLabel;
  const divisor = greatestCommonDivisor(safeWidth, safeHeight);
  return `${Math.round(safeWidth / divisor)}:${Math.round(safeHeight / divisor)}`;
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.max(1, Math.round(left));
  let b = Math.max(1, Math.round(right));
  while (b > 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function videoFormatLabel(
  width: number,
  height: number,
  l: (zh: string, en: string) => string
): string {
  if (width === height) return l('方形', 'Square');
  return width > height ? l('横屏', 'Landscape') : l('竖屏', 'Portrait');
}

function readPositiveInteger(value: CreatorJson | undefined): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function isRecoverableVideoStage(
  stage: CreatorStageRun | undefined
): boolean {
  return stage?.status === 'failed'
    && stage.errorCode === 'creator_video_upstream_error'
    && typeof stage.progress.videoGenerationResultId === 'string'
    && stage.progress.videoGenerationResultId.length > 0;
}

function readNeedsInputDeepLink(value: CreatorJson | undefined): string {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return '';
  return typeof value.deepLink === 'string' ? value.deepLink : '';
}

function artifactFileName(artifact: CreatorArtifact, version: number): string {
  return readArtifactString(artifact, 'fileName')
    ?? `OpenCreator-video-V${version}.mp4`;
}

function formatBytes(size: number) {
  if (size <= 0) return 'MP4';
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function formatVideoError(
  error: unknown,
  l: LocalizeCopy,
  modelLabel = '',
  provider: VideoGenerationProvider = 'seedance'
) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : '';
  const message = typeof error === 'object' && error !== null && 'message' in error
    ? String((error as { message?: unknown }).message ?? '')
    : error instanceof Error
      ? error.message
      : '';
  if (code === 'credits_insufficient') {
    return l(
      '积分不足，请充值后重试',
      'Insufficient credits. Add credits and try again.',
      'Krediterna räcker inte. Fyll på och försök igen.'
    );
  }
  if (code === 'creator_video_config_missing' || code === 'VIDEO_GENERATION_CONFIG_REQUIRED') {
    return l(
      '请先在设置的 AI 服务中配置视频生成服务',
      'Configure a video generation provider in AI Services first'
    );
  }
  if (code === 'creator_stage_interrupted_on_restart') {
    return l(
      'Runtime 重启中断了任务，可以继续查询原视频生成任务',
      'The Runtime restart interrupted this task. Resume it to continue checking the existing generation.'
    );
  }
  if (
    code === 'creator_video_model_unavailable'
    || isUnavailableModelMessage(message)
  ) {
    const selected = modelLabel || l('所选模型', 'the selected model');
    const consoleName = provider === 'seedance'
      ? l('方舟控制台', 'Ark Console')
      : l('服务商控制台', 'the provider console');
    return l(
      `当前账号未开通 ${selected}，请切换模型版本或前往${consoleName}开通`,
      `${selected} is not enabled for this account. Switch models or enable it in ${consoleName}.`
    );
  }
  const suppliedFacts = typeof error === 'object' && error !== null && 'publicFacts' in error
    && typeof error.publicFacts === 'object' && error.publicFacts !== null
    ? sanitizePublicErrorFacts(error.publicFacts as PublicErrorFacts) : undefined;
  if (suppliedFacts?.provider === 'veo' && suppliedFacts.upstreamCode === 'model_retired') {
    return l('此任务使用了已停用的 Veo 直连模型，请使用 Gemini Omni Flash 重新生成。',
      'This task used a retired direct Veo model. Generate again with Gemini Omni Flash.',
      'Uppgiften använde en utfasad direktansluten Veo-modell. Generera igen med Gemini Omni Flash.');
  }
  if (suppliedFacts && isPublicErrorFacts(suppliedFacts) && suppliedFacts.kind !== 'unknown') {
    if (suppliedFacts.provider === 'opencreator-gateway-video') {
      const contentReason = mediaContentSafetyReason(suppliedFacts, l);
      if (contentReason) return contentReason;
      if (suppliedFacts.upstreamCode === 'video_price_changed') return l(
        '视频生成未完成，请重试', 'Video generation did not complete. Try again.', 'Videogenereringen slutfördes inte. Försök igen.'
      );
      return officialGatewayWorkspaceError(suppliedFacts, l) ?? publicErrorReason({ ...suppliedFacts, upstreamMessage: undefined }, l);
    }
    return publicErrorReason(suppliedFacts, l);
  }
  if (code === 'creator_video_upstream_error' || code === 'VIDEO_GENERATION_UPSTREAM_ERROR') {
    return l(
      '视频生成请求失败，请检查模型服务配置和网络后重试',
      'Video generation failed. Check the provider configuration and network, then retry.'
    );
  }
  return l('视频生成未完成，请检查模型服务配置后重试', 'Video generation did not complete. Check the provider settings, then retry.');
}

function isUnavailableModelMessage(message: string): boolean {
  return /(?:not activated|not enabled|not subscribed|no permission|permission denied|access denied).{0,80}(?:model|service)|(?:model|service).{0,80}(?:not activated|not enabled|not subscribed|no permission|permission denied|access denied)/i
    .test(message);
}
