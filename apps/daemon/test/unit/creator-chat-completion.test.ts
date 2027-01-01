import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  disablesReasoningForModel,
  requestTextChatCompletion
} from '../../src/creator-services/chat-completion.js';
import { createWechatArticleModel } from '../../src/creator/article/model.js';
import { analyzeClips } from '../../src/creator/clip/analyzer.js';
import { generateCoverBrief } from '../../src/creator/cover/analyzer.js';
import type { CreatorExecutorInput } from '../../src/creator/executor.js';
import { rewriteDubbingDialogue } from '../../src/creator/krillin/dubbing-rewrite.js';
import { createShortVideoScriptExecutor } from '../../src/creator/short-video-script/executor.js';
import { createXiaohongshuPostExecutor } from '../../src/creator/xiaohongshu/executor.js';

let tempDir = '';

afterEach(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
  tempDir = '';
});

function sseResponse(frames: string[]): Response {
  const encoded = new TextEncoder().encode(frames.join(''));
  let cursor = 0;
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (cursor >= encoded.length) {
        controller.close();
        return;
      }
      const next = Math.min(cursor + 7, encoded.length);
      controller.enqueue(encoded.slice(cursor, next));
      cursor = next;
    }
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

describe('shared text chat completion SSE helper', () => {
  it('matches reasoning models and excludes legacy non-reasoning models', () => {
    for (const model of [
      'deepseek-v4.1-flash',
      '88api/deepseek-v4.1-flash',
      'deepseek-v4-flash',
      'deepseek-flash',
      'deepseek-v4-pro',
      'provider/deepseek-v4-pro-20260501',
      'glm-4.5',
      'glm-4.5-air',
      'zhipu/glm-5-turbo',
      'qwen3-32b',
      'dashscope/qwen3.5-plus',
      'qwq-32b',
      'google/gemini-2.5-flash',
      'gemini-3-pro',
      'gpt-5',
      '  OpenAI/GPT-5.1  '
    ]) {
      expect(disablesReasoningForModel(model), model).toBe(true);
    }

    for (const model of [
      'deepseek-chat',
      'deepseek-v3',
      'deepseek-r1',
      'glm-4',
      'glm-4-plus',
      'qwen-plus',
      'qwen2.5-72b-instruct',
      'gemini-2.0-flash',
      'gemini-1.5-pro',
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4.1',
      'o1',
      'o3-mini',
      'o4-mini',
      'test-model'
    ]) {
      expect(disablesReasoningForModel(model), model).toBe(false);
    }
  });

  it('streams SSE chunks, ignores empty choices and comments, and injects reasoning_effort=none', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBe('none');
      return sseResponse([
        ': connected\n\n',
        'data: {"id":"c1","object":"chat.completion.chunk","choices":[]}\n\n',
        'data: {"id":"c1","choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\n',
        'data: {"id":"c1","choices":[{"index":0,"delta":{"content":"你"}}]}\n\n',
        'data: {"id":"c1","choices":[{"index":0,"delta":{"content":"好"}}]}\n\n',
        'data: {"id":"c1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n',
        'data: {"id":"c1","choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n',
        'data: [DONE]\n\n'
      ]);
    });

    const result = await requestTextChatCompletion({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      maxResponseBytes: 1024 * 1024,
      fetchImpl,
      errorLabel: 'Test'
    });

    expect(result).toEqual({ content: '你好', finishReason: 'stop' });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('falls back to JSON when upstream ignores stream=true', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBeUndefined();
      return Response.json({
        choices: [{ message: { content: 'plain json fallback' }, finish_reason: 'stop' }]
      });
    });

    const result = await requestTextChatCompletion({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      maxResponseBytes: 1024 * 1024,
      fetchImpl,
      errorLabel: 'Test'
    });

    expect(result).toEqual({ content: 'plain json fallback', finishReason: 'stop' });
  });

  it('retries once without reasoning_effort on HTTP 400 unsupported parameter and suffixes Idempotency-Key', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const headers = new Headers(init?.headers);
        expect(body.stream).toBe(true);
        expect(body.reasoning_effort).toBe('none');
        expect(headers.get('idempotency-key')).toBe('req-1');
        return Response.json({
          error: {
            code: 'unknown_parameter',
            param: 'reasoning_effort',
            message: "Unknown parameter: 'reasoning_effort'"
          }
        }, { status: 400 });
      })
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const headers = new Headers(init?.headers);
        expect(body.stream).toBe(true);
        expect(body.reasoning_effort).toBeUndefined();
        expect(headers.get('idempotency-key')).toBe('req-1:no-reasoning');
        return sseResponse([
          'data: {"id":"c2","choices":[{"index":0,"delta":{"content":"recovered"},"finish_reason":"stop"}]}\n\n',
          'data: [DONE]\n\n'
        ]);
      });

    const result = await requestTextChatCompletion({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'qwen3-32b',
      messages: [{ role: 'user', content: 'hi' }],
      headers: { 'Idempotency-Key': 'req-1' },
      signal: new AbortController().signal,
      maxResponseBytes: 1024 * 1024,
      fetchImpl,
      errorLabel: 'Test'
    });

    expect(result).toEqual({ content: 'recovered', finishReason: 'stop' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('does not retry unrelated HTTP 400 errors', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({
      error: { code: 'context_length_exceeded', message: 'Prompt is too long' }
    }, { status: 400 }));

    await expect(requestTextChatCompletion({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'deepseek-v4.1-flash',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      maxResponseBytes: 1024 * 1024,
      fetchImpl,
      errorLabel: 'Test'
    })).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('enforces per-chunk idle timeout on stalled SSE streams', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"part"}}]}\n\n'));
      }
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));

    await expect(requestTextChatCompletion({
      baseUrl: 'https://example.test/v1',
      apiKey: 'secret',
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'hi' }],
      signal: new AbortController().signal,
      maxResponseBytes: 1024 * 1024,
      chunkIdleTimeoutMs: 40,
      fetchImpl,
      errorLabel: 'Test'
    })).rejects.toThrow(/idle timeout/i);
  });

  it('enables SSE and reasoning_effort=none across all Daemon Creator text callers', async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'creator-chat-callers-'));
    const config = createDefaultCreatorServicesConfig();
    config.llm.baseUrl = 'https://example.test/v1';
    config.llm.apiKey = 'test-key';
    config.llm.model = 'deepseek-v4.1-flash';
    config.llm.jsonMode = true;

    const assertStreamAndReasoning = (init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.stream).toBe(true);
      expect(body.reasoning_effort).toBe('none');
    };

    // 1. dubbing-rewrite
    const dubbingFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: '{"target_text":"简短' } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: '译文"}' }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    await expect(rewriteDubbingDialogue(config, {
      jobId: 'j1', targetLanguage: 'zh-CN', sourceText: 'Short line', translation: '简短译文',
      currentText: '这是一句稍微长一点的译文', windowMs: 2000
    }, new AbortController().signal, { fetchImpl: dubbingFetch })).resolves.toBe('简短译文');

    // 2. cover analyzer
    const coverFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({
          title: 'Title', summary: 'Summary', headline: 'Headline', subheadline: '', emphasisTerms: [], language: 'en-US'
        }) }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    const brief = await generateCoverBrief({
      baseUrl: config.llm.baseUrl, apiKey: config.llm.apiKey, model: config.llm.model, proxy: '',
      metadata: { id: 'v1', title: 'Title' }, userPrompt: '', language: 'en-US',
      headlineOverride: '', subheadlineOverride: '', signal: new AbortController().signal, fetchImpl: coverFetch
    });
    expect(brief.headline).toBe('Headline');

    // 3. short-video-script executor
    const scriptFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({
          title: '标题',
          hook: { narration: '开头', visualSuggestion: '画面', durationSeconds: 5 },
          segments: [{ narration: '正文', visualSuggestion: '画面', durationSeconds: 20 }],
          cta: { narration: '结尾', visualSuggestion: '画面', durationSeconds: 5 }
        }) }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    const scriptExec = createShortVideoScriptExecutor({
      configStore: { async read() { return structuredClone(config); } },
      fetchImpl: scriptFetch
    });
    const scriptRes = await scriptExec.run({
      job: { state: { topic: '主题', platform: 'generic', targetDurationSeconds: 30, tone: 'natural' } },
      workdir: tempDir,
      signal: new AbortController().signal,
      reportProgress: vi.fn()
    } as unknown as CreatorExecutorInput);
    expect(scriptRes.outputs).toHaveLength(1);

    // 4. xiaohongshu executor
    const xhsFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({
          title: '小红书标题', body: '正文内容', hashtags: ['标签']
        }) }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    const xhsExec = createXiaohongshuPostExecutor({
      configStore: { async read() { return structuredClone(config); } },
      fetchImpl: xhsFetch
    });
    const xhsRes = await xhsExec.run({
      job: { state: { topic: '主题', style: 'experience', length: 'short' } },
      workdir: tempDir,
      signal: new AbortController().signal,
      reportProgress: vi.fn()
    } as unknown as CreatorExecutorInput);
    expect(xhsRes.outputs).toHaveLength(1);

    // 5. wechat article model
    const articleFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: '# 大纲' }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    const articleModel = createWechatArticleModel({
      configStore: { async read() { return structuredClone(config); } },
      fetchImpl: articleFetch
    });
    await expect(articleModel.generateOutline({
      sources: [], topic: { id: 't1', title: '选题', angle: '', summary: '' },
      writingPrompt: '', templatePrompt: '', signal: new AbortController().signal
    })).resolves.toBe('# 大纲');

    // 6. clip analyzer
    const clipFetch = vi.fn<typeof fetch>(async (_u, init) => {
      assertStreamAndReasoning(init);
      return sseResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({
          candidates: [{
            id: 'c1', title: '片段', start: 0, end: 40, transcript: '字幕', reason: '精彩',
            scores: { hook: 90, information: 85, emotion: 80, completeness: 90 }
          }]
        }) }, finish_reason: 'stop' }] })}\n\n`,
        'data: [DONE]\n\n'
      ]);
    });
    const clips = await analyzeClips({
      baseUrl: config.llm.baseUrl, apiKey: config.llm.apiKey, model: config.llm.model,
      transcript: '字幕', duration: 60, focus: 'balanced', minDuration: 30, maxDuration: 60, count: 1,
      fetchImpl: clipFetch
    });
    expect(clips).toHaveLength(1);
  });
});
