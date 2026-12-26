import { describe, expect, it } from 'vitest';
import { classifyYtDlpFailure, embeddedYtDlpFailure } from '../../src/creator/yt-dlp/failure.js';

describe('shared yt-dlp failure classification', () => {
  it('preserves cover-specific private and unavailable source errors', () => {
    expect(classifyYtDlpFailure('ERROR: Private video', 1, 'cover_source_analysis_failed'))
      .toMatchObject({ code: 'source_private', publicFacts: { provider: 'yt-dlp', kind: 'unauthorized' } });
    expect(classifyYtDlpFailure('ERROR: This video is not available', 1, 'cover_source_analysis_failed'))
      .toMatchObject({ code: 'region_or_copyright_restricted' });
    expect(classifyYtDlpFailure('ERROR: Private video', 1).code).toBe('download_failed');
  });

  it('uses the final yt-dlp error instead of an earlier retry warning', () => {
    expect(embeddedYtDlpFailure('prepare_media_failed',
      'yt-dlp: WARNING: connection timed out.\nERROR: [youtube] Signature extraction failed. Please update.'))
      .toMatchObject({ code: 'yt_dlp_update_recommended' });
    expect(embeddedYtDlpFailure('prepare_media_failed',
      'yt-dlp: WARNING: connection timed out.\nERROR: The provided YouTube account cookies are no longer valid.'))
      .toBeUndefined();
  });

  it('distinguishes proxy timeout wording when proxyUsed is true vs direct timeout when omitted or false', () => {
    const direct = classifyYtDlpFailure('ERROR: [youtube] Operation timed out', 1);
    expect(direct.code).toBe('network_unavailable');
    expect(direct.message).toContain('yt-dlp connection to the video platform timed out');
    expect(direct.message).not.toContain('proxy connection');

    const proxied = classifyYtDlpFailure('ERROR: [youtube] Operation timed out', 1, 'download_failed', { proxyUsed: true });
    expect(proxied.code).toBe('network_unavailable');
    expect(proxied.message).toContain('yt-dlp proxy connection to the video platform timed out');

    const embeddedProxied = embeddedYtDlpFailure(
      'prepare_media_failed',
      'yt-dlp failed: ERROR: [youtube] Operation timed out',
      { proxyUsed: true }
    );
    expect(embeddedProxied?.code).toBe('network_unavailable');
    expect(embeddedProxied?.message).toContain('yt-dlp proxy connection to the video platform timed out');
  });
});
