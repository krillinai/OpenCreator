import {
  ALL_FORMATS, AudioSample, AudioSampleSource, BlobSource, BufferTarget, CanvasSource,
  EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output, Quality,
  StreamTarget, VideoSampleSink, WebMOutputFormat, type StreamTargetChunk
} from 'mediabunny';
import type { ExportJob, ExportMessage } from '../media/exporter.js';
import { findActiveCue } from '../subtitle/srt.js';
import { drawSubtitleCue } from '../subtitle/subtitle-renderer.js';
import { computeTargetDimensions, normalizeFrameTiming } from '../subtitle/video-geometry.js';

const report = (message: ExportMessage) => self.postMessage(message);
const controller = new AbortController();
const { signal } = controller;

async function pumpAudio(source: AudioSampleSource, job: ExportJob) {
  const [left, right] = job.channels;
  const length = Math.min(left.length, right.length, Math.ceil(job.effectiveDurationSec * 48000));
  for (let offset = 0; offset < length; offset += 1024) {
    signal.throwIfAborted();
    const numberOfFrames = Math.min(1024, length - offset);
    const data = new Float32Array(numberOfFrames * 2);
    data.set(left.subarray(offset, offset + numberOfFrames));
    data.set(right.subarray(offset, offset + numberOfFrames), numberOfFrames);
    const audioData = new AudioData({
      format: 'f32-planar', sampleRate: 48000, numberOfChannels: 2, numberOfFrames,
      timestamp: Math.round(offset / 48000 * 1_000_000), data
    });
    try {
      const sample = new AudioSample(audioData);
      try { await source.add(sample); } finally { sample.close(); }
    } finally { audioData.close(); }
  }
  source.close();
}

async function run(job: ExportJob) {
  const { file, fileHandle, effectiveDurationSec, estimatedFps } = job;
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  let writable: FileSystemWritableFileStream | undefined;
  let output: Output | undefined;
  let canceling: Promise<void> | undefined;
  const abort = () => {
    input.dispose();
    if (output?.state === 'started') canceling ??= output.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', abort, { once: true });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('no_video_track');
    const copy = job.mode === 'stream-copy-dub';
    const webm = job.container === 'webm';
    const [rotation, flip, codec, decoderConfig] = await Promise.all([
      video.getRotation(), video.getFlip(), video.getCodec(), video.getDecoderConfig()
    ]);
    signal.throwIfAborted();
    if (fileHandle) writable = await fileHandle.createWritable();
    signal.throwIfAborted();
    // StreamTarget closes its writer even on cancel. Keep the actual file
    // unlocked until finalize succeeds so abort can discard the temporary file.
    const target = writable
      ? new StreamTarget(new WritableStream<StreamTargetChunk>({
          write: chunk => writable!.write(chunk)
        }), { chunked: true })
      : new BufferTarget();
    output = new Output({
      format: webm ? new WebMOutputFormat() :
        new Mp4OutputFormat({ fastStart: writable ? 'fragmented' : 'in-memory' }),
      target
    });
    const audio = new AudioSampleSource({ codec: webm ? 'opus' : 'aac', bitrate: webm ? 128_000 : job.aacBitrate ?? 192_000 });
    const total = Math.max(1, Math.round(effectiveDurationSec * estimatedFps));
    const start = performance.now();
    let frames = 0, last = 0;
    const progress = () => {
      frames++;
      const now = performance.now();
      if (frames === 1 || now - last > 100) {
        report({ type: 'progress', ratio: Math.min(0.99, frames / total), frames,
          fps: frames * 1000 / Math.max(1, now - start) });
        last = now;
      }
    };

    let pumpVideo: () => Promise<void>;
    if (copy) {
      const compatible = webm ? codec === 'vp8' || codec === 'vp9'
        : codec === 'avc' || (codec === 'hevc' && /^hvc1(?:\.|$)/i.test(decoderConfig?.codec ?? ''));
      if (!codec || !decoderConfig || !compatible) throw new Error('stream_copy_unsupported');
      const source = new EncodedVideoPacketSource(codec);
      output.addVideoTrack(source, { rotation, flip });
      pumpVideo = async () => {
        const sink = new EncodedPacketSink(video);
        for await (const packet of sink.packets()) {
          signal.throwIfAborted();
          if (packet.timestamp >= effectiveDurationSec) break;
          const duration = effectiveDurationSec - packet.timestamp;
          await source.add(packet.duration > duration ? packet.clone({ duration }) : packet,
            frames === 0 ? { decoderConfig } : undefined);
          progress();
        }
        source.close();
      };
    } else {
      if (!await video.canDecode()) throw new Error('video_decode_unsupported');
      const { fonts } = self as typeof self & { fonts?: FontFaceSet };
      if (job.cues.length && (job.style.fontFamily ?? 'sans') === 'sans' && typeof FontFace !== 'undefined' && fonts) {
        const url = new URL('../../assets/fonts/inter-latin-wght-normal.woff2', import.meta.url);
        const inter = new FontFace('Inter Variable', `url("${url.href}")`, { weight: '400 700' });
        fonts.add(await inter.load());
        signal.throwIfAborted();
      }
      const { width, height } = computeTargetDimensions({
        displayWidth: await video.getDisplayWidth(), displayHeight: await video.getDisplayHeight(),
        codedWidth: await video.getCodedWidth(), codedHeight: await video.getCodedHeight(), rotation
      });
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('canvas_unavailable');
      // Match preview compositing and rasterize each caption only once.
      const captions = job.cues.length ? new OffscreenCanvas(width, height).getContext('2d') : null;
      if (job.cues.length && !captions) throw new Error('canvas_unavailable');
      let lastCue: ExportJob['cues'][number] | undefined;
      const source = new CanvasSource(canvas, { codec: 'avc', quality: new Quality('high'), keyFrameInterval: 2 });
      output.addVideoTrack(source);
      pumpVideo = async () => {
        let previousTimestamp: number | null = null;
        const sink = new VideoSampleSink(video);
        for await (const sample of sink.samples(0, effectiveDurationSec)) {
          try {
            signal.throwIfAborted();
            const timing = normalizeFrameTiming({
              timestamp: sample.timestamp, duration: sample.duration, previousTimestamp,
              fallbackDuration: 1 / estimatedFps
            });
            if (timing.timestamp >= effectiveDurationSec) break;
            previousTimestamp = timing.timestamp;
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, width, height);
            sample.draw(ctx, 0, 0, width, height);
            const cue = findActiveCue(job.cues, timing.timestamp);
            if (captions && cue) {
              if (cue !== lastCue) {
                drawSubtitleCue(captions, cue, width, height, job.style, { clearCanvas: true });
                lastCue = cue;
              }
              ctx.drawImage(captions.canvas, 0, 0);
            }
            await source.add(timing.timestamp, Math.min(timing.duration, effectiveDurationSec - timing.timestamp));
            progress();
          } finally { sample.close(); }
        }
        source.close();
      };
    }
    output.addAudioTrack(audio);
    signal.throwIfAborted();
    await output.start();
    await Promise.all([pumpVideo(), pumpAudio(audio, job)]);
    signal.throwIfAborted();
    if (!frames) throw new Error('no_frames');
    await output.finalize();
    signal.throwIfAborted();
    if (writable) await writable.close();
    else if (!(target instanceof BufferTarget) || !target.buffer?.byteLength) throw new Error('empty_output');
    const blob = target instanceof BufferTarget
      ? new Blob([target.buffer!], { type: webm ? 'video/webm' : 'video/mp4' }) : undefined;
    report({ type: 'done', blob });
  } catch (err) {
    if (output && !['finalized', 'canceled'].includes(output.state)) {
      canceling ??= output.cancel().catch(() => undefined);
    }
    await canceling;
    if (writable) await writable.abort().catch(() => undefined);
    const message = err instanceof Error && /^[a-z]+(?:_[a-z]+)+$/.test(err.message) ? err.message : 'export_failed';
    report({ type: 'error', message, aborted: signal.aborted });
  } finally {
    signal.removeEventListener('abort', abort);
    input.dispose();
  }
}

self.onmessage = ({ data }: MessageEvent<{ type: 'start'; job: ExportJob } | { type: 'cancel' }>) => {
  if (data.type === 'cancel') controller.abort();
  else void run(data.job);
};
