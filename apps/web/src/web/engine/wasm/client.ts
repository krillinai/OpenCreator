export interface Transcript {
  text: string;
  words: { text: string; start: number; end: number }[];
}

export interface SubtitleRequest {
  transcript: Transcript;
  duration: number;
  origin: string;
  target: string;
  maxOutputTokens?: number;
  maxSourceCharacters?: number;
  maxTargetCharacters?: number;
  hardSourceCharacters?: number;
  hardTargetCharacters?: number;
}

export interface Cue {
  source: string;
  target: string;
  startMs: number;
  endMs: number;
}

export interface Metrics {
  instantiateMs: number;
  readyMs: number;
  linearBytes: number;
  pending: number;
}

export interface Options {
  signal?: AbortSignal;
  chat?: (prompt: string, tokens: number, signal: AbortSignal) => Promise<string>;
  onProgress?: (stage: string, completed: number, total: number) => void;
  onFinish?: (metrics: Metrics & { pendingClients: number }) => void;
}

export type Method = 'supportedLanguages' | 'alignTranscript' | 'runSubtitlePipeline';
export type Command =
  | { type: 'start'; method: Method; input?: SubtitleRequest }
  | { type: 'abort' }
  | { type: 'reply'; id: number; text: string; error: string };
export type Message =
  | { type: 'chat'; id: number; prompt: string; tokens: number }
  | { type: 'cancel'; id: number }
  | { type: 'progress'; stage: string; completed: number; total: number }
  | { type: 'finish'; metrics: Metrics; result?: unknown; error?: string };

// One worker per operation also bounds the lifetime of Go's linear memory.
function invoke<T>(method: Method, input: SubtitleRequest | undefined, options: Options): Promise<T> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const worker = new Worker(new URL('./subtitle-worker.ts', import.meta.url), { type: 'module' });
    const requests = new Map<number, AbortController>();
    const send = (message: Command) => worker.postMessage(message);
    const abort = () => {
      send({ type: 'abort' });
      for (const controller of requests.values()) controller.abort();
    };
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      options.signal?.removeEventListener('abort', abort);
      worker.terminate();
      for (const controller of requests.values()) controller.abort();
      requests.clear();
    };
    async function chat(message: Extract<Message, { type: 'chat' }>) {
      const { id, prompt, tokens } = message;
      const controller = new AbortController();
      requests.set(id, controller);
      try {
        options.signal?.throwIfAborted();
        if (!options.chat) throw new Error('chat_required');
        const text = await options.chat(prompt, tokens, controller.signal);
        if (requests.has(id)) send({ type: 'reply', id, text, error: '' });
      } catch (reason) {
        if (requests.has(id)) send({ type: 'reply', id, text: '', error: String(reason) });
      } finally {
        requests.delete(id);
      }
    }
    worker.onerror = (event) => {
      close();
      reject(new Error(event.message));
    };
    worker.onmessage = ({ data }: MessageEvent<Message>) => {
      try {
        switch (data.type) {
          case 'chat': void chat(data); break;
          case 'cancel':
            requests.get(data.id)?.abort();
            requests.delete(data.id);
            break;
          case 'progress': options.onProgress?.(data.stage, data.completed, data.total); break;
          case 'finish': {
            const pendingClients = requests.size;
            close();
            options.onFinish?.({ ...data.metrics, pendingClients });
            options.signal?.throwIfAborted();
            if (data.error) throw new Error(data.error);
            resolve(data.result as T);
          }
        }
      } catch (error) {
        close();
        reject(error);
      }
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    send({ type: 'start', method, input });
  });
}

export function supportedLanguages(options: Options = {}) {
  return invoke<{ Code: string; Direction: string; Script: string }[]>('supportedLanguages', undefined, options);
}
export function alignTranscript(input: SubtitleRequest, options: Options = {}) {
  return invoke<{ Text: string; Start: string; End: string }[]>('alignTranscript', input, options);
}
export function runSubtitlePipeline(input: SubtitleRequest, options: Options) {
  return invoke<Cue[]>('runSubtitlePipeline', input, options);
}
