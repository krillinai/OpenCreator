import { z } from 'zod/v3';
import {
  requestTextChatCompletion,
  TextChatCompletionError
} from '../../creator-services/chat-completion.js';

const candidateSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  start: z.number().nonnegative(),
  end: z.number().positive(),
  transcript: z.string().min(1),
  reason: z.string().min(1),
  scores: z.object({
    hook: z.number().min(0).max(100),
    information: z.number().min(0).max(100),
    emotion: z.number().min(0).max(100),
    completeness: z.number().min(0).max(100)
  }).strict()
}).strict();

const responseSchema = z.object({ candidates: z.array(candidateSchema) }).strict();
export type ClipCandidate = z.infer<typeof candidateSchema>;
export type ClipGenre = 'auto' | 'talk' | 'podcast' | 'tutorial' | 'interview' | 'entertainment' | 'sports' | 'gaming' | 'news';

export function parseClipCandidates(value: unknown, duration: number): ClipCandidate[] {
  const parsed = responseSchema.parse(value);
  const sorted = parsed.candidates.slice().sort((a, b) => a.start - b.start);
  for (let index = 0; index < sorted.length; index += 1) {
    const candidate = sorted[index]!;
    if (candidate.end <= candidate.start || candidate.end > duration) throw new Error(`invalid_clip_range: ${candidate.id}`);
    if (sorted.some((item, itemIndex) => itemIndex !== index && item.id === candidate.id)) {
      throw new Error(`duplicate_clip_id: ${candidate.id}`);
    }
    if (index > 0 && candidate.start < sorted[index - 1]!.end) throw new Error(`overlapping_clip_range: ${candidate.id}`);
  }
  return sorted;
}

export async function analyzeClips(input: {
  baseUrl: string;
  apiKey: string;
  model: string;
  modelNames?: string[];
  proxy?: string;
  signal?: AbortSignal;
  transcript: string;
  duration: number;
  focus: 'balanced' | 'viral' | 'knowledge';
  minDuration: number;
  maxDuration: number;
  count: number;
  genre?: ClipGenre;
  fetchImpl?: typeof fetch;
}): Promise<ClipCandidate[]> {
  let result;
  try {
    result = await requestTextChatCompletion({
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      modelNames: input.modelNames,
      responseFormat: { type: 'json_object' },
      messages: [{
        role: 'user',
        content: buildClipAnalysisPrompt(input)
      }],
      proxy: input.proxy,
      signal: input.signal ?? new AbortController().signal,
      maxResponseBytes: 2 * 1024 * 1024,
      fetchImpl: input.fetchImpl,
      errorLabel: 'Clip analysis'
    });
  } catch (error) {
    if (error instanceof TextChatCompletionError) {
      throw new Error(`clip_analyzer_failed: HTTP ${error.status}`);
    }
    throw error;
  }
  const content = result.content;
  if (!content) throw new Error('clip_analyzer_invalid_response');
  const parsed = parseClipCandidates(JSON.parse(content), input.duration)
    .filter(candidate => {
      const duration = candidate.end - candidate.start;
      return duration >= input.minDuration && duration <= input.maxDuration;
    })
    .slice(0, input.count);
  if (parsed.length === 0) throw new Error('clip_analyzer_no_candidates');
  return parsed;
}

function buildClipAnalysisPrompt(input: {
  transcript: string;
  duration: number;
  focus: 'balanced' | 'viral' | 'knowledge';
  minDuration: number;
  maxDuration: number;
  count: number;
  genre?: ClipGenre;
}): string {
  const focus = input.focus === 'viral'
    ? '优先寻找开头抓人、情绪明确、适合社交平台独立传播的片段'
    : input.focus === 'knowledge'
      ? '优先寻找观点完整、信息密度高、无需上下文也能理解的知识片段'
      : '平衡开头吸引力、信息价值、情绪强度和观点完整度';
  const genre = genreInstruction(input.genre ?? 'auto');
  return [
    '你是短视频剪辑分析器。请从字幕中选择互不重叠、脱离原视频也能独立成立的高光片段。',
    `分析偏好：${focus}。`,
    `内容类型：${genre}。`,
    `返回最多 ${input.count} 个片段，每个片段时长必须在 ${input.minDuration}-${input.maxDuration} 秒之间。`,
    '标题要简洁具体；transcript 必须是该时间范围内可直接展示给用户的完整字幕；reason 解释它为什么适合作为短视频。',
    '四项评分均使用 0-100 的整数：hook 开头吸引力，information 信息价值，emotion 情绪强度，completeness 观点完整度。',
    '只输出严格 JSON，不要 Markdown：',
    '{"candidates":[{"id":"clip-1","title":"...","start":0,"end":30,"transcript":"...","reason":"...","scores":{"hook":0,"information":0,"emotion":0,"completeness":0}}]}',
    `媒体总时长：${input.duration} 秒。`,
    `字幕：\n${input.transcript}`
  ].join('\n');
}

function genreInstruction(value: ClipGenre): string {
  if (value === 'talk') return '演讲或观点表达';
  if (value === 'podcast') return '播客对谈';
  if (value === 'tutorial') return '教程或知识讲解';
  if (value === 'interview') return '人物访谈';
  if (value === 'entertainment') return '娱乐内容';
  if (value === 'sports') return '体育内容';
  if (value === 'gaming') return '游戏内容';
  if (value === 'news') return '新闻或时事内容';
  return '自动判断，不预设内容类型';
}
