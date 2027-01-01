import {
  ALL_FORMATS, BlobSource, BufferTarget, canEncodeAudio, canEncodeVideo, Conversion,
  Input, Mp4OutputFormat, Output, Quality
} from 'mediabunny';
import { computeTargetDimensions } from '../subtitle/video-geometry.js';
import type { SubtitleStyle } from '../subtitle/subtitle-renderer.js';
import type { SubtitleCue } from '../subtitle/srt.js';
import { webFullLengthLimitSec, type ExportMode } from '../types.js';
import type { Stereo } from './audio-mix.js';

export async function sampleVideo(source: Blob) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(source) });
  const target = new BufferTarget();
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', trim: { start: 0, end: 10 }, copy: { mode: 'forced' }
    });
    if (!conversion.isValid) throw new Error('unsupported_sample');
    await conversion.execute();
    if (!target.buffer) throw new Error('empty_sample');
    return new File([target.buffer], 'sample-10s.mp4', { type: 'video/mp4', lastModified: 0 });
  } finally { input.dispose(); }
}

export async function inspectMediaFile(file: File) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const [video, audio, durationSec] = await Promise.all([
      input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration()
    ]);
    if (!Number.isFinite(durationSec) || durationSec <= 0 || (!audio && !video)) throw new Error('no_media_track');
    const [displayWidth, displayHeight, rotation, videoCodec, config, color, stats, firstAudioPtsSec] =
      await Promise.all([
        video?.getDisplayWidth(), video?.getDisplayHeight(), video?.getRotation(), video?.getCodec(),
        video?.getDecoderConfig(), video?.getColorSpace(), video?.computePacketStats(120),
        audio?.getFirstTimestamp()
      ]);
    const transfer = String(color?.transfer ?? config?.colorSpace?.transfer ?? '').toLowerCase();
    return {
      durationSec, hasAudio: !!audio, hasVideo: !!video, firstAudioPtsSec: firstAudioPtsSec ?? 0,
      ...(durationSec > webFullLengthLimitSec ? {
        canDecode: !!audio && await audio.canDecode().catch(() => false) && (!video || await video.canDecode().catch(() => false))
      } : {}),
      videoCodec, decoderCodec: config?.codec,
      hdr: ['pq', 'hlg', 'smpte2084', 'arib-std-b67'].includes(transfer) ||
        (/\.mov$/i.test(file.name) && videoCodec === 'hevc'),
      target: computeTargetDimensions({ displayWidth, displayHeight, rotation }),
      estimatedFps: stats && Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > 0
        ? stats.averagePacketRate : 30
    };
  } finally { input.dispose(); }
}

export type SourceMediaInfo = Awaited<ReturnType<typeof inspectMediaFile>>;
export type Container = 'mp4' | 'webm' | 'wav';
type AacBitrate = 192_000 | 128_000;
export interface Capabilities { aac: boolean; aacBitrate?: AacBitrate; opus: boolean; avc: boolean }

export async function probeAacBitrate(supported: (bitrate: AacBitrate) => Promise<boolean> | boolean) {
  for (const bitrate of [192_000, 128_000] as const) {
    if (await supported(bitrate)) return bitrate;
  }
}

export async function probeWebCodecsSupport(width: number, height: number): Promise<Capabilities> {
  const audio = (codec: 'opus' | 'aac', bitrate: number) => typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined'
    && canEncodeAudio(codec, { sampleRate: 48000, numberOfChannels: 2, bitrate }).catch(() => false);
  const [aacBitrate, opus, avc] = await Promise.all([
    probeAacBitrate(rate => audio('aac', rate)), audio('opus', 128_000),
    typeof OffscreenCanvas !== 'undefined' && typeof VideoDecoder !== 'undefined' &&
      canEncodeVideo('avc', { width, height, quality: new Quality('high') }).catch(() => false)
  ]);
  return { aac: !!aacBitrate, aacBitrate, opus, avc };
}

export function copyContainer(codec?: string | null, decoderCodec?: string) {
  if (codec === 'avc' || (codec === 'hevc' && /^hvc1(?:\.|$)/i.test(decoderCodec ?? ''))) return 'mp4';
  if (codec === 'vp8' || codec === 'vp9') return 'webm';
  return null;
}

export function chooseContainer(
  mode: ExportMode, media: Pick<SourceMediaInfo, 'hasVideo' | 'videoCodec' | 'decoderCodec'> | undefined,
  caps: Capabilities
): Container {
  if (!media?.hasVideo) return 'wav';
  if (mode === 'burn-in-dub') return caps.avc && caps.aac ? 'mp4' : 'wav';
  const copy = copyContainer(media.videoCodec, media.decoderCodec);
  if (copy === 'webm' && caps.opus) return 'webm';
  return copy === 'mp4' && caps.aac ? 'mp4' : 'wav';
}

export function pickOutput(file: Pick<File, 'size'>, suggestedName: string) {
  const browser = window as Window & {
    showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  };
  if (file.size > 300 * 1024 * 1024 && typeof browser.showSaveFilePicker === 'function') {
    return browser.showSaveFilePicker({ suggestedName });
  }
}

export interface ExportJob {
  aacBitrate?: AacBitrate;
  file: File;
  fileHandle?: FileSystemFileHandle;
  mode: ExportMode;
  container: 'mp4' | 'webm';
  effectiveDurationSec: number;
  estimatedFps: number;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  channels: Stereo;
}
export type ExportMessage =
  | { type: 'progress'; ratio: number; frames: number; fps: number }
  | { type: 'done'; blob?: Blob }
  | { type: 'error'; message: string; aborted: boolean };

export function exportVideo(job: ExportJob, signal: AbortSignal,
                            progress: (value: Extract<ExportMessage, { type: 'progress' }>) => void) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('../workers/export-worker.js', import.meta.url), { type: 'module' });
  const cancel = () => worker.postMessage({ type: 'cancel' });
  return new Promise<Blob | undefined>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
      if (data.type === 'progress') progress(data);
      else if (data.type === 'done') resolve(data.blob);
      else reject(data.aborted ? new DOMException('aborted', 'AbortError') : new Error(data.message));
    };
    worker.onerror = () => reject(new Error('export_worker_unavailable'));
    worker.onmessageerror = () => reject(new Error('export_transfer_failed'));
    signal.addEventListener('abort', cancel, { once: true });
    worker.postMessage({ type: 'start', job }, job.channels.map(c => c.buffer));
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  });
}
