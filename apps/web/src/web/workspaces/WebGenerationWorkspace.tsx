import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { CreatorJob, GatewayAccountState } from '@opencreator/protocol';
import { CreatorSessionProvider } from '../../features/dashboard/creator-session-store.js';
import { OfficialModelMemoryContext, OfficialServicesContext } from '../../features/dashboard/official-services.js';
import ImageGenerationWorkspace from '../../features/dashboard/ImageGenerationWorkspace.js';
import VideoGenerationWorkspace from '../../features/dashboard/VideoGenerationWorkspace.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { pendingGeneration } from '../adapters/web-creator-service.js';
import { consumeHandoffIntent, type HandoffIntent } from './web-handoff-consumer.js';

export default function WebGenerationWorkspace(props: {
  adapters: WebAdapters;
  tool: 'image-generation' | 'video-generation';
  state?: GatewayAccountState;
  onStateChange(state: GatewayAccountState): void;
  jobId?: string;
  tabs?: ReactNode;
  initialPrompt?: string;
  requireReference?: boolean;
  onBack(): void;
  onGenerated(id: string): void;
}) {
  const { tool, jobId, adapters: { account, creator } } = props;
  const l = useLocalizedCopy();
  const [job, setJob] = useState<CreatorJob | null>(null);
  const [intent, setIntent] = useState<Extract<HandoffIntent, { autoStart: false }>>();
  const initialized = useRef(false);
  useLayoutEffect(() => {
    if (jobId || initialized.current) return;
    initialized.current = true;
    const draft = pendingGeneration(tool);
    const input = consumeHandoffIntent(tool);
    if (input && !input.autoStart) {
      setIntent(input);
      const generation = input.generation;
      if (generation) {
        draft.state.prompt = generation.prompt;
        if (generation.aspectRatio) {
          if (tool === 'image-generation') draft.state.aspectRatio = generation.aspectRatio;
          else draft.state.size = `720p@${generation.aspectRatio}`;
        }
        if (tool === 'video-generation' && generation.duration) draft.state.duration = generation.duration;
      }
    } else if (props.initialPrompt) draft.state.prompt = props.initialPrompt;
    setJob(draft);
  }, [tool, jobId, props.initialPrompt]);
  const [failed, setFailed] = useState(false);
  const current = useRef(jobId);
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    void creator.getJob(jobId).then(({ job }) => {
      if (active && job.templateId === tool) setJob(job);
      else if (active) setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [creator, jobId, tool]);
  if (failed) return <p role="alert">{l('无法打开此生成记录。', 'Could not open this generation.')}
    <button type="button" onClick={props.onBack}>{l('返回', 'Back')}</button></p>;
  if (!job) return <p role="status">{l('加载中…', 'Loading…')}</p>;
  const common = {
    initialReferenceFile: intent?.file,
    requireReference: props.requireReference,
    onBack: props.onBack, gatewayAccountService: account, embedded: !!props.tabs, embeddedTabs: props.tabs,
    onGenerated() { if (current.current && current.current !== jobId) props.onGenerated(current.current); }
  };
  return <>
  {intent?.reselect && <p className="web-handoff-message" role="status">{l(
    '未能带入创作内容，请重新输入提示词或选择参考图。', 'Your draft could not be transferred. Enter your prompt or select the reference image again.')}</p>}
  <CreatorSessionProvider initialJob={job} service={creator} ensureJob={async state => {
    const created = await creator.createJob(tool, state);
    current.current = created.id;
    return created;
  }}>
    <OfficialModelMemoryContext.Provider value={account.rememberTaskModel ? {
      service: { getState: account.getState, rememberTaskModel: account.rememberTaskModel },
      onStateChange: props.onStateChange
    } : null}>
      <OfficialServicesContext.Provider value={props.state}>
        {tool === 'image-generation' ? <ImageGenerationWorkspace {...common} />
          : <VideoGenerationWorkspace {...common} quoteVideo={creator.videoQuote} />}
      </OfficialServicesContext.Provider>
    </OfficialModelMemoryContext.Provider>
  </CreatorSessionProvider></>;
}
