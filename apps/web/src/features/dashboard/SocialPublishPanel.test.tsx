import type { CreatorArtifact, CreatorStageRun } from '@opencreator/protocol';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialogProvider } from '../../components/dialogs/ConfirmDialogProvider.js';
import {
  SocialPublishPanel,
  type PublishingConfigurationStatus
} from './SocialPublishPanel.js';

const l = (_chinese: string, english: string) => english;

describe('SocialPublishPanel', () => {
  it('links to the publishing settings instead of showing a dead publish button', () => {
    renderPanel({ configuration: 'missing' });

    expect(screen.getByRole('link', { name: 'Set up publishing' }))
      .toHaveAttribute('href', '#/settings?tab=ai-services&section=publishing');
    expect(screen.queryByRole('button', { name: /Publish/ })).not.toBeInTheDocument();
  });

  it('publishes only after the user confirms, with YouTube private by default', async () => {
    const user = userEvent.setup();
    const onPublish = vi.fn(async () => undefined);
    renderPanel({ onPublish });

    // Nothing is preselected: the user picks where the clip goes.
    expect(screen.getByRole('button', { name: 'Publish…' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'TikTok' }));
    await user.click(screen.getByRole('checkbox', { name: 'YouTube' }));
    await user.click(screen.getByRole('button', { name: 'Publish…' }));
    expect(onPublish).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onPublish).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Publish…' }));
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(onPublish).toHaveBeenCalledWith({
      platforms: ['tiktok', 'youtube'],
      title: 'How RAG works',
      description: '',
      youtubePrivacy: 'private',
      tiktokPrivacy: 'account-default',
      aiGenerated: false
    }));
  });

  it('shows per-platform results for the current clip', () => {
    renderPanel({
      artifacts: [publishResult('clip-1', [
        { platform: 'youtube', status: 'completed', url: 'https://www.youtube.com/watch?v=abc', postId: 'abc', note: null, error: null, inbox: false },
        { platform: 'tiktok', status: 'completed', url: null, postId: null, note: null, error: null, inbox: true },
        { platform: 'x', status: 'failed', url: null, postId: null, note: null, error: 'Duplicate content', inbox: false }
      ])]
    });

    expect(screen.getByRole('link', { name: 'Open youtube' }))
      .toHaveAttribute('href', 'https://www.youtube.com/watch?v=abc');
    expect(screen.getByText('Sent to TikTok drafts; publish it from the app')).toBeInTheDocument();
    expect(screen.getByText('Duplicate content')).toBeInTheDocument();
  });

  it('does not show the results or errors of another clip', () => {
    renderPanel({
      confirmedClipArtifactId: 'clip-2',
      artifacts: [publishResult('clip-2', [
        { platform: 'x', status: 'failed', url: null, postId: null, note: null, error: 'Duplicate content', inbox: false }
      ])],
      stages: [publishStage({ status: 'failed', errorCode: 'creator_publishing_rejected', errorMessage: 'Rejected' })]
    });

    expect(screen.queryByText('Duplicate content')).not.toBeInTheDocument();
    expect(screen.queryByText('Rejected')).not.toBeInTheDocument();
  });

  it('offers to check an upload with an unknown outcome and warns before publishing again', async () => {
    const user = userEvent.setup();
    const onCheck = vi.fn(async () => undefined);
    const onPublish = vi.fn(async () => undefined);
    renderPanel({
      onCheck,
      onPublish,
      stages: [publishStage({ status: 'failed', errorCode: 'creator_provider_resolution_required', errorMessage: 'Unknown outcome' })]
    });

    await user.click(screen.getByRole('button', { name: 'Check again' }));
    expect(onCheck).toHaveBeenCalledOnce();
    expect(onPublish).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: 'X' }));
    await user.click(screen.getByRole('button', { name: 'Publish…' }));
    expect(await screen.findByText(/publishing again may create a duplicate post/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('does not offer a status check after a definitive rejection', () => {
    renderPanel({
      stages: [publishStage({ status: 'failed', errorCode: 'creator_publishing_auth_failed', errorMessage: 'Invalid API key' })]
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid API key');
    expect(screen.queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
  });

  it('locks the form while a publish is running', () => {
    renderPanel({
      stages: [publishStage({ status: 'running', progress: { completed: 1, total: 2 } })]
    });

    expect(screen.getByRole('button', { name: 'Publishing 1/2' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'TikTok' })).toBeDisabled();
  });
});

function renderPanel(overrides: {
  configuration?: PublishingConfigurationStatus;
  confirmedClipArtifactId?: string;
  artifacts?: CreatorArtifact[];
  stages?: CreatorStageRun[];
  onPublish?: () => Promise<void>;
  onCheck?: () => Promise<void>;
} = {}) {
  return render(
    <ConfirmDialogProvider>
      <SocialPublishPanel
        l={l}
        configuration={overrides.configuration ?? 'configured'}
        clipArtifactId="clip-1"
        confirmedClipArtifactId={overrides.confirmedClipArtifactId ?? 'clip-1'}
        defaultTitle="How RAG works"
        artifacts={overrides.artifacts ?? []}
        stages={overrides.stages ?? []}
        onPublish={overrides.onPublish ?? (async () => undefined)}
        onCheck={overrides.onCheck ?? (async () => undefined)}
      />
    </ConfirmDialogProvider>
  );
}

function publishStage(overrides: Partial<CreatorStageRun>): CreatorStageRun {
  return {
    id: 'run-1', jobId: 'job-1', stageId: 'social-publish', executor: 'upload-post-publish',
    progress: {}, errorCode: null, errorMessage: null, ...overrides
  } as CreatorStageRun;
}

function publishResult(clipId: string, results: unknown[]): CreatorArtifact {
  return {
    id: 'result-1',
    jobId: 'job-1',
    kind: 'social_publish_result',
    version: 1,
    status: 'completed',
    path: null,
    scopeKey: null,
    inputFingerprint: null,
    sha256: null,
    sourceArtifactIds: [],
    metadata: { clipArtifactId: clipId, publishStatus: 'partial', results: results as never },
    createdAt: '2026-09-29T00:00:00.000Z'
  };
}
