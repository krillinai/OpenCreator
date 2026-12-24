import {
  isOpenCreatorIssue,
  creatorPreflightFailure,
  type OpenCreatorIssue,
  type PublicErrorFacts,
  CreatorActionRequest,
  CreatorActivity,
  CreatorAgentApproval,
  CreatorAgentApprovalStatus,
  CreatorAgentItem,
  CreatorAgentSession,
  CreatorAgentTurn,
  CreatorAgentTurnRequest,
  CreatorArtifact,
  CreatorEventEnvelope,
  CreatorJob,
  CreatorJson,
  CreatorPreflightResponse,
  CreatorStageRun
} from '@opencreator/protocol';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import type { CreatorWebService } from '../../services/creator-service.js';
import { createCreatorSnapshotSubscription, type CreatorConnectionState } from '../../runtime/creator-sse.js';
import { useRuntimeRecovery } from '../../runtime/runtime-recovery.js';
import { CreatorSessionContext } from './creator-session-context.js';
import { normalizePageIssue } from '../issues/page-issue-state.js';
import { issueDiagnosticText, presentIssue } from '../issues/issue-catalog.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { createLocalizedCopy } from '../../i18n/localized-copy.js';

export type CreatorSessionContextValue = {
  connection?: CreatorConnectionState;
  reconnect?(): Promise<void>;
  job: CreatorJob;
  state: Record<string, CreatorJson>;
  conflictedFields: string[];
  error: CreatorSessionError | null;
  issues: OpenCreatorIssue[];
  focusedIssue: OpenCreatorIssue | null;
  preflight: CreatorPreflightResponse | null;
  runPreflight(stageId: string, options?: { inputResultVersion?: number }): Promise<CreatorPreflightResponse>;
  updateDraft(
    patch: Record<string, CreatorJson>,
    options?: { semantic?: boolean; persist?: boolean; userEdited?: boolean }
  ): void;
  flush(): Promise<void>;
  clearError(): void;
  captureCreatorFailure(
    operation: string,
    cause: unknown,
    fallbackMessage?: string,
    source?: 'upload' | 'preflight' | 'agent' | 'client'
  ): OpenCreatorIssue;
  repairIssue(issue: OpenCreatorIssue): Promise<void>;
  focusIssue(issue: OpenCreatorIssue | null): void;
  askPendingIssue(question: string, issue: OpenCreatorIssue): void;
  applyRemoteSnapshot(job: CreatorJob): void;
  applyAction(request: Omit<CreatorActionRequest, 'expectedRevision'>, options?: { serverPreflight?: boolean }): Promise<CreatorJob>;
  cancelJob(): Promise<void>;
  resumeJob(): Promise<void>;
  controlDownload?(stageRunId: string, action: 'pause' | 'resume' | 'cancel'): Promise<void>;
  uploadSourceVideo(file: File): Promise<void>;
  uploadReferenceImage(file: File): Promise<void>;
  uploadVideoReference?(file: File): Promise<{ assetId: string; expiresAt: string }>;
  uploadArticleImage(file: File): Promise<CreatorArtifact>;
  uploadSourceDocument(file: File): Promise<void>;
  openArtifact(artifactId: string): Promise<Response>;
  openDownloadThumbnail(probeArtifactId: string): Promise<Response>;
  openSubtitlePreview?: CreatorWebService['openSubtitlePreview'];
  prepareSubtitleRender?: CreatorWebService['prepareSubtitleRender'];
  openSubtitleFont?: CreatorWebService['openSubtitleFont'];
  dubbing?: CreatorWebService['dubbing'];
  openArtifactJson<T = unknown>(artifactId: string): Promise<T>;
  agentSession: CreatorAgentSession | null;
  turns: CreatorAgentTurn[];
  items: CreatorAgentItem[];
  approvals: CreatorAgentApproval[];
  agentBusy: boolean;
  runAgentTurn(message: string, sandbox?: CreatorAgentTurnRequest['sandbox']): Promise<void>;
  steerAgentTurn(message: string): Promise<void>;
  interruptAgentTurn(): Promise<void>;
  respondAgentApproval(
    approvalId: string,
    decision: Extract<CreatorAgentApprovalStatus, 'approved' | 'rejected' | 'canceled'>,
    processGeneration: number
  ): Promise<void>;
};

type CreatorClientFailureSession = Pick<
  CreatorSessionContextValue,
  'captureCreatorFailure' | 'openArtifact'
>;

export async function captureCreatorClientFailure<T>(
  session: Pick<CreatorSessionContextValue, 'captureCreatorFailure'> | null | undefined,
  operation: string,
  fallbackMessage: string,
  task: () => T | Promise<T>
): Promise<T> {
  try {
    return await task();
  } catch (cause) {
    session?.captureCreatorFailure(operation, cause, fallbackMessage, 'client');
    throw cause;
  }
}

export async function readCreatorArtifactText(
  session: CreatorClientFailureSession,
  artifactId: string,
  operation: string,
  fallbackMessage: string
): Promise<string> {
  const response = await session.openArtifact(artifactId);
  return captureCreatorClientFailure(session, operation, fallbackMessage, async () => {
    if (!response.ok) throw new Error(`Creator artifact request failed: ${response.status}`);
    return response.text();
  });
}

export async function createCreatorArtifactObjectUrl(
  session: CreatorClientFailureSession,
  artifactId: string,
  operation: string,
  fallbackMessage: string
): Promise<string> {
  const response = await session.openArtifact(artifactId);
  return captureCreatorClientFailure(session, operation, fallbackMessage, async () => {
    if (!response.ok) throw new Error(`Creator artifact request failed: ${response.status}`);
    return URL.createObjectURL(await response.blob());
  });
}

export type CreatorSessionError = {
  code: string;
  message: string;
};

export class CreatorPreflightBlockedError extends Error {
  readonly code: string;
  readonly publicFacts: PublicErrorFacts;
  constructor(readonly result: CreatorPreflightResponse) {
    const failure = creatorPreflightFailure(result);
    super(failure.message);
    this.name = 'CreatorPreflightBlockedError';
    this.code = failure.code;
    this.publicFacts = failure.publicFacts;
  }
}

export function CreatorSessionProvider(props: {
  initialJob: CreatorJob;
  ensureJob?: (state: Record<string, CreatorJson>) => Promise<CreatorJob>;
  onPreJobFailure?(operation: string, cause: unknown, fallbackMessage: string): void;
  onAskPendingIssue?(issue: OpenCreatorIssue, question: string): void;
  externalIssues?: OpenCreatorIssue[];
  service: Pick<CreatorWebService, 'applyAction' | 'runAgentTurn'> & Partial<Pick<CreatorWebService,
    | 'startAgentTurn'
    | 'steerAgentTurn'
    | 'interruptAgentTurn'
    | 'respondAgentApproval'
    | 'getAgentHistory'
    | 'getAgentTimeline'
    | 'getJob'
    | 'listIssues'
    | 'reportClientIssue'
    | 'openArtifact'
    | 'openDownloadThumbnail'
    | 'openSubtitlePreview'
    | 'prepareSubtitleRender'
    | 'openSubtitleFont'
    | 'dubbing'
    | 'uploadReferenceImage'
    | 'uploadVideoReference'
    | 'uploadArticleImage'
    | 'uploadSourceVideo'
    | 'uploadSourceDocument'
    | 'cancelJob'
    | 'resumeJob'
    | 'controlDownload'
    | 'preflight'
    | 'subscribeJobEvents'>>;
  children: ReactNode;
}) {
  const { language } = useAppLanguage();
  const [confirmedJob, setConfirmedJob] = useState(props.initialJob);
  const [connection, setConnection] = useState<CreatorConnectionState>({ status: 'connecting', attempt: 0 });
  const subscriptionRef = useRef<ReturnType<typeof createCreatorSnapshotSubscription<CreatorJob, CreatorEventEnvelope>>>();
  const runtimeEpoch = useRuntimeRecovery()?.epoch ?? 0;
  const reconnect = useCallback(async () => { await subscriptionRef.current?.retry(); }, []);
  const [draft, setDraft] = useState<Record<string, CreatorJson>>({});
  const [conflictedFields, setConflictedFields] = useState<string[]>([]);
  const [error, setError] = useState<CreatorSessionError | null>(null);
  const [localIssues, setLocalIssues] = useState<OpenCreatorIssue[]>([]);
  const [focusedIssueId, setFocusedIssueId] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<CreatorPreflightResponse | null>(null);
  const [agentSession, setAgentSession] = useState<CreatorAgentSession | null>(null);
  const [turns, setTurns] = useState<CreatorAgentTurn[]>([]);
  const [items, setItems] = useState<CreatorAgentItem[]>([]);
  const [approvals, setApprovals] = useState<CreatorAgentApproval[]>([]);
  const timerRef = useRef<number>();
  const ensureJobWorkRef = useRef<Promise<CreatorJob> | null>(null);
  const flushWorkRef = useRef<Promise<void> | null>(null);
  const activeActionWorkRef = useRef<Promise<unknown> | null>(null);
  const confirmedRef = useRef(confirmedJob);
  const draftRef = useRef(draft);
  const dirtyRef = useRef(new Set<string>());
  const deferredFieldsRef = useRef(new Set<string>());
  const timelineReloadWorkRef = useRef<Promise<void> | null>(null);
  const timelineReloadRequestedRef = useRef(false);
  const artifactJsonCacheRef = useRef(new Map<string, Promise<unknown>>());
  const localIssuesRef = useRef(localIssues);
  const capturedIssueByCauseRef = useRef(new WeakMap<object, OpenCreatorIssue>());
  const captureFailureRef = useRef<CreatorSessionContextValue['captureCreatorFailure'] | null>(null);
  confirmedRef.current = confirmedJob;
  localIssuesRef.current = localIssues;

  const ensurePersistedJob = useCallback((userEdited = false): Promise<CreatorJob> => {
    if (!isPendingCreatorJob(confirmedRef.current)) {
      return Promise.resolve(confirmedRef.current);
    }
    if (ensureJobWorkRef.current !== null) return ensureJobWorkRef.current;
    if (props.ensureJob === undefined) {
      return Promise.reject(new Error('Creator job persistence is unavailable'));
    }

    const capturedDraft = { ...draftRef.current };
    const creationState = {
      ...confirmedRef.current.state,
      ...capturedDraft,
      __creatorUserEdited: userEdited || confirmedRef.current.state.__creatorUserEdited === true || capturedDraft.__creatorUserEdited === true
    };
    const work = props.ensureJob(creationState).then(next => {
      confirmedRef.current = next;
      setConfirmedJob(next);

      const currentDraft = draftRef.current;
      const remainingDraft = Object.fromEntries(Object.entries(currentDraft).filter(([field, value]) => (
        !(field in capturedDraft) || !sameCreatorJson(value, capturedDraft[field])
      ))) as Record<string, CreatorJson>;
      draftRef.current = remainingDraft;
      dirtyRef.current = new Set([...dirtyRef.current].filter(field => field in remainingDraft));
      deferredFieldsRef.current = new Set([...deferredFieldsRef.current].filter(field => field in remainingDraft));
      setDraft(remainingDraft);
      setConflictedFields([]);
      setError(null);
      return next;
    }).finally(() => {
      if (ensureJobWorkRef.current === work) ensureJobWorkRef.current = null;
    });
    ensureJobWorkRef.current = work;
    return work;
  }, [props.ensureJob]);

  const flush = useCallback((): Promise<void> => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    // Defaults are inputs for the next edit or command, not edits on their own.
    for (const field of deferredFieldsRef.current) dirtyRef.current.add(field);
    deferredFieldsRef.current.clear();
    if (flushWorkRef.current !== null) return flushWorkRef.current;

    const work = (async () => {
      let requestRevision = confirmedRef.current.revision;
      try {
        while (dirtyRef.current.size > 0) {
          if (activeActionWorkRef.current !== null) {
            await activeActionWorkRef.current.catch(() => undefined);
            continue;
          }
          if (isPendingCreatorJob(confirmedRef.current)) {
            await ensurePersistedJob();
            continue;
          }
          if (typeof props.service.applyAction !== 'function') return;

          const fields = [...dirtyRef.current];
          const capturedDraft = Object.fromEntries(
            fields.map(field => [field, draftRef.current[field]])
          ) as Record<string, CreatorJson>;
          requestRevision = confirmedRef.current.revision;
          const response = await props.service.applyAction(confirmedRef.current.id, {
            action: 'update-settings',
            expectedRevision: requestRevision,
            input: {
              patch: capturedDraft,
              activityMode: 'draft',
              objectId: [...fields].sort().join(',')
            }
          });
          confirmedRef.current = response.job;
          setConfirmedJob(response.job);

          const currentDraft = draftRef.current;
          const remainingDraft = Object.fromEntries(Object.entries(currentDraft).filter(([field, value]) => (
            !(field in capturedDraft) || !sameCreatorJson(value, capturedDraft[field])
          ))) as Record<string, CreatorJson>;
          const remainingDirty = new Set([...dirtyRef.current].filter(field => field in remainingDraft));
          draftRef.current = remainingDraft;
          dirtyRef.current = remainingDirty;
          setDraft(remainingDraft);
          setConflictedFields(current => current.filter(field => remainingDirty.has(field)));
        }
        setError(null);
      } catch (cause) {
        if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
          setError(toSessionError(cause));
          captureFailureRef.current?.('creator.update-settings', cause);
        }
        throw cause;
      }
    })().finally(() => {
      if (flushWorkRef.current === work) flushWorkRef.current = null;
    });
    flushWorkRef.current = work;
    return work;
  }, [ensurePersistedJob, props.service]);

  useEffect(() => () => {
    if (dirtyRef.current.size === 0) {
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
      return;
    }
    void flush().catch(() => undefined);
  }, [flush]);

  const artifactIdentity = confirmedJob.artifacts
    .map(artifact => `${artifact.id}:${artifact.status}`)
    .join('|');
  useEffect(() => {
    artifactJsonCacheRef.current.clear();
  }, [artifactIdentity, confirmedJob.id]);

  const updateDraft = useCallback((
    patch: Record<string, CreatorJson>,
    options: { semantic?: boolean; persist?: boolean; userEdited?: boolean } = {}
  ) => {
    const currentState = { ...confirmedRef.current.state, ...draftRef.current };
    // Multiple model fields can initialize in the same render. Merge their
    // individual choices against the latest draft so they cannot overwrite one another.
    if (isRecord(patch.officialModels)) {
      patch = { ...patch, officialModels: {
        ...(isRecord(currentState.officialModels) ? currentState.officialModels : {}),
        ...patch.officialModels
      } };
    }
    const userEdit = options.persist !== false && options.userEdited !== false;
    const changedPatch = Object.fromEntries(Object.entries(patch).filter(([field, value]) => (
      !sameCreatorJson(currentState[field], value) || (userEdit && deferredFieldsRef.current.has(field))
    ))) as Record<string, CreatorJson>;
    const changedFields = Object.keys(changedPatch);
    if (changedFields.length === 0) return;

    const persistedPatch = userEdit ? { ...changedPatch, __creatorUserEdited: true } : changedPatch;
    const nextDraft = { ...draftRef.current, ...persistedPatch };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    if (options.persist === false) return;
    // Only a fresh, persisted draft needs its initial settings saved immediately.
    const job = confirmedRef.current;
    const initializingDraft = job.status === 'draft' && !isPendingCreatorJob(job)
      && job.stages.length === 0 && job.artifacts.length === 0;
    if (options.userEdited === false && !initializingDraft) {
      for (const field of changedFields) {
        if (!dirtyRef.current.has(field)) deferredFieldsRef.current.add(field);
      }
      return;
    }

    for (const field of Object.keys(persistedPatch)) {
      deferredFieldsRef.current.delete(field);
      dirtyRef.current.add(field);
    }
    if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      void flush().catch(() => undefined);
    }, options.semantic === true ? 0 : 350);
  }, [flush]);

  const clearError = useCallback(() => setError(null), []);

  const acceptAuthoritativeIssue = useCallback((issue: OpenCreatorIssue) => {
    if (issue.scope.kind !== 'creator-job' || issue.scope.jobId !== confirmedRef.current.id) return;
    const replacedIds = new Set(localIssuesRef.current
      .filter(candidate => candidate.fingerprint === issue.fingerprint)
      .map(candidate => candidate.id));
    const next = mergeIssueIntoJob(confirmedRef.current, issue);
    confirmedRef.current = next;
    setConfirmedJob(next);
    setLocalIssues(current => current.filter(candidate => candidate.fingerprint !== issue.fingerprint));
    setFocusedIssueId(current => current !== null && replacedIds.has(current) ? issue.id : current);
  }, []);

  const reportLocalIssue = useCallback((issue: OpenCreatorIssue) => {
    if (
      props.service.reportClientIssue === undefined
      || isPendingCreatorJob(confirmedRef.current)
      || issue.scope.kind !== 'creator-job'
    ) return;
    void props.service.reportClientIssue(confirmedRef.current.id, {
      clientIssueId: issue.id,
      code: issue.code,
      source: issue.source === 'upload' || issue.source === 'preflight' || issue.source === 'agent'
        ? issue.source
        : 'client',
      ...(issue.operation === undefined ? {} : { operation: issue.operation }),
      ...(issue.stageId === undefined ? {} : { stageId: issue.stageId }),
      ...(issue.scopeKey === undefined ? {} : { scopeKey: issue.scopeKey }),
      fallbackMessage: issue.fallbackMessage
    }).then(response => {
      setLocalIssues(current => current.filter(candidate => candidate.id !== response.clientIssueId));
      setFocusedIssueId(current => current === response.clientIssueId ? response.issue.id : current);
      acceptAuthoritativeIssue(response.issue);
    }).catch(() => undefined);
  }, [acceptAuthoritativeIssue, props.service]);

  const captureCreatorFailure = useCallback((
    operation: string,
    cause: unknown,
    fallbackMessage = 'The operation did not complete. Check diagnostics in the Agent panel.',
    source: 'upload' | 'preflight' | 'agent' | 'client' = 'client'
  ): OpenCreatorIssue => {
    const causeObject = typeof cause === 'object' && cause !== null ? cause : undefined;
    const captured = causeObject === undefined
      ? undefined
      : capturedIssueByCauseRef.current.get(causeObject);
    if (captured !== undefined) return captured;
    if (confirmedRef.current.id.startsWith('pending:')) {
      const pageIssue = normalizePageIssue('creator-launch', operation, cause, fallbackMessage);
      if (causeObject !== undefined) capturedIssueByCauseRef.current.set(causeObject, pageIssue);
      props.onPreJobFailure?.(operation, cause, fallbackMessage);
      return pageIssue;
    }
    const candidate = (cause as { issue?: unknown } | null)?.issue;
    if (
      isOpenCreatorIssue(candidate)
      && candidate.scope.kind === 'creator-job'
      && candidate.scope.jobId === confirmedRef.current.id
    ) {
      acceptAuthoritativeIssue(candidate);
      if (causeObject !== undefined) capturedIssueByCauseRef.current.set(causeObject, candidate);
      return candidate;
    }
    const pageIssue = normalizePageIssue(
      'creator-session',
      operation,
      isOpenCreatorIssue(candidate) && candidate.scope.kind === 'creator-job'
        ? new Error('Creator issue scope mismatch')
        : cause,
      fallbackMessage
    );
    const issue: OpenCreatorIssue = {
      ...pageIssue,
      id: pageIssue.id.replace(/^page:/, 'local:'),
      scope: { kind: 'creator-job', jobId: confirmedRef.current.id },
      source,
      repairActions: [{ kind: 'focus-agent' }]
    };
    if (causeObject !== undefined) capturedIssueByCauseRef.current.set(causeObject, issue);
    setLocalIssues(current => {
      const previous = current.find(item => item.fingerprint === issue.fingerprint);
      if (previous === undefined) return [...current, issue];
      return current.map(item => item.id === previous.id ? {
        ...issue,
        id: previous.id,
        diagnosticId: previous.diagnosticId,
        occurredAt: previous.occurredAt,
        occurrenceCount: previous.occurrenceCount + 1
      } : item);
    });
    reportLocalIssue(issue);
    return issue;
  }, [acceptAuthoritativeIssue, props.onPreJobFailure, reportLocalIssue]);
  captureFailureRef.current = captureCreatorFailure;

  const focusIssue = useCallback((issue: OpenCreatorIssue | null) => {
    setFocusedIssueId(issue?.id ?? '');
  }, []);

  const askPendingIssue = useCallback((question: string, issue: OpenCreatorIssue) => {
    if (props.onAskPendingIssue === undefined) throw new Error('Agent inquiry is unavailable before task creation');
    props.onAskPendingIssue(issue, question);
  }, [props.onAskPendingIssue]);

  const runPreflight = useCallback(async (stageId: string, options?: { inputResultVersion?: number; launch?: boolean }) => {
    if (props.service.preflight === undefined) {
      const cause = new Error('Creator preflight is unavailable');
      captureCreatorFailure('creator.preflight', cause, 'Preflight checks are unavailable. Try again later.', 'preflight');
      throw cause;
    }
    await flush();
    await ensurePersistedJob();
    try {
      const result = options?.inputResultVersion === undefined && !options?.launch
        ? await props.service.preflight(confirmedRef.current.id, stageId)
        : await props.service.preflight(confirmedRef.current.id, stageId, options);
      setPreflight(result);
      if (!result.canStart) throw new CreatorPreflightBlockedError(result);
      return result;
    } catch (cause) {
      captureCreatorFailure('creator.preflight', cause, 'Preflight checks failed. Review diagnostics and fix the issue before retrying.', 'preflight');
      throw cause;
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const applyRemoteSnapshot = useCallback((next: CreatorJob) => {
    const current = confirmedRef.current;
    if (next.id === current.id && (next.revision < current.revision
      || next.revision === current.revision && next.stages.some(stage => {
        const previous = current.stages.find(candidate => candidate.id === stage.id);
        return previous !== undefined && terminalCreatorStage(previous.status)
          && (stage.status === 'queued' || stage.status === 'running');
      }))) return;
    if (next.id === current.id) {
      const stages = next.stages.map(stage => {
        const previous = current.stages.find(candidate => candidate.id === stage.id);
        return previous
          ? olderDownloadProgress(stage, previous) ? previous : mergeMonotonicStageProgress(stage, previous)
          : stage;
      });
      if (stages.some((stage, index) => stage !== next.stages[index])) next = { ...next, stages };
    }
    // A remote edit takes precedence over an uncommitted local default.
    const superseded = [...deferredFieldsRef.current].filter(field => !sameCreatorJson(current.state[field], next.state[field]));
    if (superseded.length > 0) {
      const remaining = { ...draftRef.current };
      for (const field of superseded) {
        deferredFieldsRef.current.delete(field);
        delete remaining[field];
      }
      draftRef.current = remaining;
      setDraft(remaining);
    }
    const conflicts = [...dirtyRef.current].filter(field => (
      JSON.stringify(next.state[field]) !== JSON.stringify(draftRef.current[field])
    ));
    confirmedRef.current = next;
    setConfirmedJob(next);
    const authoritativeByFingerprint = new Map(
      (next.issues ?? []).map(issue => [issue.fingerprint, issue] as const)
    );
    const replacedLocalIds = new Map(localIssuesRef.current.flatMap(issue => {
      const authoritative = authoritativeByFingerprint.get(issue.fingerprint);
      return authoritative === undefined ? [] : [[issue.id, authoritative.id] as const];
    }));
    setLocalIssues(current => current.filter(issue => !authoritativeByFingerprint.has(issue.fingerprint)));
    setFocusedIssueId(current => current === null ? null : replacedLocalIds.get(current) ?? current);
    setConflictedFields(conflicts);
    setError(null);
  }, []);

  const loadAgentTimeline = useCallback(async () => {
    const jobId = confirmedRef.current.id;
    if (isPendingCreatorJob(confirmedRef.current)) return;
    const response = props.service.getAgentTimeline !== undefined
      ? await props.service.getAgentTimeline(jobId)
      : props.service.getAgentHistory !== undefined
        ? await props.service.getAgentHistory(jobId)
        : undefined;
    if (response === undefined) return;
    setAgentSession(response.session);
    setTurns(response.turns);
    setItems(response.items);
    setApprovals(response.approvals);
  }, [props.service]);

  const reloadAgentTimeline = useCallback((): Promise<void> => {
    timelineReloadRequestedRef.current = true;
    if (timelineReloadWorkRef.current !== null) return timelineReloadWorkRef.current;
    const work = (async () => {
      try {
        while (timelineReloadRequestedRef.current) {
          timelineReloadRequestedRef.current = false;
          await loadAgentTimeline();
        }
      } finally {
        timelineReloadWorkRef.current = null;
      }
    })();
    timelineReloadWorkRef.current = work;
    return work;
  }, [loadAgentTimeline]);

  const applyLiveEvent = useCallback((event: CreatorEventEnvelope) => {
    if (event.kind === 'issue_changed' && isOpenCreatorIssue(event.payload.issue)) {
      acceptAuthoritativeIssue(event.payload.issue);
      return;
    }
    const next = mergeCreatorEvent(confirmedRef.current, event);
    if (next === confirmedRef.current) return;
    confirmedRef.current = next;
    setConfirmedJob(next);
  }, [acceptAuthoritativeIssue]);

  useEffect(() => {
    if (props.service.getJob === undefined || props.service.subscribeJobEvents === undefined) {
      setConnection({ status: 'connected', attempt: 0 });
      return;
    }
    if (isPendingCreatorJob(confirmedJob)) {
      setConnection({ status: 'connected', attempt: 0 });
      return;
    }
    const jobId = confirmedJob.id;
    const subscription = createCreatorSnapshotSubscription<CreatorJob, CreatorEventEnvelope>({
      loadSnapshot: async options => (await props.service.getJob!(jobId, options)).job,
      subscribe: (onEvent, onDisconnect) => (
        props.service.subscribeJobEvents!(jobId, onEvent, onDisconnect)
      ),
      onSnapshot(snapshot) {
        applyRemoteSnapshot(snapshot);
        const authoritativeFingerprints = new Set(
          (snapshot.issues ?? []).map(issue => issue.fingerprint)
        );
        for (const issue of localIssuesRef.current) {
          if (!authoritativeFingerprints.has(issue.fingerprint)) reportLocalIssue(issue);
        }
        // A reconnect can miss the Agent event that completed the active turn.
        // Reconcile the timeline whenever the authoritative job snapshot reloads.
        void reloadAgentTimeline().catch(() => undefined);
      },
      onEvent(event) {
        applyLiveEvent(event);
        if (event.kind.startsWith('agent_')) {
          void reloadAgentTimeline().catch(() => undefined);
        }
      },
      onState: setConnection,
      shouldReloadSnapshot(event) {
        return event.kind === 'snapshot_changed'
          || event.kind === 'stage_progress' && isRecord(event.payload.stage)
            && typeof event.payload.stage.status === 'string' && terminalCreatorStage(event.payload.stage.status);
      },
      shouldReconcileSnapshot() {
        const job = confirmedRef.current;
        return job.status === 'running' || job.stages.some(stage => stage.status === 'running' || stage.status === 'queued');
      }
    });
    subscriptionRef.current = subscription;
    void subscription.start();
    return () => {
      subscription.close();
      if (subscriptionRef.current === subscription) subscriptionRef.current = undefined;
    };
  }, [applyLiveEvent, applyRemoteSnapshot, confirmedJob.id, props.service, reloadAgentTimeline, reportLocalIssue, runtimeEpoch]);

  useEffect(() => {
    if (
      props.service.getAgentTimeline === undefined
      && props.service.getAgentHistory === undefined
    ) return;
    if (isPendingCreatorJob(confirmedJob)) return;
    void reloadAgentTimeline().catch(() => undefined);
  }, [confirmedJob.id, props.service, reloadAgentTimeline]);

  const applyAction = useCallback(async (
    request: Omit<CreatorActionRequest, 'expectedRevision'>,
    options?: { serverPreflight?: boolean }
  ) => {
    let requestRevision = confirmedRef.current.revision;
    try {
      if (activeActionWorkRef.current !== null) {
        await activeActionWorkRef.current.catch(() => undefined);
      }
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      if (request.action === 'run-stage' && !options?.serverPreflight && props.service.preflight !== undefined) {
        const stageId = request.input.stageId;
        if (typeof stageId === 'string') await runPreflight(stageId, {
          launch: true,
          ...(typeof request.input.inputResultVersion === 'number' ? { inputResultVersion: request.input.inputResultVersion } : {})
        });
      }
      await flush();
      requestRevision = confirmedRef.current.revision;
      const trackedPromise = props.service.applyAction(confirmedRef.current.id, {
        ...request,
        expectedRevision: requestRevision
      }).then(response => {
        applyRemoteSnapshot(response.job);
        return response;
      });
      activeActionWorkRef.current = trackedPromise;
      await trackedPromise.finally(() => {
        if (activeActionWorkRef.current === trackedPromise) {
          activeActionWorkRef.current = null;
        }
      });
      setError(null);
      return confirmedRef.current;
    } catch (cause) {
      const blocked = (cause as { details?: { preflight?: CreatorPreflightResponse } } | null)?.details?.preflight;
      if (options?.serverPreflight && blocked?.canStart === false && Array.isArray(blocked.blocked)) setPreflight(blocked);
      const nextError = toSessionError(cause);
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(nextError);
        captureCreatorFailure('creator.action', cause);
        if (
          nextError.code === 'creator_revision_conflict'
          && props.service.getJob !== undefined
        ) {
          const response = await props.service.getJob(confirmedRef.current.id).catch(() => undefined);
          if (response !== undefined) applyRemoteSnapshot(response.job);
        }
      }
      throw cause;
    }
  }, [applyRemoteSnapshot, captureCreatorFailure, ensurePersistedJob, flush, props.service, runPreflight]);

  const repairIssue = useCallback(async (issue: OpenCreatorIssue) => {
    const action = issue.repairActions.find(candidate => (
      candidate.kind === 'retry-operation'
      && candidate.operationId === 'creator.retry-stage'
    ));
    if (action === undefined || issue.stageId === undefined || issue.status !== 'open') return;
    const failedStage = confirmedRef.current.stages.find(stage => stage.id === issue.stageRunId);
    const inputResultVersion = failedStage?.progress.inputResultVersion;
    await applyAction({
      action: 'run-stage',
      input: { stageId: issue.stageId,
        ...(confirmedRef.current.templateId === 'video-translation' && issue.stageId === 'subtitle' && failedStage
          ? { resumedFromStageRunId: failedStage.id } : {}),
        ...(typeof inputResultVersion === 'number' ? { inputResultVersion } : {}) },
      repairIssueId: issue.id
    });
  }, [applyAction]);

  const uploadSourceVideo = useCallback(async (file: File) => {
    if (props.service.uploadSourceVideo === undefined) {
      const cause = new Error('Creator source upload transport is unavailable');
      captureCreatorFailure('creator.upload-source-video', cause, 'Source video upload is unavailable. Try again later.', 'upload');
      throw cause;
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      const response = await props.service.uploadSourceVideo(confirmedRef.current.id, {
        file,
        expectedRevision: requestRevision
      });
      confirmedRef.current = response.job;
      setConfirmedJob(response.job);
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.upload-source-video', cause, 'Source video upload did not complete. Check the file and try again.', 'upload');
      }
      throw cause;
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const uploadReferenceImage = useCallback(async (file: File) => {
    if (props.service.uploadReferenceImage === undefined) {
      const cause = new Error('Creator reference upload transport is unavailable');
      captureCreatorFailure('creator.upload-reference-image', cause, 'Reference image upload is unavailable. Try again later.', 'upload');
      throw cause;
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      const response = await props.service.uploadReferenceImage(confirmedRef.current.id, {
        file,
        expectedRevision: requestRevision
      });
      confirmedRef.current = response.job;
      setConfirmedJob(response.job);
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.upload-reference-image', cause, 'Reference image upload did not complete. Check the file and try again.', 'upload');
      }
      throw cause;
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const uploadArticleImage = useCallback(async (file: File): Promise<CreatorArtifact> => {
    if (props.service.uploadArticleImage === undefined) {
      const cause = new Error('Creator article image upload transport is unavailable');
      captureCreatorFailure('creator.upload-article-image', cause, 'Article image upload is unavailable. Try again later.', 'upload');
      throw cause;
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      const response = await props.service.uploadArticleImage(confirmedRef.current.id, {
        file,
        expectedRevision: requestRevision
      });
      confirmedRef.current = response.job;
      setConfirmedJob(response.job);
      setError(null);
      return response.artifact;
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.upload-article-image', cause, 'Article image upload did not complete. Check the file and try again.', 'upload');
      }
      throw cause;
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const uploadSourceDocument = useCallback(async (file: File) => {
    if (props.service.uploadSourceDocument === undefined) {
      const cause = new Error('Creator document upload transport is unavailable');
      captureCreatorFailure('creator.upload-source-document', cause, 'Source document upload is unavailable. Try again later.', 'upload');
      throw cause;
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      const response = await props.service.uploadSourceDocument(confirmedRef.current.id, {
        file,
        expectedRevision: requestRevision
      });
      confirmedRef.current = response.job;
      setConfirmedJob(response.job);
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.upload-source-document', cause, 'Source document upload did not complete. Check the file and try again.', 'upload');
      }
      throw cause;
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const cancelJob = useCallback(async () => {
    if (props.service.cancelJob === undefined) {
      const cause = new Error('Creator job cancellation is unavailable');
      captureCreatorFailure('creator.cancel-job', cause);
      throw cause;
    }
    try {
      await ensurePersistedJob();
      const response = await props.service.cancelJob(confirmedRef.current.id);
      applyRemoteSnapshot(response.job);
      setError(null);
    } catch (cause) {
      setError(toSessionError(cause));
      captureCreatorFailure('creator.cancel-job', cause);
      throw cause;
    }
  }, [applyRemoteSnapshot, captureCreatorFailure, ensurePersistedJob, props.service]);

  const resumeJob = useCallback(async () => {
    if (props.service.resumeJob === undefined) {
      const cause = new Error('Creator job resume is unavailable');
      captureCreatorFailure('creator.resume-job', cause);
      throw cause;
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob();
      requestRevision = confirmedRef.current.revision;
      const response = await props.service.resumeJob(confirmedRef.current.id);
      applyRemoteSnapshot(response.job);
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.resume-job', cause);
      }
      throw cause;
    }
  }, [applyRemoteSnapshot, captureCreatorFailure, ensurePersistedJob, flush, props.service]);

  const controlDownload = useCallback(async (stageRunId: string, action: 'pause' | 'resume' | 'cancel') => {
    if (!props.service.controlDownload) throw new Error('Download control is unavailable');
    try {
      const response = await props.service.controlDownload(confirmedRef.current.id, stageRunId, action);
      applyRemoteSnapshot(response.job);
      setError(null);
    } catch (cause) {
      setError(toSessionError(cause));
      captureCreatorFailure(`creator.download-${action}`, cause);
      throw cause;
    }
  }, [applyRemoteSnapshot, captureCreatorFailure, props.service]);

  const openArtifact = useCallback(async (artifactId: string) => {
    if (props.service.openArtifact === undefined) {
      const cause = new Error('Creator artifact transport is unavailable');
      captureCreatorFailure('creator.open-artifact', cause, 'Could not open the output. Try again later.');
      throw cause;
    }
    try {
      return await props.service.openArtifact(confirmedRef.current.id, artifactId);
    } catch (cause) {
      captureCreatorFailure('creator.open-artifact', cause, 'Could not open the output. Try again later.');
      throw cause;
    }
  }, [captureCreatorFailure, props.service]);

  const openDownloadThumbnail = useCallback(async (probeArtifactId: string) => {
    if (props.service.openDownloadThumbnail === undefined) throw new Error('Video thumbnail transport is unavailable');
    return await props.service.openDownloadThumbnail(confirmedRef.current.id, probeArtifactId);
  }, [props.service]);

  const openArtifactJson = useCallback(<T,>(artifactId: string): Promise<T> => {
    const cached = artifactJsonCacheRef.current.get(artifactId);
    if (cached !== undefined) return cached as Promise<T>;
    const request = openArtifact(artifactId).then(async response => {
      return captureCreatorClientFailure(
        { captureCreatorFailure },
        'creator.read-artifact-json',
        'Could not read the output content. Try again later.',
        async () => {
          if (!response.ok) throw new Error(`Creator artifact request failed: ${response.status}`);
          return response.json() as Promise<T>;
        }
      );
    }).catch(error => {
      artifactJsonCacheRef.current.delete(artifactId);
      throw error;
    });
    artifactJsonCacheRef.current.set(artifactId, request);
    return request;
  }, [captureCreatorFailure, openArtifact]);

  const runAgentTurn = useCallback(async (
    message: string,
    sandbox?: CreatorAgentTurnRequest['sandbox']
  ) => {
    const content = message.trim();
    if (!content) return;
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      await ensurePersistedJob(true);
      requestRevision = confirmedRef.current.revision;
      const clientMessageId = createClientMessageId();
      const start = props.service.startAgentTurn ?? props.service.runAgentTurn;
      const openIssues = [...(confirmedRef.current.issues ?? []), ...localIssuesRef.current]
        .filter(issue => issue.status === 'open');
      const focused = openIssues.find(issue => issue.id === focusedIssueId)
        ?? (focusedIssueId === null ? openIssues.at(-1) : undefined);
      const authoritativeIssueId = focused?.scope.kind === 'creator-job'
        && confirmedRef.current.issues?.some(issue => issue.id === focused.id)
        ? focused.id
        : undefined;
      const contextualMessage = focused !== undefined && authoritativeIssueId === undefined
        ? `${content}\n\n${createLocalizedCopy(language)('相关错误：', 'Related error: ', 'Relaterat fel: ')}${presentIssue(focused, language).description}\n${issueDiagnosticText(focused, language)}`
        : content;
      const response = await start(confirmedRef.current.id, {
        message: contextualMessage,
        clientMessageId,
        ...(sandbox === undefined ? {} : { sandbox }),
        ...(authoritativeIssueId === undefined ? {} : { focusedIssueId: authoritativeIssueId })
      });
      if (response.action !== undefined) {
        confirmedRef.current = response.action.job;
        setConfirmedJob(response.action.job);
      }
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.agent-turn', cause, 'The Agent could not complete the diagnosis. Review the issue details and retry.', 'agent');
      }
      throw cause;
    } finally {
      await reloadAgentTimeline().catch(() => undefined);
    }
  }, [captureCreatorFailure, ensurePersistedJob, flush, focusedIssueId, language, props.service, reloadAgentTimeline]);

  const steerAgentTurn = useCallback(async (message: string) => {
    const content = message.trim();
    if (!content) return;
    if (props.service.steerAgentTurn === undefined) {
      throw new Error('Creator Agent steering is unavailable');
    }
    let requestRevision = confirmedRef.current.revision;
    try {
      await flush();
      requestRevision = confirmedRef.current.revision;
      await props.service.steerAgentTurn(confirmedRef.current.id, {
        message: content,
        clientMessageId: createClientMessageId()
      });
      setError(null);
    } catch (cause) {
      if (!isSupersededRevisionConflict(cause, requestRevision, confirmedRef.current.revision)) {
        setError(toSessionError(cause));
        captureCreatorFailure('creator.agent-steer', cause, 'The Agent could not receive the additional instructions.', 'agent');
      }
      throw cause;
    } finally {
      await reloadAgentTimeline().catch(() => undefined);
    }
  }, [captureCreatorFailure, flush, props.service, reloadAgentTimeline]);

  const interruptAgentTurn = useCallback(async () => {
    if (props.service.interruptAgentTurn === undefined) return;
    try {
      await props.service.interruptAgentTurn(confirmedRef.current.id);
      setError(null);
    } catch (cause) {
      setError(toSessionError(cause));
      captureCreatorFailure('creator.agent-interrupt', cause, 'The Agent conversation could not be stopped.', 'agent');
      throw cause;
    } finally {
      await reloadAgentTimeline().catch(() => undefined);
    }
  }, [captureCreatorFailure, props.service, reloadAgentTimeline]);

  const respondAgentApproval = useCallback(async (
    approvalId: string,
    decision: Extract<CreatorAgentApprovalStatus, 'approved' | 'rejected' | 'canceled'>,
    processGeneration: number
  ) => {
    if (props.service.respondAgentApproval === undefined) return;
    try {
      await props.service.respondAgentApproval(
        confirmedRef.current.id,
        approvalId,
        { decision, processGeneration }
      );
      setError(null);
    } catch (cause) {
      setError(toSessionError(cause));
      captureCreatorFailure('creator.agent-approval', cause, 'The Agent approval operation did not complete.', 'agent');
      throw cause;
    } finally {
      await reloadAgentTimeline().catch(() => undefined);
    }
  }, [captureCreatorFailure, props.service, reloadAgentTimeline]);

  const agentBusy = turns.some(turn => (
    turn.role === 'assistant'
    && ['queued', 'running', 'waiting_approval'].includes(turn.status)
  ));
  const issues = useMemo(() => mergeVisibleIssues(
    confirmedJob.issues ?? [],
    [...localIssues, ...(props.externalIssues ?? [])]
  ), [confirmedJob.issues, localIssues, props.externalIssues]);
  const focusedIssue = focusedIssueId === null
    ? issues.filter(issue => issue.status === 'open').at(-1) ?? null
    : issues.find(issue => issue.id === focusedIssueId) ?? null;

  const value = useMemo<CreatorSessionContextValue>(() => ({
    connection,
    reconnect,
    job: confirmedJob,
    state: { ...confirmedJob.state, ...draft },
    conflictedFields,
    error,
    issues,
    focusedIssue,
    preflight,
    runPreflight,
    updateDraft,
    flush,
    clearError,
    captureCreatorFailure,
    repairIssue,
    focusIssue,
    askPendingIssue,
    applyRemoteSnapshot,
    applyAction,
    cancelJob,
    resumeJob,
    ...(props.service.controlDownload ? { controlDownload } : {}),
    uploadReferenceImage,
    uploadVideoReference: props.service.uploadVideoReference,
    uploadSourceDocument,
    uploadSourceVideo,
    uploadArticleImage,
    openArtifact,
    openDownloadThumbnail,
    openSubtitlePreview: props.service.openSubtitlePreview,
    prepareSubtitleRender: props.service.prepareSubtitleRender,
    openSubtitleFont: props.service.openSubtitleFont,
    dubbing: props.service.dubbing,
    openArtifactJson,
    agentSession,
    turns,
    items,
    approvals,
    agentBusy,
    runAgentTurn,
    steerAgentTurn,
    interruptAgentTurn,
    respondAgentApproval
  }), [connection, reconnect, agentBusy, agentSession, askPendingIssue, applyAction, applyRemoteSnapshot, approvals, cancelJob, captureCreatorFailure, clearError, confirmedJob, controlDownload, conflictedFields, draft, error, flush, focusIssue, focusedIssue, interruptAgentTurn, issues, items, openArtifact, openDownloadThumbnail, openArtifactJson, preflight, props.service.controlDownload, props.service.dubbing, props.service.openSubtitlePreview, props.service.prepareSubtitleRender, props.service.openSubtitleFont, props.service.uploadVideoReference, repairIssue, respondAgentApproval, resumeJob, runAgentTurn, runPreflight, steerAgentTurn, turns, updateDraft, uploadArticleImage, uploadReferenceImage, uploadSourceDocument, uploadSourceVideo]);

  return (
    <CreatorSessionContext.Provider value={value}>
      {props.children}
    </CreatorSessionContext.Provider>
  );
}

function createClientMessageId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `creator-message-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function mergeCreatorEvent(job: CreatorJob, event: CreatorEventEnvelope): CreatorJob {
  if (event.jobId !== job.id) return job;
  if (event.kind === 'stage_progress') {
    const stage = readCreatorStage(event.payload.stage, job.id);
    if (stage === null) return job;
    const index = job.stages.findIndex(candidate => candidate.id === stage.id);
    const previous = job.stages[index];
    if (previous && olderDownloadProgress(stage, previous)) return job;
    if (previous !== undefined && terminalCreatorStage(previous.status)
      && (stage.status === 'queued' || stage.status === 'running') && event.revision <= job.revision) return job;
    const mergedStage = previous ? mergeMonotonicStageProgress(stage, previous) : stage;
    const stages = index < 0
      ? [...job.stages, stage]
      : job.stages.map(candidate => candidate.id === stage.id ? mergedStage : candidate);
    return {
      ...job,
      stages,
      updatedAt: laterTimestamp(job.updatedAt, event.createdAt)
    };
  }
  if (event.kind === 'activity_changed') {
    const activity = readCreatorActivity(event.payload.activity, job.id);
    if (activity === null) return job;
    const activities = job.activities.some(candidate => candidate.id === activity.id)
      ? job.activities.map(candidate => candidate.id === activity.id ? activity : candidate)
      : [...job.activities, activity];
    return {
      ...job,
      activities,
      updatedAt: laterTimestamp(job.updatedAt, event.createdAt)
    };
  }
  if (event.kind === 'issue_changed') {
    const issue = event.payload.issue;
    if (!isOpenCreatorIssue(issue)) return job;
    if (issue.scope.kind !== 'creator-job' || issue.scope.jobId !== job.id) return job;
    return mergeIssueIntoJob(job, issue);
  }
  return job;
}

function terminalCreatorStage(status: string): boolean {
  return ['succeeded', 'failed', 'canceled', 'interrupted'].includes(status);
}

function olderDownloadProgress(incoming: CreatorStageRun, current: CreatorStageRun): boolean {
  return incoming.stageId === 'download' && incoming.executor === 'download'
    && (Number(incoming.progress.downloadProgressSequence) || 0) < (Number(current.progress.downloadProgressSequence) || 0);
}

function mergeMonotonicStageProgress(incoming: CreatorStageRun, current: CreatorStageRun): CreatorStageRun {
  const currentPercent = current.progress.percent;
  const incomingPercent = incoming.progress.percent;
  const currentPhasePercent = current.progress.phasePercent;
  const incomingPhasePercent = incoming.progress.phasePercent;
  const unknownVideoProviderProgress = incoming.executor === 'video' && incomingPercent === null
    && (incoming.progress.phase === 'queued' || incoming.progress.phase === 'generating');
  const keepPercent = typeof currentPercent === 'number' && Number.isFinite(currentPercent)
    && ((incomingPercent === null && !unknownVideoProviderProgress)
      || (typeof incomingPercent === 'number' && Number.isFinite(incomingPercent) && incomingPercent < currentPercent));
  const keepPhasePercent = current.progress.phase === 'normalizing_media'
    && incoming.progress.phase === 'normalizing_media'
    && typeof currentPhasePercent === 'number' && Number.isFinite(currentPhasePercent)
    && (incomingPhasePercent === null
      || (typeof incomingPhasePercent === 'number' && Number.isFinite(incomingPhasePercent) && incomingPhasePercent < currentPhasePercent));
  if (!keepPercent && !keepPhasePercent) return incoming;
  return {
    ...incoming,
    progress: {
      ...incoming.progress,
      ...(keepPercent ? { percent: currentPercent } : {}),
      ...(keepPhasePercent ? { phasePercent: currentPhasePercent } : {})
    }
  };
}

function mergeIssueIntoJob(job: CreatorJob, issue: OpenCreatorIssue): CreatorJob {
  const current = job.issues ?? [];
  return {
    ...job,
    issues: current.some(candidate => candidate.id === issue.id)
      ? current.map(candidate => candidate.id === issue.id ? issue : candidate)
      : [...current, issue],
    updatedAt: laterTimestamp(job.updatedAt, issue.lastOccurredAt)
  };
}

function mergeVisibleIssues(
  authoritative: OpenCreatorIssue[],
  local: OpenCreatorIssue[]
): OpenCreatorIssue[] {
  const unique = new Map<string, OpenCreatorIssue>();
  for (const issue of [...authoritative, ...local]) {
    if (!unique.has(issue.fingerprint)) unique.set(issue.fingerprint, issue);
  }
  return [...unique.values()].sort((left, right) => (
    left.lastOccurredAt.localeCompare(right.lastOccurredAt)
    || left.id.localeCompare(right.id)
  )).slice(-60);
}

function readCreatorStage(value: CreatorJson | undefined, jobId: string): CreatorStageRun | null {
  if (!isRecord(value) || value.jobId !== jobId || typeof value.id !== 'string') return null;
  if (typeof value.stageId !== 'string' || typeof value.status !== 'string') return null;
  return value as unknown as CreatorStageRun;
}

function readCreatorActivity(value: CreatorJson | undefined, jobId: string): CreatorActivity | null {
  if (!isRecord(value) || value.jobId !== jobId || typeof value.id !== 'string') return null;
  if (typeof value.action !== 'string' || typeof value.createdAt !== 'string') return null;
  return value as unknown as CreatorActivity;
}

function laterTimestamp(left: string, right: string): string {
  return left.localeCompare(right) >= 0 ? left : right;
}

function isRecord(value: CreatorJson | undefined): value is Record<string, CreatorJson> {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function isPendingCreatorJob(job: CreatorJob): boolean {
  return job.id.startsWith('pending:');
}

function sameCreatorJson(left: CreatorJson | undefined, right: CreatorJson | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function useCreatorSession(): CreatorSessionContextValue {
  const value = useContext(CreatorSessionContext);
  if (value === null) throw new Error('CreatorSessionProvider is required');
  return value;
}

export function useOptionalCreatorSession(): CreatorSessionContextValue | null {
  return useContext(CreatorSessionContext);
}

function toSessionError(cause: unknown): CreatorSessionError {
  const candidate = cause as { code?: unknown; message?: unknown };
  return {
    code: typeof candidate?.code === 'string' ? candidate.code : 'creator_request_failed',
    message: typeof candidate?.message === 'string' ? candidate.message : 'Creator request failed'
  };
}

function isSupersededRevisionConflict(
  cause: unknown,
  requestRevision: number,
  confirmedRevision: number
): boolean {
  const candidate = cause as { code?: unknown };
  return candidate?.code === 'creator_revision_conflict'
    && confirmedRevision > requestRevision;
}
