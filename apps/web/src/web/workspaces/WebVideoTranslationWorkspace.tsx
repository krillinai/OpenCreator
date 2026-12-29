import type { ReactNode } from 'react';
import type { CreatorArtifact } from '@opencreator/protocol';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { WebAdapters } from '../adapters/web-adapters.js';

export type WebVideoTranslationWorkspaceProps = {
  adapters: WebAdapters;
  jobId?: string;
  embeddedTabs?: ReactNode;
  initialDubbing?: boolean;
  onBack(): void;
  onJobCreated(jobId: string): void;
};

// DashboardPage checks for completed results before resuming a failed job.
export function resultVersionsFromArtifacts(artifacts: CreatorArtifact[]): number[] {
  return Array.from(new Set(artifacts.filter(artifact =>
    artifact.status === 'completed' && artifact.metadata.previewOnly !== true
    && ['target_subtitle', 'horizontal_video', 'vertical_video', 'bilingual_video'].includes(artifact.kind)
  ).map(artifact => artifact.version)));
}

export default function WebVideoTranslationWorkspace(props: WebVideoTranslationWorkspaceProps) {
  const l = useLocalizedCopy();
  return <section className="creator-tool-embedded" aria-label={l('视频翻译', 'Video Translation')}>
    {props.embeddedTabs}
    <p role="status">{l('视频翻译暂不可用。', 'Video translation is currently unavailable.')}</p>
  </section>;
}
