import { useEffect, useState, type CSSProperties, type RefObject } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { formatCompactTime } from '../engine/subtitle/srt.js';
import { StudioMenu } from './StudioMenu.js';

export function StudioSlider({ label, value, min = 0, max, step, onChange, description }: {
  label: string; value: number; min?: number; max: number; step: number;
  onChange(value: number): void; description?: string;
}) {
  const fill = max > min ? (value - min) * 100 / (max - min) : 0;
  return <input type="range" className="wt-slider" aria-label={label} aria-valuetext={description}
    style={{ '--fill': `${fill}%` } as CSSProperties} min={min} max={max} step={step} value={value}
    onChange={event => onChange(event.target.valueAsNumber)} />;
}

const time = (sec: number) => formatCompactTime(sec).split('.')[0];
const rates = [.75, 1, 1.25, 1.5, 2].map(rate => [rate, `${rate}×`] as const);

export function WebVideoTransportBar({ video, duration, toggle, disabled }: {
  video: RefObject<HTMLVideoElement>; duration: number; toggle(): void; disabled: boolean;
}) {
  const l = useLocalizedCopy();
  const [state, setState] = useState({ paused: true, muted: false, volume: 1, rate: 1, current: 0, total: duration });
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    const sync = () => setState({
      paused: node.paused, muted: node.muted || node.volume === 0, volume: node.volume,
      rate: node.playbackRate, current: node.currentTime,
      total: Number.isFinite(node.duration) ? Math.min(node.duration, duration || Infinity) : duration
    });
    sync();
    const events = ['play', 'pause', 'ended', 'timeupdate', 'seeking', 'durationchange', 'loadedmetadata', 'volumechange', 'ratechange'];
    for (const event of events) node.addEventListener(event, sync);
    return () => { for (const event of events) node.removeEventListener(event, sync); };
  }, [video, duration]);
  const { paused, muted, volume, rate, current, total } = state;
  const playLabel = paused ? l('播放视频', 'Play video') : l('暂停视频', 'Pause video');
  const muteLabel = muted ? l('取消静音', 'Unmute') : l('静音', 'Mute');
  return <div className="wt-transport" role="group" aria-label={l('播放控制', 'Playback controls')}>
    <button aria-label={playLabel} title={playLabel} disabled={disabled} onClick={toggle}>
      {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}</button>
    <StudioSlider label={l('播放进度', 'Seek')} max={total} step={.01} value={Math.min(current, total)}
      description={`${time(current)} / ${time(total)}`} onChange={sec => { video.current!.currentTime = sec; }} />
    <span className="wt-clock">{time(current)} <span>/ {time(total)}</span></span>
    <button aria-label={muteLabel} title={muteLabel} onClick={() => {
      const node = video.current!;
      if (!node.volume) node.volume = 1;
      node.muted = !muted;
    }}>{muted ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
    <div className="wt-volume">
      <StudioSlider label={l('音量', 'Volume')} max={1} step={.01} value={muted ? 0 : volume}
        onChange={value => { video.current!.volume = value; video.current!.muted = false; }} />
    </div>
    <StudioMenu label={l('播放倍速', 'Playback speed')} trigger={`${rate}×`} options={rates}
      value={rate} onSelect={value => { video.current!.playbackRate = value; }} />
  </div>;
}
