import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import type { fitDubbingSegment } from '../engine/media/audio-fit.js';
import type { WebStageProgress } from './translation-progress.js';
import { openingLine } from './sample-preview.js';

export const durationSec = 10.027;
const times = [[1000, 4920], [5820, 9800]] as const;
type Lines = [string, string];
const lines: Record<string, Lines> = {
  en: [openingLine.en, 'Yet across seven thousand languages, we still wait to hear each other.'],
  zh_cn: [openingLine.zh_cn, '在七千种语言之间，我们仍在等待彼此听懂。'],
  zh_tw: ['從太空俯瞰，沒有國界，只有一道金色晨光。', '在七千種語言之間，我們仍在等待彼此聽懂。'],
  ja: ['軌道上に国境はなく、一条の黄金の光だけだ。', 'それでも七千の言語を越え、私たちは響き合う時を待っている。'],
  ko: ['우주에서 보면 국경은 없고 한 줄기 황금빛만 보입니다.', '하지만 칠천 개의 언어 사이에서 우리는 여전히 서로의 목소리를 기다립니다.'],
  fr: ['Depuis l’orbite, aucune frontière, juste un ruban de lumière dorée.', 'Pourtant, en sept mille langues, on attend encore de s’entendre.'],
  de: ['Aus dem All sieht man keine Grenzen, nur ein Band aus goldenem Licht.', 'Doch in siebentausend Sprachen warten wir noch darauf, einander zu verstehen.'],
  es: [openingLine.es, 'Pero entre siete mil idiomas, aún esperamos escucharnos.'],
  it: ['Dall’orbita non si vedono confini, solo un nastro di luce dorata.', 'Eppure, tra settemila lingue, aspettiamo ancora di capirci.'],
  pt: ['Da órbita, não se veem fronteiras, só uma faixa de luz dourada.', 'Mas, entre sete mil línguas, ainda esperamos ouvir uns aos outros.'],
  ru: ['С орбиты не видно границ, лишь лента золотого света.', 'Но среди семи тысяч языков мы всё ещё ждём, когда услышим друг друга.'],
  ar: ['من المدار لا نرى حدودًا، بل شريطًا واحدًا من نور ذهبي.', 'ومع سبعة آلاف لغة، ما زلنا ننتظر أن نسمع بعضنا بعضًا.'],
  hi: ['अंतरिक्ष से कोई सरहद नहीं दिखती, बस सुनहरी रोशनी की एक लकीर।', 'फिर भी सात हज़ार भाषाओं के बीच हम एक-दूसरे को सुनने की राह देख रहे हैं।'],
  th: ['มองจากวงโคจร ไม่มีพรมแดน มีเพียงแถบแสงสีทอง', 'แต่ท่ามกลางเจ็ดพันภาษา เรายังรอวันที่จะได้ยินเสียงกันและกัน'],
  vi: ['Từ quỹ đạo, không thấy biên giới, chỉ một dải sáng vàng.', 'Vậy mà giữa bảy nghìn ngôn ngữ, ta vẫn chờ ngày nghe được tiếng nhau.'],
  id: ['Dari orbit, tak tampak perbatasan, hanya seutas pita cahaya keemasan.', 'Namun di antara tujuh ribu bahasa, kita masih menanti untuk saling mendengar.'],
  tr: ['Yörüngeden bakınca sınırlar yok, yalnızca altın bir ışık şeridi var.', 'Yine de yedi bin dil arasında hâlâ birbirimizi duymayı bekliyoruz.'],
  nl: ['Vanuit de ruimte zie je geen grenzen, alleen een lint van goud licht.', 'Toch wachten we in zevenduizend talen nog altijd tot we elkaar verstaan.'],
  pl: ['Z orbity nie widać granic, tylko wstęgę złotego światła.', 'A jednak wśród siedmiu tysięcy języków wciąż czekamy, aż się usłyszymy.']
};

export function sampleCues(target: string): CueItem[] {
  const translation = lines[target];
  if (!translation) throw new Error('unsupported_sample');
  return times.map(([start, end], i) => ({
    id: `cue-${i + 1}`, startSec: start / 1000, endSec: end / 1000,
    sourceText: lines.en![i]!, targetText: translation[i]!
  }));
}

// 24 kHz sample indices exclude the 44-byte PCM header.
export function sampleTrack(target: string) {
  switch (target) {
    case 'zh_cn':
    case 'zh_tw': return { file: 'sample-orbital-dawn-dub-zh.wav', offsets: [0, 104040, 196680] } as const;
    case 'es': return { file: 'sample-orbital-dawn-dub-es.wav', offsets: [0, 91800, 178080] } as const;
    case 'ja': return { file: 'sample-orbital-dawn-dub-ja.wav', offsets: [0, 99600, 206880] } as const;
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
  const name = 'sample-orbital-dawn-10s.mp4';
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
