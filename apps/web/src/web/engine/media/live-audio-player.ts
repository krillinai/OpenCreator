import { limiter, mixLevels, speechBuffer, speechTimeline } from './audio-mix.js';
import type { FittedDubbingSegment } from '../types.js';

export class LiveAudioPlayer {
  private context?: AudioContext;
  private original?: GainNode;
  private speech?: GainNode;
  private segments: FittedDubbingSegment[] = [];
  private offset = 0;
  private limit = Infinity;
  private frame = 0;
  private anchor = 0;
  private next = 0;
  private active = new Set<AudioBufferSourceNode>();
  private readonly listeners = new AbortController();

  constructor(private video: HTMLVideoElement, private draw: (time: number) => void,
              private reachedEnd: () => void) {
    const options = { signal: this.listeners.signal };
    for (const event of ['pause', 'waiting', 'seeking', 'ended', 'emptied']) video.addEventListener(event, this.stop, options);
    for (const event of ['playing', 'ratechange', 'seeked']) video.addEventListener(event, this.sync, options);
    video.addEventListener('timeupdate', () => this.checkTime(), options);
    video.addEventListener('play', () => {
      if (video.currentTime >= this.limit) video.currentTime = 0;
      void this.context?.resume();
    }, options);
    video.addEventListener('volumechange', () => this.updateVolume(), options);
  }

  dispose() {
    this.listeners.abort();
    this.stop();
    void this.context?.close();
  }

  // Called synchronously from a user gesture, including native media controls.
  unlock() {
    if (!this.context) {
      const context = this.context = new AudioContext();
      const output = limiter(context);
      this.original = context.createGain();
      this.speech = context.createGain();
      context.createMediaElementSource(this.video).connect(this.original);
      this.original.connect(output);
      this.speech.connect(output);
      this.updateVolume();
    }
    void this.context.resume();
  }

  private updateVolume() {
    if (!this.context) return;
    const levels = mixLevels(this.segments.length > 0);
    const now = this.context.currentTime;
    this.original!.gain.setValueAtTime(levels.original, now);
    this.speech!.gain.setValueAtTime(this.video.muted ? 0 : levels.speech * this.video.volume, now);
  }

  update(segments: FittedDubbingSegment[], offset: number, effectiveDurationSec: number) {
    this.segments = speechTimeline(segments, effectiveDurationSec - offset);
    this.offset = offset;
    this.limit = effectiveDurationSec;
    this.updateVolume();
    this.sync();
  }

  private checkTime() {
    if (this.video.currentTime >= this.limit && this.limit < this.video.duration - 0.001) {
      this.video.pause();
      if (this.video.currentTime > this.limit) this.video.currentTime = this.limit;
      this.reachedEnd();
      return false;
    }
    this.draw(this.video.currentTime);
    return true;
  }

  private stop = () => {
    cancelAnimationFrame(this.frame);
    for (const node of this.active) node.stop();
    this.active.clear();
  };

  private sync = () => {
    this.stop();
    if (!this.checkTime() || this.video.paused || this.video.seeking) return;
    this.anchor = (this.context?.currentTime ?? 0) - this.video.currentTime / this.video.playbackRate;
    this.next = 0;
    this.tick();
  };

  private tick = () => {
    if (!this.checkTime() || this.video.paused) return;
    const ctx = this.context;
    const { currentTime: time, playbackRate: rate } = this.video;
    if (ctx && rate > 0 && ctx.state === 'running') {
      if (Math.abs((ctx.currentTime - this.anchor) * rate - time) > 0.08) return this.sync();
      while (this.next < this.segments.length) {
        const segment = this.segments[this.next];
        if (!segment) break;
        const start = segment.actualStartSec + this.offset;
        if (start > time + 0.5 || start >= this.limit) break;
        this.next++;
        const at = this.anchor + start / rate;
        const stop = this.anchor + Math.min(this.limit, (segment.actualEndSec ?? Infinity) + this.offset) / rate;
        if (stop <= ctx.currentTime) continue;
        const skip = Math.max(0, (ctx.currentTime - at) * rate);
        if (skip >= segment.samples.length / segment.sampleRate) continue;
        const node = ctx.createBufferSource();
        node.buffer = speechBuffer(ctx, segment);
        node.playbackRate.value = rate;
        node.connect(this.speech!);
        node.onended = () => this.active.delete(node);
        this.active.add(node);
        node.start(Math.max(ctx.currentTime, at), skip);
        node.stop(stop);
      }
    }
    this.frame = requestAnimationFrame(this.tick);
  };
}
