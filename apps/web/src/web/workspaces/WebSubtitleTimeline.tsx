import { useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import type { CreatorDubbingSegment } from '@opencreator/protocol';
import SubtitleTimeline from '../../features/dashboard/SubtitleTimeline.js';
import type { SubtitleCue } from '../../features/dashboard/VideoTranslationResultWorkspace.js';
import { sameSubtitleCues, subtitleSeconds, subtitleTimestamp } from '../../features/dashboard/subtitle-editing.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import { VolumeAndRateControls } from './WebVideoTransportBar.js';
import { useWaveform } from './use-waveform.js';
import type { TranslationSession } from './translation-session.js';

export function mapTimeline(timeline: CueItem[], ids: Map<string, number>) {
  const rows = new Map<number, CueItem>();
  const cues = timeline.map(cue => {
    const id = ids.get(cue.id) ?? ids.size + 1;
    ids.set(cue.id, id);
    rows.set(id, cue);
    return { id, start: subtitleTimestamp(cue.startSec), end: subtitleTimestamp(cue.endSec),
      text: cue.targetText, sourceText: cue.sourceText };
  });
  return { rows, cues };
}

export function applyTimelineEdit(project: CueItem[], mapping: ReturnType<typeof mapTimeline>, next: SubtitleCue[], offset: number) {
  const before = new Map(mapping.cues.map(c => [c.id, c]));
  const originals = new Map(project.map(c => [c.id, c]));
  const visible = new Set([...mapping.rows.values()].map(c => c.id));
  const changed = next.map(c => {
    const prior = before.get(c.id);
    const old = originals.get(mapping.rows.get(c.id)?.id ?? '');
    if (prior === c && old) return old;
    const startSec = subtitleSeconds(c.start) - offset, endSec = subtitleSeconds(c.end) - offset;
    if (old && prior && next.length === mapping.cues.length) {
      return { ...old, startSec: c.start === prior.start ? old.startSec : startSec,
        endSec: c.end === prior.end ? old.endSec : endSec };
    }
    return { id: `cue-${crypto.randomUUID()}`, startSec, endSec, targetText: c.text, sourceText: c.sourceText ?? '' };
  });
  // A clipped preview can hide rows which are still part of the full draft.
  return [...changed, ...project.filter(c => !visible.has(c.id))].sort((a, b) => a.startSec - b.startSec);
}

function dubbingTrack(rows: Map<number, CueItem>, takes: Map<string, FittedDubbingSegment>, offset: number,
  missing: string): CreatorDubbingSegment[] {
  const seen = new Set<FittedDubbingSegment>();
  const result: CreatorDubbingSegment[] = [];
  for (const [cueIndex, cue] of rows) {
    const take = takes.get(cue.id);
    if (take && seen.has(take)) continue;
    if (take) seen.add(take);
    const startMs = Math.round(cue.startSec * 1000);
    const durationMs = take ? Math.round(take.samples.length * 1000 / take.sampleRate) : 0;
    const actualStartMs = take && Math.round((take.actualStartSec + offset) * 1000);
    const actualEndMs = take && Math.round(((take.actualEndSec ?? take.actualStartSec + durationMs / 1000) + offset) * 1000);
    const speed = take?.status === 'needs_shorten' ? take.naturalDurationMs / Math.max(1, take.borrowedWindowMs) : take?.speedFactor;
    const text = take ? `${speed!.toFixed(2)}× · ${take.spokenText ?? take.text}` : missing;
    result.push({ id: cue.id, cueIndex, startMs, endMs: actualEndMs ?? Math.round(cue.endSec * 1000), text,
      adopted: take && { id: take.unitId ?? cue.id, text, durationMs, actualStartMs, actualEndMs,
        speedFactor: take.speedFactor, naturalDurationMs: take.naturalDurationMs,
        issueState: take.status === 'needs_shorten' ? 'needs_action_overrun' : 'ok' } });
  }
  return result;
}

export function WebSubtitleTimeline({ session, timeline, video, clock, selected, select, height, onLayoutChange, unlock, onError }: {
  session: TranslationSession; timeline: CueItem[]; video: RefObject<HTMLVideoElement>;
  clock: MutableRefObject<((t: number) => void) | undefined>;
  selected?: string; select(id: string): void; height: number;
  onLayoutChange(layout: { collapsed: boolean; height: number }): void; unlock(): void; onError(): void;
}) {
  const l = useLocalizedCopy();
  const { project, segments, url, duration, step } = session;
  const offset = project.firstAudioPtsSec ?? 0;
  const ids = useRef(new Map<string, number>());
  const mapping = useMemo(() => mapTimeline(timeline, ids.current), [timeline]);
  const waveform = useWaveform(session);
  const [currentTime, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(true);
  const missing = l('未生成', 'Not generated');
  const tracks = useMemo(() => dubbingTrack(mapping.rows, segments, offset, missing), [mapping, segments, offset, missing]);
  const focus = timeline.find(c => c.id === selected) ?? timeline.find(c => c.startSec <= currentTime && currentTime < c.endSec) ?? timeline[0];
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    clock.current = setTime;
    const sync = () => { setPlaying(!node.paused); setTime(node.currentTime); };
    sync();
    const events = ['play', 'pause', 'ended', 'seeking', 'seeked', 'loadedmetadata'];
    events.forEach(event => node.addEventListener(event, sync));
    return () => {
      clock.current = undefined;
      events.forEach(event => node.removeEventListener(event, sync));
    };
  }, [video, clock, url]);
  function playback(play: boolean) {
    const node = video.current;
    if (!node || step) return;
    setPlaying(play);
    if (!play) return node.pause();
    unlock();
    void node.play().catch(error => {
      setPlaying(!node.paused);
      if (error.name !== 'AbortError') onError();
    });
  }
  return <div className="subtitle-editor-timeline-area" data-waveform={waveform.status}>
    <SubtitleTimeline src={url} cues={mapping.cues} externalWaveform={waveform} currentTime={currentTime}
      readOnly={!!step} playing={playing} duration={duration} defaultHeight={height} onLayoutChange={onLayoutChange}
      selectedId={focus && ids.current.get(focus.id)} onSelect={id => select(mapping.rows.get(id)!.id)}
      dubbing={segments.size || session.needsRedub || project.dubbing ? {
        visible, segments: tracks, selectedId: focus && segments.get(focus.id)?.cueId,
        onToggle: () => setVisible(!visible), onSelect: select
      } : undefined}
      onSeek={time => {
        setTime(time);
        const active = timeline.find(c => c.startSec <= time && time < c.endSec);
        if (active && active.id !== selected) select(active.id);
        if (video.current) video.current.currentTime = Math.min(duration, time);
      }}
      onTogglePlay={() => playback(!!video.current?.paused)} onPlaybackChange={playback}
      onChange={next => {
        if (sameSubtitleCues(mapping.cues, next)) return;
        const cues = applyTimelineEdit(project.cues, mapping, next, offset);
        if (next.length !== mapping.cues.length) {
          const first = cues.find(c => !ids.current.has(c.id));
          if (first) select(first.id);
        }
        session.change({ cues });
      }}
      extraToolbarActions={url && <VolumeAndRateControls video={video} />} />
  </div>;
}
