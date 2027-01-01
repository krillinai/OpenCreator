import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TranslationSetupEvent } from '@opencreator/protocol';
import { useTranslationSetupTrace } from './use-translation-model.js';
import type { CreatorServicesSettingsService } from '../../services/creator-services-service.js';

function Harness(props: {
  service: CreatorServicesSettingsService;
  jobId: string;
  enabled?: boolean;
  status?: 'checking' | 'blocked' | 'ready';
  onReady?: (api: ReturnType<typeof useTranslationSetupTrace>) => void;
}) {
  const api = useTranslationSetupTrace(
    props.service,
    props.jobId,
    props.enabled ?? true,
    props.status ?? 'ready'
  );
  props.onReady?.(api);
  return null;
}

describe('useTranslationSetupTrace', () => {
  it('keeps one sessionId and emits entered once across pending jobId transitions and rapid remounts', () => {
    const events: TranslationSetupEvent[] = [];
    const service = {
      recordTranslationSetup: vi.fn(async (event: TranslationSetupEvent) => {
        events.push(event);
      })
    } as unknown as CreatorServicesSettingsService;

    const first = render(
      <Harness service={service} jobId="pending:project-a:video-translation" status="blocked" />
    );
    first.rerender(
      <Harness service={service} jobId="pending:project-b:video-translation" status="blocked" />
    );
    first.unmount();

    // Transient remount within 2s (e.g. StrictMode or provider key swap to real jobId).
    const second = render(
      <Harness service={service} jobId="creator_job_persisted_1" status="ready" />
    );
    second.unmount();

    const entered = events.filter(event => event.step === 'entered');
    expect(entered).toHaveLength(1);
    expect(new Set(events.map(event => event.sessionId)).size).toBe(1);
    expect(events.map(event => event.step)).toEqual(['entered', 'blocked', 'configured']);
  });

  it('starts a new session after submission or when switching to a different persisted job', () => {
    const events: TranslationSetupEvent[] = [];
    const service = {
      recordTranslationSetup: vi.fn(async (event: TranslationSetupEvent) => {
        events.push(event);
      })
    } as unknown as CreatorServicesSettingsService;

    let latestApi: ReturnType<typeof useTranslationSetupTrace> | undefined;
    const view = render(
      <Harness
        service={service}
        jobId="pending:project-a:video-translation"
        onReady={api => { latestApi = api; }}
      />
    );
    act(() => {
      latestApi?.record('submitted', 'creator_job_1');
    });
    // Transitioning to the submitted job keeps the same session without re-emitting entered.
    view.rerender(
      <Harness service={service} jobId="creator_job_1" />
    );

    // Opening a brand-new draft after submitting the previous task creates a new session.
    view.rerender(
      <Harness service={service} jobId="pending:project-a:video-translation" />
    );
    // Persisting that new draft keeps the same session without duplicating entered.
    view.rerender(
      <Harness service={service} jobId="creator_job_2" />
    );
    // Switching to another distinct persisted job creates a new session.
    view.rerender(
      <Harness service={service} jobId="creator_job_3" />
    );
    view.unmount();

    const entered = events.filter(event => event.step === 'entered');
    expect(entered).toHaveLength(3);
    expect(new Set(entered.map(event => event.sessionId)).size).toBe(3);
  });
});
