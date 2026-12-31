import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import { waveformAccumulator, type WaveformMessage } from '../media/waveform.js';

const send = (message: WaveformMessage) => self.postMessage(message);

async function decode(file: File, duration: number) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 2 * 1024 * 1024 }) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return send({ type: 'unavailable' });
    if (!await track.canDecode()) return send({ type: 'fallback' });
    const first = await track.getFirstTimestamp();
    const sink = new AudioSampleSink(track);
    const rms = waveformAccumulator(duration);
    const plane = new Float32Array(16384);
    let next = .12;
    for await (const sample of sink.samples(first, first + duration)) {
      try {
        for (let offset = 0; offset < sample.numberOfFrames; offset += plane.length) {
          const length = Math.min(plane.length, sample.numberOfFrames - offset);
          sample.copyTo(plane, { format: 'f32-planar', planeIndex: 0, frameOffset: offset, frameCount: length });
          rms.add(plane, sample.timestamp + offset / sample.sampleRate, sample.sampleRate, length);
        }
        if (sample.timestamp >= duration * next) {
          send({ type: 'progress', peaks: rms.peaks() });
          next += .12;
        }
      } finally { sample.close(); }
    }
    send({ type: 'ready', peaks: rms.peaks() });
  } finally { input.dispose(); }
}

self.onmessage = ({ data }: MessageEvent<{ file: File; duration: number }>) => {
  void decode(data.file, data.duration).catch(() => send({ type: 'fallback' }));
};
