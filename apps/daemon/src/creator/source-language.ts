import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { audioTrackLanguage } from './validators/media.js';

const run = promisify(execFile);

// Use installed components only. A missing model or a slow probe must not fail the upload.
export async function detectLocalSpeechLanguage(path: string, ffmpeg: string, root: string): Promise<string | undefined> {
  const kit = join(root, 'bin', 'whisperkit-cli');
  const kitModel = join(root, 'models', 'whisperkit', 'openai_whisper-large-v2');
  const cpp = join(root, 'bin', 'whispercpp', 'whisper-cli.exe');
  const useKit = process.platform === 'darwin' && existsSync(kit) && existsSync(kitModel);
  const cppModel = process.platform === 'win32' && existsSync(cpp)
    ? ['tiny', 'medium', 'large-v3-turbo', 'large-v2'].map(model => join(root, 'models', 'whispercpp', `ggml-${model}.bin`)).find(existsSync)
    : undefined;
  if (!useKit && !cppModel) return undefined;

  const dir = await mkdtemp(join(tmpdir(), 'oc-language-'));
  try {
    const sample = join(dir, 'sample.wav');
    await run(ffmpeg, [
      '-nostdin', '-loglevel', 'error', '-t', '45', '-i', path, '-vn', '-ac', '1', '-ar', '16000',
      '-af', 'silenceremove=start_periods=1:start_duration=0.15:start_threshold=-40dB',
      '-t', '10', '-c:a', 'pcm_s16le', sample
    ], { timeout: 4000, windowsHide: true });
    if ((await stat(sample)).size < 2 * 16000 * 2) return undefined;
    const args = useKit
      // Keep the CLI's optional tokenizer lookup offline as well as model loading.
      ? ['transcribe', '--model-path', kitModel, '--endpoint', 'http://127.0.0.1:1',
        '--audio-encoder-compute-units', 'all', '--text-decoder-compute-units', 'all',
        '--report', '--report-path', dir, '--skip-special-tokens', '--audio-path', sample]
      : ['-m', cppModel!, '--language', 'auto', '--output-json-full', '--output-file', join(dir, 'sample'), '--file', sample];
    await run(useKit ? kit : cpp, args, { cwd: dir, timeout: 10000, windowsHide: true, env: { ...process.env, HF_HUB_OFFLINE: '1' } });
    const report = JSON.parse(await readFile(join(dir, 'sample.json'), 'utf8'));
    const text = useKit ? report.text : report.transcription?.map((item: { text: string }) => item.text).join(' ');
    if (typeof text !== 'string' || (text.match(/\p{L}/gu)?.length ?? 0) < 4) return undefined;
    return audioTrackLanguage(useKit ? report.language : report.result?.language);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
