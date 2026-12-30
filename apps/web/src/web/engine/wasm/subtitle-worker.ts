import { publicAssetUrl } from '../../../app/public-asset-url.js';
import type { Command, Cue, Message, SubtitleRequest } from './client.js';

type Deliver = (text: string, error: string) => void;
const callbacks = new Map<number, Deliver>();
const controller = new AbortController();
const post = (message: Message) => self.postMessage(message);
let sequence = 0;

function startChat(prompt: string, tokens: number, deliver: Deliver) {
  const id = ++sequence;
  callbacks.set(id, deliver);
  post({ type: 'chat', id, prompt, tokens });
  return () => {
    if (callbacks.delete(id)) post({ type: 'cancel', id });
  };
}

function progress(stage: string, completed: number, total: number) {
  post({ type: 'progress', stage, completed, total });
}

interface Runtime {
  Go: new () => { importObject: WebAssembly.Imports; run(instance: WebAssembly.Instance): Promise<void> };
  supportedLanguages(): Promise<string>;
  alignTranscript(input: string, signal: AbortSignal): Promise<string>;
  runSubtitlePipeline(input: string, signal: AbortSignal, chat: typeof startChat, report: typeof progress): Promise<string>;
}

async function pipeline(runtime: Runtime, input: SubtitleRequest) {
  const han = (language: string) => /^zh(?:_|-|$)/.test(language);
  const request = {
    maxOutputTokens: 4096,
    maxSourceCharacters: han(input.origin) ? 16 : 36,
    hardSourceCharacters: han(input.origin) ? 18 : 40,
    maxTargetCharacters: han(input.target) ? 16 : 36,
    hardTargetCharacters: han(input.target) ? 18 : 40,
    ...input,
  };
  const cues: Cue[] = JSON.parse(await runtime.runSubtitlePipeline(JSON.stringify(request), controller.signal, startChat, progress));
  if (input.origin === 'zh_cn' || input.target === 'zh_cn') {
    const { Converter } = await import('opencc-js/t2cn');
    // Include contextual forms such as 試著; converting individual runes loses them.
    const convert = Converter({ from: 'tw', to: 'cn' });
    const simplify = (text: string) => {
      const output = convert(text);
      if (output.length !== text.length || [...output].length !== [...text].length) throw new Error('script_length_changed');
      return output;
    };
    for (const cue of cues) {
      if (input.origin === 'zh_cn') cue.source = simplify(cue.source);
      if (input.target === 'zh_cn') cue.target = simplify(cue.target);
    }
  }
  return cues;
}

async function start({ method, input }: Extract<Command, { type: 'start' }>) {
  const started = performance.now();
  let memory: WebAssembly.Memory | undefined;
  let instantiateMs = 0;
  let readyMs = 0;
  let result: unknown;
  let error: string | undefined;
  try {
    const script = publicAssetUrl(import.meta.env.VITE_SUBTITLE_EXEC ?? 'wasm_exec.js');
    const wasm = publicAssetUrl(import.meta.env.VITE_SUBTITLE_WASM ?? 'krillin-subtitle.wasm');
    await import(/* @vite-ignore */ new URL(script, self.location.origin).href);
    const runtime = self as unknown as Runtime;
    const go = new runtime.Go();
    const { instance } = await WebAssembly.instantiateStreaming(fetch(wasm, { signal: controller.signal }), go.importObject);
    instantiateMs = performance.now() - started;
    memory = instance.exports.mem as WebAssembly.Memory;
    void go.run(instance);
    readyMs = performance.now() - started;
    controller.signal.throwIfAborted();
    if (method === 'supportedLanguages') result = JSON.parse(await runtime.supportedLanguages());
    else if (!input) throw new Error('transcript_required');
    else if (method === 'alignTranscript') result = JSON.parse(await runtime.alignTranscript(JSON.stringify(input), controller.signal));
    else result = await pipeline(runtime, input);
  } catch (reason) {
    error = reason instanceof Error ? reason.message : String(reason);
  } finally {
    post({ type: 'finish', result, error, metrics: { instantiateMs, readyMs, linearBytes: memory?.buffer.byteLength ?? 0, pending: callbacks.size } });
  }
}

self.onmessage = ({ data }: MessageEvent<Command>) => {
  if (data.type === 'start') void start(data);
  else if (data.type === 'abort') controller.abort();
  else {
    const deliver = callbacks.get(data.id);
    callbacks.delete(data.id);
    deliver?.(data.text, data.error);
  }
};
