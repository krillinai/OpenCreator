import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import type { fitDubbingSegment } from '../engine/media/audio-fit.js';
import type { WebStageProgress } from './translation-progress.js';

export const durationSec = 10.6;
const times = [[300, 2420], [2860, 4640], [5080, 7160], [8560, 10360]] as const;
type Lines = [string, string, string, string];
const lines: Record<string, Lines> = {
  en: ['I’m searching for someone.', 'Someone very dear?', 'A kindred spirit?', 'A dragon.'],
  zh_cn: ['我在找一个人。', '一个对你很重要的人？', '一位知己？', '一条龙。'],
  zh_tw: ['我在找一個人。', '一個對你很重要的人？', '一位知己？', '一條龍。'],
  ja: ['ある人を探しているの。', 'とても大切な人か？', '心を通わせる相手か？', 'ドラゴンよ。'],
  ko: ['누군가를 찾고 있어요.', '아주 소중한 사람인가?', '마음이 통하는 친구?', '용이에요.'],
  fr: ['Je cherche quelqu’un.', 'Quelqu’un qui t’est cher ?', 'Une âme sœur ?', 'Un dragon.'],
  de: ['Ich suche jemanden.', 'Jemanden, der dir viel bedeutet?', 'Eine verwandte Seele?', 'Einen Drachen.'],
  es: ['Estoy buscando a alguien.', '¿Alguien muy querido?', '¿Un alma gemela?', 'Es un dragón.'],
  it: ['Sto cercando qualcuno.', 'Qualcuno che ti è molto caro?', 'Un’anima affine?', 'Un drago.'],
  pt: ['Estou procurando alguém.', 'Alguém muito querido?', 'Uma alma gêmea?', 'Um dragão.'],
  ru: ['Я кое-кого ищу.', 'Кого-то очень дорогого?', 'Родственную душу?', 'Дракона.'],
  ar: ['أبحث عن أحدهم.', 'شخص عزيز عليكِ جدًا؟', 'توأم روحكِ؟', 'تنين.'],
  hi: ['मैं किसी को ढूँढ़ रही हूँ।', 'कोई बहुत अपना?', 'कोई हमख़याल?', 'एक ड्रैगन।'],
  th: ['ฉันกำลังตามหาใครบางคน', 'คนที่สำคัญกับเจ้ามากหรือ', 'เพื่อนรู้ใจหรือ', 'มังกรตัวหนึ่ง'],
  vi: ['Tôi đang tìm một người.', 'Một người rất thân thiết ư?', 'Một người tri kỷ?', 'Một con rồng.'],
  id: ['Aku sedang mencari seseorang.', 'Orang yang sangat kau sayangi?', 'Seorang belahan jiwa?', 'Seekor naga.'],
  tr: ['Birini arıyorum.', 'Çok sevdiğin biri mi?', 'Ruh eşin mi?', 'Bir ejderha.'],
  nl: ['Ik zoek iemand.', 'Iemand die je erg dierbaar is?', 'Een zielsverwant?', 'Een draak.'],
  pl: ['Szukam kogoś.', 'Kogoś bardzo ci bliskiego?', 'Bratniej duszy?', 'Smoka.']
};

export function sampleCues(target: string): CueItem[] {
  const translation = lines[target];
  if (!translation) throw new Error('unsupported_sample');
  return times.map(([start, end], i) => ({
    id: `cue-${i + 1}`, startSec: start / 1000, endSec: end / 1000,
    sourceText: lines.en![i]!, targetText: translation[i]!
  }));
}

// All three stems use the same cast, with 24 kHz sample indices excluding the header.
const cast = ['liora', 'orion', 'orion', 'liora'] as const;
export function sampleTrack(target: string) {
  switch (target) {
    case 'zh_cn':
    case 'zh_tw': return { file: 'sample-sintel-dub-zh.wav', cast, offsets: [0, 27840, 68040, 92760, 112920] } as const;
    case 'es': return { file: 'sample-sintel-dub-es.wav', cast, offsets: [0, 38280, 63000, 89640, 113160] } as const;
    case 'ja': return { file: 'sample-sintel-dub-ja.wav', cast, offsets: [0, 35760, 72840, 116400, 135360] } as const;
  }
}
type Track = NonNullable<ReturnType<typeof sampleTrack>>;

export function sampleWavs(bytes: ArrayBuffer, { offsets }: Track) {
  const header = new DataView(bytes, 0, 44);
  if (header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
      header.getUint32(36) !== 0x64617461 || header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 ||
      header.getUint32(24, true) !== 24000 || header.getUint16(34, true) !== 16 ||
      bytes.byteLength !== 44 + offsets[offsets.length - 1]! * 2) throw new Error('invalid_wav');
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i]!;
    const size = (end - start) * 2;
    const prefix = new Uint8Array(bytes.slice(0, 44));
    const view = new DataView(prefix.buffer);
    view.setUint32(4, size + 36, true);
    view.setUint32(40, size, true);
    return new Blob([prefix, new Uint8Array(bytes, 44 + start * 2, size)], { type: 'audio/wav' });
  });
}

async function asset(name: string, signal: AbortSignal) {
  const response = await fetch(`${import.meta.env.BASE_URL}dashboard/templates/${name}`, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('unsupported_sample');
  return response.arrayBuffer();
}

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function sampleMedia(signal: AbortSignal) {
  const name = 'sample-sintel-10s.mp4';
  return new File([await asset(name, signal)], name, { type: 'video/mp4', lastModified: 0 });
}

export async function streamSample(target: string, dub: boolean, signal: AbortSignal,
  update: (cues: CueItem[], progress: Pick<WebStageProgress, 'step' | 'ratio' | 'totalItems' | 'completedItems'>) => void) {
  const cues = sampleCues(target);
  const source = cues.map(c => ({ ...c, targetText: '' }));
  await pause(500, signal);
  for (const step of ['transcribe', 'translate'] as const) {
    const ms = step === 'transcribe' ? 1200 : 1400;
    for (let done = 0; done <= cues.length; done++) {
      if (done) await pause((dub ? ms : ms + 750) / cues.length, signal);
      update(step === 'transcribe' ? source.slice(0, done) : [...cues.slice(0, done), ...source.slice(done)],
        { step, completedItems: done, totalItems: cues.length, ratio: done / cues.length });
    }
  }
}

export async function sampleDubbing(track: Track, cues: CueItem[], fit: typeof fitDubbingSegment, signal: AbortSignal,
  publish: (take: FittedDubbingSegment, done: number) => void) {
  const wavs = sampleWavs(await asset(track.file, signal), track);
  for (const [i, cue] of cues.entries()) {
    signal.throwIfAborted();
    const nextStartSec = cues[i + 1]?.startSec ?? durationSec;
    const take = await fit({ cue, nextStartSec, text: cue.targetText, wav: wavs[i]! });
    await pause(1500 / cues.length, signal);
    publish(take, i + 1);
  }
}
