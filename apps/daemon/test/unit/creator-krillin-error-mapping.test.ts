import { describe, expect, it } from 'vitest';
import { normalizeKrillinFailure } from '../../src/creator/krillin/adapter.js';
import { KrillinCliError } from '../../src/creator/krillin/cli-runner.js';

describe('KrillinAI error mapping', () => {
  it('identifies a yt-dlp caption timeout without changing other caption failures', () => {
    const timeout = new KrillinCliError('platform_caption_access_failed',
      'downloadYouTubeSubtitle: yt-dlp subtitle metadata error: ERROR: [youtube] Unable to download API page: [Errno 60] Operation timed out');
    expect(timeout.publicFacts).toMatchObject({ kind: 'timeout', provider: 'yt-dlp',
      upstreamCode: 'platform_caption_access_failed' });
    expect(new KrillinCliError('platform_caption_access_failed',
      'The provided YouTube account cookies are no longer valid.').publicFacts.kind).toBe('unknown');
    expect(new KrillinCliError('platform_caption_access_failed',
      'downloadYouTubeSubtitle: yt-dlp timed out on a previous attempt. The provided YouTube account cookies are no longer valid.'
    ).publicFacts.kind).toBe('unknown');
  });
  it('records a refused yt-dlp caption connection as a network failure', () => {
    const refused = new KrillinCliError('platform_caption_access_failed',
      'downloadYouTubeSubtitle: yt-dlp subtitle metadata error: Unable to download API page: [Errno 61] Connection refused');
    expect(refused.publicFacts).toMatchObject({ kind: 'connection-refused', provider: 'yt-dlp',
      upstreamCode: 'platform_caption_access_failed' });
    expect(new KrillinCliError('platform_caption_access_failed',
      'downloadYouTubeSubtitle: yt-dlp connection refused earlier. The provided YouTube account cookies are no longer valid.'
    ).publicFacts.kind).toBe('unknown');
  });
  it('classifies yt-dlp media preparation failures without treating expired cookies as network errors', () => {
    const refused = new KrillinCliError('prepare_media_failed',
      'linkToFile download audio yt-dlp error: exit status 1: ERROR: [youtube] Unable to download API page: [Errno 61] Connection refused');
    expect(refused.publicFacts).toMatchObject({ kind: 'connection-refused', provider: 'yt-dlp' });
    expect(normalizeKrillinFailure(refused).code).toBe('network_unavailable');

    const extractor = new KrillinCliError('prepare_audio_fallback_failed',
      'linkToFile download audio yt-dlp error: exit status 1: ERROR: [youtube] Signature extraction failed. Please update to the latest version.');
    expect(extractor.publicFacts).toMatchObject({ kind: 'unsupported', provider: 'yt-dlp' });
    expect(normalizeKrillinFailure(extractor).code).toBe('yt_dlp_update_recommended');

    const cookies = new KrillinCliError('prepare_media_failed',
      'yt-dlp: WARNING: connection timed out earlier. ERROR: The provided YouTube account cookies are no longer valid.');
    expect(cookies.publicFacts.provider).toBe('krillinai');
    expect(normalizeKrillinFailure(cookies).code).toBe('prepare_media_failed');
  });
  it('preserves structured HTTP diagnostics without exposing raw response text to telemetry', () => {
    const requestId = `ocreq_${'b'.repeat(48)}`;
    const error = new KrillinCliError('audio_transcription_api_failed', 'private upstream body', 'retryable', true,
      undefined, { http_status: 429, upstream_code: 'rate_limit_exceeded', request_id: requestId });
    expect(error.publicFacts).toMatchObject({ httpStatus: 429, upstreamCode: 'rate_limit_exceeded', requestId });
  });
  it.each(['Douyin', 'Douyin+opencreator'])('preserves the confirmed %s signature incompatibility in translation failures', prefix => {
    const error = new KrillinCliError('prepare_media_failed',
      `ERROR: [${prefix}] Douyin request signature is required (HTTP Error 403; Signature Not Found).`);
    expect(normalizeKrillinFailure(error).code).toBe('platform_request_signature_required');
    expect(error.publicFacts).toMatchObject({ kind: 'unsupported', httpStatus: 403, upstreamCode: 'prepare_media_failed' });
  });
  it.each(['prepare_media_failed', 'prepare_audio_fallback_failed'])('maps the confirmed Douyin session requirement during %s and preserves upstream evidence', code => {
    const message = 'linkToFile download audio yt-dlp error: exit status 1: WARNING: [Douyin] Failed to download web detail JSON: HTTP Error 403: Forbidden\nERROR: [Douyin] Fresh cookies (not necessarily logged in) are needed';
    const error = new KrillinCliError(code, message);
    expect(normalizeKrillinFailure(error)).toEqual({ code: 'platform_session_required', message });
    expect(error.publicFacts).toMatchObject({ kind: 'unauthorized', provider: 'krillinai', httpStatus: 403,
      upstreamCode: code, upstreamMessage: expect.stringContaining('Fresh cookies (not necessarily logged in) are needed') });
    expect(normalizeKrillinFailure(new KrillinCliError(code, 'HTTP Error 403: Forbidden')).code).toBe(code);
  });
  it('reports a confirmed Bilibili risk-control rejection without inventing an HTTP status', () => {
    const error = new KrillinCliError('prepare_media_failed',
      'Bilibili risk control blocked media extraction after 3 attempts; wait and retry');
    expect(error.publicFacts).toMatchObject({ kind: 'http-rejected', provider: 'krillinai' });
    expect(error.publicFacts.httpStatus).toBeUndefined();
    expect(new KrillinCliError('prepare_media_failed', 'No video formats found!').publicFacts.kind).toBe('unknown');
    expect(new KrillinCliError('prepare_media_failed',
      'WARNING: Bilibili risk control rejected the playback API request; retaining webpage media formats when available\nERROR: Requested format is not available'
    ).publicFacts.kind).toBe('unknown');
  });
  it('maps generic CLI usage errors to actionable creator configuration codes', () => {
    expect(normalizeKrillinFailure({
      code: 'usage',
      message: '使用OpenAI转录服务需要配置 OpenAI API Key'
    })).toEqual({
      code: 'creator_transcription_config_missing',
      message: '使用OpenAI转录服务需要配置 OpenAI API Key'
    });

    expect(normalizeKrillinFailure({
      code: 'usage',
      message: 'TTS 服务配置不完整'
    }).code).toBe('creator_tts_config_missing');
  });

  it('maps a deferred transcription failure after platform caption fallback', () => {
    expect(normalizeKrillinFailure({
      code: 'audio_transcription_failed',
      message: '使用OpenAI转录服务需要配置 OpenAI API Key'
    }).code).toBe('creator_transcription_config_missing');
  });

  it('classifies YouTube bot-check sign-in failures from captions and media preparation as unauthorized', () => {
    const captionError = new KrillinCliError(
      'platform_caption_access_failed',
      'downloadYouTubeSubtitle: resolve origin subtitle: platform caption access failed: yt-dlp subtitle metadata error: exit status 1: ERROR: [youtube] 9tDkkKDQWlg: Sign in to confirm you’re not a bot. This helps protect our community. Use --cookies-from-browser or --cookies for the authentication.'
    );
    expect(captionError.publicFacts).toMatchObject({
      kind: 'unauthorized',
      provider: 'yt-dlp',
      upstreamCode: 'platform_caption_access_failed'
    });
    expect(normalizeKrillinFailure(captionError).code).toBe('platform_caption_access_failed');

    const mediaError = new KrillinCliError(
      'prepare_media_failed',
      "linkToFile download audio yt-dlp error: exit status 1: ERROR: [youtube] 9tDkkKDQWlg: Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies"
    );
    expect(mediaError.publicFacts).toMatchObject({
      kind: 'unauthorized',
      provider: 'yt-dlp'
    });
    expect(normalizeKrillinFailure(mediaError).code).toBe('login_required');
  });

  it('preserves structured provider and upstream_code diagnostics for TTS and billing failures', () => {
    const requestId = `ocreq_${'c'.repeat(48)}`;
    const credits = new KrillinCliError(
      'credits_insufficient',
      'Insufficient credits',
      'usage',
      false,
      undefined,
      { provider: 'openai', http_status: 402, upstream_code: 'credits_insufficient', request_id: requestId }
    );
    expect(credits.publicFacts).toMatchObject({
      provider: 'openai',
      httpStatus: 402,
      upstreamCode: 'credits_insufficient',
      requestId
    });
    expect(normalizeKrillinFailure(credits).code).toBe('credits_insufficient');

    const edge = new KrillinCliError(
      'generate_speech_failed',
      'edge-tts failed: 403',
      'retryable',
      false,
      undefined,
      { provider: 'edge-tts', http_status: 403, upstream_code: 'edge_tts_http_403' }
    );
    expect(edge.publicFacts).toMatchObject({
      kind: 'unauthorized',
      provider: 'edge-tts',
      httpStatus: 403,
      upstreamCode: 'edge_tts_http_403'
    });

    const overrun = new KrillinCliError(
      'generate_speech_failed',
      'dubbing blocked due to 2 segment(s) exceeding 1.10x hard speed ceiling',
      'retryable',
      false,
      undefined,
      { provider: 'dubbing', upstream_code: 'tts_timing_overrun' }
    );
    expect(overrun.publicFacts).toMatchObject({
      kind: 'unsupported',
      provider: 'dubbing',
      upstreamCode: 'tts_timing_overrun'
    });
  });

  it('classifies LLM HTTP 524 and request_outcome_unknown timeouts as timeout facts', () => {
    const requestId = `ocreq_${'e'.repeat(48)}`;
    const cf524 = new KrillinCliError(
      'llm_translation_timeout',
      'upstream origin timed out',
      'retryable',
      true,
      undefined,
      { provider: 'openai', http_status: 524, upstream_code: 'request_outcome_unknown', request_id: requestId }
    );
    expect(cf524.publicFacts).toMatchObject({
      kind: 'timeout',
      provider: 'openai',
      httpStatus: 524,
      upstreamCode: 'request_outcome_unknown',
      requestId
    });
    expect(normalizeKrillinFailure(cf524).code).toBe('llm_translation_timeout');

    const gateway524 = new KrillinCliError(
      'llm_api_error',
      'error, status code: 524',
      'retryable',
      true,
      undefined,
      { provider: 'openai', http_status: 524, upstream_code: 'timeout' }
    );
    expect(gateway524.publicFacts).toMatchObject({
      kind: 'timeout',
      provider: 'openai',
      httpStatus: 524,
      upstreamCode: 'timeout'
    });
  });

  it('maps structured config error codes directly and never matches benign transcriber stderr or wrong-stage usage text', async () => {
    const { parseKrillinCliResponse } = await import('../../src/creator/krillin/cli-runner.js');
    expect(parseKrillinCliResponse('{"type":"progress","percent":99}')).toBeUndefined();
    expect(parseKrillinCliResponse('[{"ok":true}]')).toBeUndefined();
    expect(parseKrillinCliResponse('{"ok":"true"}')).toBeUndefined();
    expect(parseKrillinCliResponse('{"ok":true,"stage":"render-horizontal"}\n{"type":"progress","percent":99}')).toEqual({
      ok: true,
      stage: 'render-horizontal'
    });

    expect(normalizeKrillinFailure({
      code: 'transcription_config_missing',
      kind: 'usage',
      message: '使用阿里云语音服务需要配置相关密钥',
      stageType: 'subtitle'
    } as never).code).toBe('creator_transcription_config_missing');
    expect(normalizeKrillinFailure({
      code: 'tts_config_missing',
      kind: 'usage',
      message: '使用 OpenAI 配音服务需要配置 API Key',
      stageType: 'tts'
    } as never).code).toBe('creator_tts_config_missing');
    expect(normalizeKrillinFailure({
      code: 'llm_config_missing',
      kind: 'usage',
      message: 'LLM API key missing',
      stageType: 'subtitle'
    } as never).code).toBe('creator_llm_config_missing');

    const benignLog = '2026-12-31T11:48:59Z\tINFO\tservice/init.go:68\t当前选择的转录源： \t{"transcriber": "openai"}';
    for (const stageType of ['render-horizontal', 'render-vertical', 'tts', 'subtitle', 'clip', undefined] as const) {
      expect(normalizeKrillinFailure({
        code: 'krillin_cli_failed',
        message: benignLog,
        stageType
      } as never).code).toBe('krillin_cli_failed');
    }

    expect(normalizeKrillinFailure({
      code: 'usage',
      message: '使用OpenAI转录服务需要配置 OpenAI API Key',
      stageType: 'render-horizontal'
    } as never).code).toBe('usage');
    expect(normalizeKrillinFailure({
      code: 'usage',
      message: '使用OpenAI转录服务需要配置 OpenAI API Key',
      stageType: 'tts'
    } as never).code).toBe('usage');
    expect(normalizeKrillinFailure({
      code: 'usage',
      message: 'TTS 服务配置不完整',
      stageType: 'render-horizontal'
    } as never).code).toBe('usage');
    expect(normalizeKrillinFailure({
      code: 'usage',
      message: 'TTS 服务配置不完整',
      stageType: 'subtitle'
    } as never).code).toBe('usage');
    expect(normalizeKrillinFailure({
      code: 'usage',
      message: 'LLM 配置不完整',
      stageType: 'render-horizontal'
    } as never).code).toBe('usage');
  });
});
