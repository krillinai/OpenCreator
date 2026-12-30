import { describe, expect, it } from 'vitest';
import { createLocalizedCopy } from '../i18n/localized-copy.js';
import { ApiClientError } from '../runtime/errors.js';
import { modelProbeErrorMessage } from './model-probe-error.js';

describe('modelProbeErrorMessage', () => {
  it.each(['zh-CN', 'en-US', 'sv-SE'] as const)('suppresses official gateway internal supplier quota details in %s', language => {
    const error = new ApiClientError({
      status: 502,
      code: 'model_probe_unavailable',
      message: 'Model probe failed',
      details: {
        gatewayCode: 'model_probe_unavailable',
        publicFacts: {
          kind: 'unavailable',
          provider: 'opencreator-gateway-chat/completions',
          httpStatus: 502,
          upstreamCode: 'pre_consume_token_quota_failed',
          upstreamMessage: '令牌额度不足：该令牌剩余 ¥0.07，本次需要预留 ¥0.21。请在控制台「API 密钥」页提高该令牌的额度或设为无限配额。'
        }
      }
    });
    const result = modelProbeErrorMessage(error, createLocalizedCopy(language));
    expect(result).toBeDefined();
    expect(result).not.toMatch(/令牌额度不足|¥0\.07|API 密钥/);
    if (language !== 'zh-CN') expect(result).not.toMatch(/\p{Script=Han}/u);
  });

  it.each(['en-US', 'sv-SE'] as const)('suppresses raw Chinese upstreamMessage in %s for non-official providers', language => {
    const error = new ApiClientError({
      status: 400,
      code: 'model_probe_failed',
      message: 'Model probe failed',
      details: {
        gatewayCode: 'model_probe_failed',
        publicFacts: {
          kind: 'http-rejected',
          provider: 'openai',
          httpStatus: 400,
          upstreamMessage: '模型未开通或不可用'
        }
      }
    });
    const result = modelProbeErrorMessage(error, createLocalizedCopy(language));
    expect(result).toBeDefined();
    expect(result).not.toMatch(/\p{Script=Han}/u);
  });

  it('preserves safe English upstreamMessage for non-official provider probe failures', () => {
    const error = new ApiClientError({
      status: 400,
      code: 'model_probe_failed',
      message: 'Model probe failed',
      details: {
        gatewayCode: 'model_probe_failed',
        publicFacts: {
          kind: 'http-rejected',
          provider: 'openai',
          httpStatus: 400,
          upstreamMessage: 'Model gpt-x does not exist'
        }
      }
    });
    expect(modelProbeErrorMessage(error, createLocalizedCopy('en-US'))).toContain('Model gpt-x does not exist');
    expect(modelProbeErrorMessage(error, createLocalizedCopy('zh-CN'))).toContain('Model gpt-x does not exist');
  });
});
