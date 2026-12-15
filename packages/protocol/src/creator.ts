import type { SandboxMode } from './api.js';
import type { OpenCreatorIssue } from './issues.js';

export const creatorJobStatuses = [
  'draft',
  'running',
  'needs_input',
  'completed',
  'failed',
  'canceled'
] as const;

export const creatorStageRunStatuses = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'canceled',
  'interrupted'
] as const;

export const creatorStageDispatchStatuses = [
  'queued',
  'claimed',
  'finished'
] as const;

export const creatorArtifactStatuses = [
  'draft',
  'technical_preview',
  'completed',
  'stale'
] as const;

export const creatorProviderRequestStatuses = [
  'registered',
  'submitting',
  'waiting_remote',
  'succeeded',
  'failed',
  'unknown_remote_acceptance',
  'abandoned_unknown',
  'canceled'
] as const;

export const creatorEventKinds = [
  'snapshot_changed',
  'activity_changed',
  'stage_progress',
  'agent_turn_changed',
  'agent_item_changed',
  'agent_approval_changed',
  'issue_changed'
] as const;

export const creatorAgentSessionStatuses = [
  'active',
  'interrupted',
  'closed'
] as const;

export const creatorAgentTurnStatuses = [
  'queued',
  'running',
  'waiting_approval',
  'completed',
  'failed',
  'canceled',
  'interrupted',
  'needs_user_resolution'
] as const;

export const creatorAgentItemKinds = [
  'user_message',
  'assistant_message',
  'reasoning',
  'tool_call',
  'tool_result',
  'approval',
  'error'
] as const;

export const creatorAgentItemStatuses = [
  'queued',
  'running',
  'completed',
  'failed',
  'canceled',
  'interrupted'
] as const;

export const creatorAgentApprovalStatuses = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'canceled'
] as const;

export const creatorCommandReceiptStatuses = [
  'committed',
  'replayed',
  'rejected',
  'failed'
] as const;

export type CreatorJobStatus = typeof creatorJobStatuses[number];
export type CreatorStageRunStatus = typeof creatorStageRunStatuses[number];
export type CreatorStageDispatchStatus = typeof creatorStageDispatchStatuses[number];
export type CreatorArtifactStatus = typeof creatorArtifactStatuses[number];
export type CreatorProviderRequestStatus = typeof creatorProviderRequestStatuses[number];
export type CreatorEventKind = typeof creatorEventKinds[number];
export type CreatorAgentSessionStatus = typeof creatorAgentSessionStatuses[number];
export type CreatorAgentTurnStatus = typeof creatorAgentTurnStatuses[number];
export type CreatorAgentItemKind = typeof creatorAgentItemKinds[number];
export type CreatorAgentItemStatus = typeof creatorAgentItemStatuses[number];
export type CreatorAgentApprovalStatus = typeof creatorAgentApprovalStatuses[number];
export type CreatorCommandReceiptStatus = typeof creatorCommandReceiptStatuses[number];
export type CreatorActor = 'user' | 'agent' | 'system';
export type CreatorJson = null | boolean | number | string | CreatorJson[] | {
  [key: string]: CreatorJson;
};

export const creatorRuntimeWorkspaces = [
  'video-translation',
  'video-download',
  'image-generation',
  'video-generation',
  'cover-generator',
  'smart-dubbing',
  'transcription'
] as const;

export type CreatorRuntimeWorkspace = typeof creatorRuntimeWorkspaces[number];

export const creatorPromptMaxLength = 16_000;

export type CreatorPresetRef = {
  module: CreatorRuntimeWorkspace;
  id: string;
  version: number;
};

export const creatorPresetCapabilities = [
  'text-to-image',
  'reference-image',
  'image-edit',
  'text-to-video',
  'image-to-video',
  'speech-generation',
  'voice-preview'
] as const;

export type CreatorPresetCapability = typeof creatorPresetCapabilities[number];

export type CreatorPresetRequirements = {
  service: 'tts' | 'image' | 'video';
  capabilities: CreatorPresetCapability[];
};

export type CreatorPresetHighlight = {
  text: string;
  colors: string[];
};

export type CreatorPresetDetail = CreatorPresetHighlight & {
  label: string;
};

export type CreatorPresetAuthor = {
  name: string;
  url?: string;
  avatarUrl?: string;
};

export type CreatorPresetSummary = CreatorPresetRef & {
  title: string;
  description: string;
  coverUrl: string;
  previewUrl?: string;
  previewVideoUrl?: string;
  author?: CreatorPresetAuthor;
  prompt: string | null;
  tags: string[];
  tagIds?: string[];
  featured: boolean;
  sortOrder: number;
  requirements: CreatorPresetRequirements | null;
  highlights: CreatorPresetHighlight[];
  details?: CreatorPresetDetail[];
};

export type CreatorPresetListResponse = {
  locale: 'zh-CN' | 'en-US';
  catalogHash: string;
  presets: CreatorPresetSummary[];
};

export type CreatorPresetOrigin = CreatorPresetRef & {
  locale: 'zh-CN' | 'en-US';
  title: string;
  contentHash: string;
};

export type CreatorArtifact = {
  id: string;
  jobId: string;
  kind: string;
  version: number;
  status: CreatorArtifactStatus;
  path: string | null;
  scopeKey: string | null;
  inputFingerprint: string | null;
  sha256: string | null;
  sourceArtifactIds: string[];
  metadata: Record<string, CreatorJson>;
  createdAt: string;
};

export type CreatorDubbingSynthesis = {
  text: string;
  provider?: 'openai' | 'aliyun' | 'minimax' | 'volcengine' | 'edge-tts';
  model?: string;
  voiceId?: string;
};

export type CreatorDubbingShortCue = {
  startMs: number;
  endMs: number;
  text: string;
  sourceText?: string;
  timingMode?: 'word_aligned' | 'estimated_proportional';
};
export type CreatorDubbingIssueState = 'ok' | 'needs_action_overrun' | 'needs_action_underrun';
export type CreatorDubbingTake = {
  id: string;
  text: string;
  durationMs: number;
  naturalDurationMs?: number;
  speedFactor?: number;
  actualStartMs?: number;
  actualEndMs?: number;
  issueState?: CreatorDubbingIssueState;
  shortCues?: CreatorDubbingShortCue[];
};
export type CreatorDubbingSegment = {
  id: string;
  cueIndex: number;
  cueIndexes?: number[];
  unitId?: string;
  sentenceId?: number;
  subSegmentIndex?: number;
  startMs: number;
  endMs: number;
  text: string;
  sourceText?: string;
  originalTranslatedText?: string;
  protectedPauseBefore?: boolean;
  protectedPauseAfter?: boolean;
  timingConfidence?: 'word_aligned' | 'interpolated' | 'imported_target_only';
  translationDurationMs?: number;
  translationDurationEstimated?: boolean;
  adopted?: CreatorDubbingTake;
  candidate?: CreatorDubbingTake;
  canUndoRewrite?: boolean;
};

export type CreatorResultSnapshot = {
  version: number;
  createdAt: string;
  action: string;
  stageId: string | null;
  description: string;
  artifactRefs: Record<string, string[]>;
  changedArtifactIds: string[];
  staleArtifactIds: string[];
  state: Record<string, CreatorJson>;
};

export type CreatorProviderRequest = {
  gateway?: { accountId: string; bindingVersion: string; logicalId: string };
  id: string;
  jobId: string;
  provider: string;
  stageRunId: string;
  scopeKey: string | null;
  requestKey: string;
  requestHash: string;
  remoteTaskId: string | null;
  billingSideEffect: boolean;
  status: CreatorProviderRequestStatus;
  resultArtifactId: string | null;
  generation: number;
  resubmissionOf: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatorStageRun = {
  id: string;
  jobId: string;
  stageId: string;
  executor: string;
  status: CreatorStageRunStatus;
  dispatchStatus: CreatorStageDispatchStatus;
  claimOwner: string | null;
  claimExpiresAt: string | null;
  attempt: number;
  idempotencyKey: string | null;
  scopeKey: string | null;
  inputFingerprint: string | null;
  progress: Record<string, CreatorJson>;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
};

export type CreatorActivity = {
  id: string;
  jobId: string;
  revision: number;
  actor: CreatorActor;
  action: string;
  summary: string;
  details: Record<string, CreatorJson>;
  createdAt: string;
};

export type CreatorJob = {
  id: string;
  projectId: string;
  templateId: string;
  templateVersion: number;
  status: CreatorJobStatus;
  revision: number;
  state: Record<string, CreatorJson>;
  presetOrigin?: CreatorPresetOrigin | null;
  agentThreadId: string | null;
  stages: CreatorStageRun[];
  artifacts: CreatorArtifact[];
  providerRequests: CreatorProviderRequest[];
  activities: CreatorActivity[];
  issues?: OpenCreatorIssue[];
  createdAt: string;
  updatedAt: string;
};

export type CreatorTemplateSummary = {
  id: string;
  version: number;
  renderer: string;
  outputs: Array<{ kind: string; required: boolean }>;
};

export type CreatorActionRequest = {
  action: string;
  expectedRevision: number;
  actor?: CreatorActor;
  input: Record<string, CreatorJson>;
  repairIssueId?: string;
  resolutionAttemptId?: string;
};

export type CreatorCommandRequest = CreatorActionRequest & {
  idempotencyKey: string;
};

export type CreatorActionReceipt = {
  actor: CreatorActor;
  action: string;
  summary: string;
  affectedArtifacts: string[];
  newRevision: number;
  createdAt: string;
};

export type CreatorActionResponse = {
  job: CreatorJob;
  receipt: CreatorActionReceipt;
};

export type CreatorSourceUploadResponse = {
  job: CreatorJob;
  artifact: CreatorArtifact;
  deduplicated: boolean;
};

export type CreatorArtifactImportRequest = {
  expectedRevision: number;
  sourceJobId: string;
  artifactId: string;
  kind: 'source_video';
};

export type CreatorArtifactImportResponse = {
  job: CreatorJob;
  artifact: CreatorArtifact;
  deduplicated: boolean;
};

export type CreateCreatorJobRequest =
  | {
      projectId: string;
      preset: CreatorPresetRef;
      locale: 'zh-CN' | 'en-US';
      creationKey: string;
    }
  | {
      projectId: string;
      templateId: string;
      templateVersion?: number;
      state?: Record<string, CreatorJson>;
      creationKey?: string;
    };

export type CreatorJobListResponse = { jobs: CreatorJob[] };
export type CreatorTemplateListResponse = { templates: CreatorTemplateSummary[] };

export type CreatorYtDlpStatus = {
  channel: 'nightly';
  source: 'bundled' | 'managed';
  currentVersion: string;
  bundledVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  checkDue: boolean;
  lastCheckedAt: string | null;
  lastCheckAttemptAt: string | null;
  installedAt: string | null;
};

export type CreatorYtDlpStatusResponse = {
  ytDlp: CreatorYtDlpStatus;
};

export type CreatorRuntimeComponent = {
  id: 'whisperkit' | 'whisper.cpp' | 'faster-whisper' | 'remotion';
  name: string;
  available: boolean;
  version: string | null;
  supportedVersion: string | null;
  installedAt: string | null;
  path: string;
  source: string;
  models: Array<{ id: string; installed: boolean; bytes: number | null }>;
  state: 'not_installed' | 'partial' | 'downloading' | 'verifying' | 'extracting' | 'ready' | 'failed' | 'unsupported';
  model: string | null;
  item: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  bytesPerSecond: number | null;
  remainingSeconds: number | null;
  error: string | null;
  message?: string;
};

export type CreatorLocalComponent = Omit<CreatorRuntimeComponent, 'id'> & {
  id: Exclude<CreatorRuntimeComponent['id'], 'remotion'>;
};

export type CreatorRuntimeComponentsResponse = {
  platform: string;
  arch: string;
  selectedProvider: string;
  selectedModel: string | null;
  components: CreatorRuntimeComponent[];
};

export type CreatorSelection = {
  kind: string;
  id?: string;
  range?: { start: number; end: number };
};

export type AgentContextEnvelope = {
  contractVersion: 1;
  jobId: string;
  projectId: string;
  templateId: string;
  templateVersion: number;
  jobStatus: CreatorJobStatus;
  revision: number;
  selectedResultVersion: number | null;
  latestResultVersion: number | null;
  selectedResultSnapshot: {
    version: number;
    description: string;
    artifactRefs: Record<string, string[]>;
    staleArtifactIds: string[];
  } | null;
  currentStage: string | null;
  state: Record<string, CreatorJson>;
  stateTruncated: boolean;
  templateGuidance?: string;
  availableStageIds: string[];
  stages: Array<{
    stageId: string;
    status: CreatorStageRunStatus;
    dispatchStatus: CreatorStageDispatchStatus;
    attempt: number;
    progress: {
      percent: number | null;
      providerStatus: string | null;
      phase: string | null;
    };
    errorCode: string | null;
    errorMessage: string | null;
    startedAt: string | null;
    finishedAt: string | null;
  }>;
  artifacts: Array<{
    id: string;
    kind: string;
    version: number;
    projectVersion: number | null;
    status: CreatorArtifactStatus;
    fileName: string | null;
    cueCount: number | null;
    duration: number | null;
    width: number | null;
    height: number | null;
  }>;
  selection: CreatorSelection | null;
  recentChanges: Array<{
    revision: number;
    actor: CreatorActor;
    action: string;
    summary: string;
    createdAt: string;
  }>;
  allowedActions: string[];
  focusedIssue: OpenCreatorIssue | null;
  issues: OpenCreatorIssue[];
};

export type CreatorHostScope = {
  projectId: string;
  jobId: string;
  sessionId: string;
  turnId: string;
  capabilityScopes: Array<'creator:read' | 'creator:write' | 'artifact:read'>;
};

export type CreatorAgentSession = {
  id: string;
  jobId: string;
  threadId: string;
  runtimeThreadId: string | null;
  status: CreatorAgentSessionStatus;
  hostGeneration: number | null;
  createdAt: string;
  updatedAt: string;
  interruptedAt: string | null;
  closedAt: string | null;
  sandbox?: Extract<SandboxMode, 'workspace-write' | 'danger-full-access'>;
};

export type CreatorAgentTurn = {
  id: string;
  jobId: string;
  sessionId?: string;
  clientMessageId?: string | null;
  runtimeTurnId?: string | null;
  role: 'user' | 'assistant' | 'system';
  content: string;
  status: CreatorAgentTurnStatus;
  audit: Array<{
    tool: string;
    revision: number | null;
    result: string;
  }>;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
};

export type CreatorAgentItem = {
  id: string;
  jobId: string;
  sessionId: string;
  turnId: string;
  runtimeItemId: string | null;
  kind: CreatorAgentItemKind;
  status: CreatorAgentItemStatus;
  role?: 'user' | 'assistant' | 'system';
  text?: string;
  toolName?: string;
  approvalId?: string;
  data: Record<string, CreatorJson>;
  sequence: number;
  createdAt: string;
  updatedAt: string;
};

export type CreatorAgentEvent = {
  id: string;
  jobId: string;
  sessionId: string;
  turnId: string | null;
  itemId: string | null;
  sequence: number;
  type: 'session' | 'turn' | 'item' | 'approval' | 'runtime';
  name: string;
  payload: Record<string, CreatorJson>;
  createdAt: string;
};

export type CreatorAgentApproval = {
  id: string;
  jobId: string;
  sessionId: string;
  turnId: string;
  itemId: string;
  runtimeRequestId: string;
  processGeneration: number;
  kind: 'command_execution' | 'file_change' | 'permissions' | 'tool_call';
  status: CreatorAgentApprovalStatus;
  title: string;
  summary: string;
  details: Record<string, CreatorJson>;
  requestedAt: string;
  expiresAt: string;
  resolvedAt: string | null;
  resolutionReason: string | null;
};

export type CreatorCommandReceipt = {
  id: string;
  jobId: string;
  actor: CreatorActor;
  command: string;
  idempotencyKey: string;
  requestHash: string;
  expectedRevision: number;
  committedRevision: number | null;
  status: CreatorCommandReceiptStatus;
  result: Record<string, CreatorJson> | null;
  errorCode: string | null;
  errorMessage: string | null;
  stageRunId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatorAgentTurnRequest = {
  message: string;
  clientMessageId?: string;
  selection?: CreatorSelection | null;
  sandbox?: Extract<SandboxMode, 'workspace-write' | 'danger-full-access'>;
  focusedIssueId?: string;
};

export type CreatorAgentSessionResponse = {
  session: CreatorAgentSession;
};

export type CreatorAgentTimelineResponse = {
  session: CreatorAgentSession | null;
  turns: CreatorAgentTurn[];
  items: CreatorAgentItem[];
  approvals: CreatorAgentApproval[];
  lastEventSequence: number;
};

export type CreatorAgentHistoryResponse = CreatorAgentTimelineResponse;

export type CreatorAgentApprovalDecisionRequest = {
  decision: Extract<CreatorAgentApprovalStatus, 'approved' | 'rejected' | 'canceled'>;
  processGeneration: number;
};

export type CreatorAgentSteerRequest = {
  message: string;
  clientMessageId?: string;
};

export type CreatorEventEnvelope = {
  id: string;
  jobId: string;
  revision: number;
  kind: CreatorEventKind;
  payload: Record<string, CreatorJson>;
  createdAt: string;
};

export function isCreatorAgentTurnStatus(value: unknown): value is CreatorAgentTurnStatus {
  return typeof value === 'string'
    && (creatorAgentTurnStatuses as readonly string[]).includes(value);
}

export function isCreatorAgentApprovalStatus(value: unknown): value is CreatorAgentApprovalStatus {
  return typeof value === 'string'
    && (creatorAgentApprovalStatuses as readonly string[]).includes(value);
}

export function isCreateCreatorJobRequest(value: unknown): value is CreateCreatorJobRequest {
  if (!isUnknownRecord(value)) return false;
  if (
    !isNonEmptyString(value.projectId)
  ) {
    return false;
  }
  if ('preset' in value) {
    return hasOnlyKeys(value, ['projectId', 'preset', 'locale', 'creationKey'])
      && isCreatorPresetRef(value.preset)
      && isNonEmptyString(value.creationKey)
      && (value.locale === 'zh-CN' || value.locale === 'en-US');
  }
  return hasOnlyKeys(value, [
    'projectId',
    'templateId',
    'templateVersion',
    'state',
    'creationKey'
  ])
    && isNonEmptyString(value.templateId)
    && (value.creationKey === undefined || isNonEmptyString(value.creationKey))
    && (
      value.templateVersion === undefined
      || (
        typeof value.templateVersion === 'number'
        && Number.isInteger(value.templateVersion)
        && value.templateVersion > 0
      )
    )
    && (
      value.state === undefined
      || (isUnknownRecord(value.state) && isCreatorJsonValue(value.state))
    );
}

export function readCreatorResultSnapshots(value: CreatorJson | undefined): CreatorResultSnapshot[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    if (!isCreatorJsonRecord(item)) return [];
    if (
      typeof item.version !== 'number'
      || !Number.isInteger(item.version)
      || item.version < 1
      || typeof item.createdAt !== 'string'
      || typeof item.action !== 'string'
      || (item.stageId !== null && typeof item.stageId !== 'string')
      || typeof item.description !== 'string'
      || !isCreatorJsonRecord(item.artifactRefs)
      || !Array.isArray(item.changedArtifactIds)
      || !Array.isArray(item.staleArtifactIds)
      || !isCreatorJsonRecord(item.state)
    ) return [];
    const artifactRefs = Object.fromEntries(Object.entries(item.artifactRefs).flatMap(([kind, ids]) => (
      Array.isArray(ids) && ids.every(id => typeof id === 'string')
        ? [[kind, ids as string[]]]
        : []
    )));
    if (Object.keys(artifactRefs).length !== Object.keys(item.artifactRefs).length) return [];
    if (
      item.changedArtifactIds.some(id => typeof id !== 'string')
      || item.staleArtifactIds.some(id => typeof id !== 'string')
    ) return [];
    return [{
      version: item.version,
      createdAt: item.createdAt,
      action: item.action,
      stageId: item.stageId,
      description: item.description,
      artifactRefs,
      changedArtifactIds: item.changedArtifactIds as string[],
      staleArtifactIds: item.staleArtifactIds as string[],
      state: item.state
    }];
  }).sort((left, right) => left.version - right.version);
}

function isCreatorJsonRecord(value: CreatorJson | undefined): value is Record<string, CreatorJson> {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function isCreatorPresetRef(value: unknown): value is CreatorPresetRef {
  return isUnknownRecord(value)
    && hasOnlyKeys(value, ['module', 'id', 'version'])
    && typeof value.module === 'string'
    && (creatorRuntimeWorkspaces as readonly string[]).includes(value.module)
    && isNonEmptyString(value.id)
    && typeof value.version === 'number'
    && Number.isInteger(value.version)
    && value.version > 0;
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[]
): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every(key => allowedKeys.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isCreatorJsonValue(value: unknown): value is CreatorJson {
  if (
    value === null
    || typeof value === 'boolean'
    || typeof value === 'string'
  ) {
    return true;
  }
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isCreatorJsonValue);
  return isUnknownRecord(value)
    && Object.values(value).every(isCreatorJsonValue);
}
export type CreatorSubtitlePreviewRequest = {
  width: number;
  height: number;
  subtitleStyle: Record<string, CreatorJson>;
  bilingual: boolean;
  subtitlePosition: 'top' | 'bottom';
  translationText: string;
  originalText: string;
};

export type CreatorSubtitleRenderRequest = {
  width: number;
  height: number;
  horizontal: boolean;
  bilingual: boolean;
  subtitlePosition: 'top' | 'bottom';
  subtitleStyle: Record<string, CreatorJson>;
  majorTitle?: string;
  minorTitle?: string;
  cues: Array<{ startMs: number; endMs: number; text: string; sourceText?: string }>;
};

export type CreatorSubtitleRenderBundle = {
  schemaVersion: 1;
  contentHash: string;
  ass: string;
  width: number;
  height: number;
  fonts: Array<{ id: string; family: string; sha256: string }>;
};
