import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { languagePreferenceStorageKey } from '../../i18n/language.js';
import { IssueList, IssueNotice, IssuePresenter, PageIssueRoutingProvider } from './IssuePresenter.js';
import { LanguageSwitchControls } from '../../test/LanguageSwitchControls.js';

beforeEach(() => window.localStorage.setItem(languagePreferenceStorageKey, 'zh-CN'));

const issue = {
  id: 'issue-1',
  diagnosticId: 'OC-12345678',
  code: 'creator_upload_failed',
  scope: { kind: 'page' as const, surface: 'files' },
  source: 'upload' as const,
  category: 'execution' as const,
  severity: 'error' as const,
  status: 'open' as const,
  operation: 'files.upload',
  summaryKey: 'issue.upload_failed',
  summaryParams: {},
  fallbackMessage: '上传未完成，请重试。',
  retryable: true,
  repairActions: [
    { kind: 'retry-operation' as const, operationId: 'files.upload', requiresConfirmation: false, risk: 'normal' as const },
    { kind: 'open-settings' as const, settingsRouteId: 'provider' },
    { kind: 'focus-agent' as const }
  ],
  fingerprint: 'demo',
  occurrenceCount: 1,
  occurredAt: '2026-09-23T00:00:00.000Z',
  lastOccurredAt: '2026-09-23T00:00:00.000Z'
};

describe('IssuePresenter', () => {
  it('switches the summary and actions while preserving collapsed original diagnostics', async () => {
    const raw = '后台原文：下载 Whisper 模型失败';
    const retry = vi.fn();
    render(<LanguageProvider initialPreference="zh-CN"><LanguageSwitchControls /><IssuePresenter
      issue={{ ...issue, code: 'creator_dependency_prepare_failed', fallbackMessage: raw }}
      actions={{ retryOperations: { 'files.upload': retry } }}
    /></LanguageProvider>);
    expect(screen.getByText(/本地转录组件准备失败，请前往组件页面检查并重试。/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'en-US' }));
    expect(screen.getByText(/Local transcription preparation failed/)).toBeVisible();
    expect(screen.getByText(raw)).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'sv-SE' }));
    expect(screen.getByText(/Förberedelsen av lokal transkription misslyckades/)).toBeVisible();
    expect(screen.getByText(raw)).not.toBeVisible();
    expect(retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Visa ursprunglig diagnostik'));
    expect(screen.getByText(raw)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Försök igen' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('hides unregistered actions and executes a registered retry', async () => {
    const retry = vi.fn();
    render(
      <LanguageProvider>
        <IssuePresenter issue={issue} actions={{ retryOperations: { 'files.upload': retry } }} />
      </LanguageProvider>
    );

    expect(screen.queryByText('诊断编号：OC-12345678')).not.toBeInTheDocument();
    expect(screen.queryByText('打开设置')).not.toBeInTheDocument();
    expect(screen.queryByText('询问 Agent')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('does not show page errors as cards when a list also contains a creator error', () => {
    render(
      <LanguageProvider>
        <PageIssueRoutingProvider>
          <IssueList issues={[issue, { ...issue, id: 'creator-1', scope: { kind: 'creator-job', jobId: 'job-1' } }]} />
        </PageIssueRoutingProvider>
      </LanguageProvider>
    );
    const descriptions = screen.getAllByText(/上传未完成，请重试。 错误码：creator_upload_failed。/);
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0]!.closest('[data-issue-id]')).toHaveAttribute('data-issue-id', 'creator-1');
  });

  it('renders IssueNotice primaryAction alongside settingsLink and reflects pending state', async () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <LanguageProvider initialPreference="en-US">
        <IssueNotice
          title="Local transcription component download failed"
          primaryAction={{
            label: 'Retry component download',
            pendingLabel: 'Retrying component download…',
            pending: false,
            onClick: onRetry
          }}
          settingsLink={{ href: '#/settings?tab=local-components', label: 'Third-party Components' }}
        />
      </LanguageProvider>
    );
    const button = screen.getByRole('button', { name: 'Retry component download' });
    expect(button).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Third-party Components' })).toHaveAttribute('href', '#/settings?tab=local-components');
    await userEvent.click(button);
    expect(onRetry).toHaveBeenCalledOnce();

    rerender(
      <LanguageProvider initialPreference="en-US">
        <IssueNotice
          title="Local transcription component download failed"
          primaryAction={{
            label: 'Retry component download',
            pendingLabel: 'Retrying component download…',
            pending: true,
            onClick: onRetry
          }}
          settingsLink={{ href: '#/settings?tab=local-components', label: 'Third-party Components' }}
        />
      </LanguageProvider>
    );
    expect(screen.getByRole('button', { name: 'Retrying component download…' })).toBeDisabled();
  });

});
