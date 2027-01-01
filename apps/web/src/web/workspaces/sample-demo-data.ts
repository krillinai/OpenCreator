import type { CueItem, FittedDubbingSegment } from '../engine/types.js';
import type { fitDubbingSegment } from '../engine/media/audio-fit.js';
import type { WebStageProgress } from './translation-progress.js';

const times = [[0, 1315], [1750, 3355], [3830, 5545], [6090, 7265], [7710, 9085], [9540, 10660]] as const;
type Lines = [string, string, string, string, string, string];
const lines: Record<string, Lines> = {
  en: ['You study for three hours.', 'Your friend studies for forty minutes.', 'Next day, he remembers everything.',
    'You remember almost nothing.', 'This is not a talent gap.', 'It is a technique gap.'],
  zh_cn: ['你埋头苦学了三个小时，', '你的朋友只学了四十分钟。', '第二天，他几乎全记得，', '你却忘得一干二净。', '这根本不是天赋差距，', '而是方法差距。'],
  zh_tw: ['你埋頭苦讀了三個小時，', '你的朋友只讀了四十分鐘。', '隔天，他幾乎全都記得，', '你卻忘得一乾二淨。', '差別根本不在天分，', '而在方法。'],
  ja: ['3時間勉強。', '友達はたった40分。', '翌日彼は全部覚えてる。', '君はほぼゼロ。', '才能の差じゃない。', 'やり方の差だ。'],
  ko: ['넌 세 시간 공부했어.', '친구는 딱 40분 했지.', '다음 날 친구는 다 기억해.', '넌 거의 다 잊었고.', '재능 차이가 아니야.', '방법 차이야.'],
  fr: ['Tu étudies trois heures.', 'Ton ami, quarante minutes.', 'Le lendemain, il a tout retenu.', 'Toi, presque rien.', 'La différence, ce n’est pas le talent.', 'C’est la méthode.'],
  de: ['Du lernst drei Stunden.', 'Dein Freund nur 40 Minuten.', 'Am nächsten Tag weiß er noch alles.', 'Du fast nichts.', 'Das liegt nicht am Talent.', 'Es liegt an der Methode.'],
  es: ['Estudias tres horas.', 'Tu amigo cuarenta minutos.', 'Al otro día recuerda todo.', 'Tú, casi nada.', 'No es el talento.', 'Es el método.'],
  it: ['Studi per tre ore.', 'Il tuo amico, solo 40 minuti.', 'Il giorno dopo lui ricorda tutto.', 'Tu quasi niente.', 'Non è questione di talento.', 'È questione di metodo.'],
  pt: ['Você estuda três horas.', 'Seu amigo, só 40 minutos.', 'No dia seguinte, ele lembra de tudo.', 'Você, de quase nada.', 'A diferença não é o talento.', 'É o método.'],
  ru: ['Ты учишься три часа.', 'Твой друг — всего 40 минут.', 'На следующий день он помнит всё.', 'Ты — почти ничего.', 'Дело не в таланте.', 'Дело в методе.'],
  ar: ['تدرس ثلاث ساعات.', 'وصديقك يدرس أربعين دقيقة فقط.', 'في اليوم التالي يتذكّر كل شيء.', 'وأنت تنسى كل شيء تقريبًا.', 'الفرق ليس في الموهبة.', 'بل في الطريقة.'],
  hi: ['तुम तीन घंटे पढ़ते हो।', 'तुम्हारा दोस्त सिर्फ़ 40 मिनट।', 'अगले दिन उसे सब याद है।', 'तुम्हें लगभग कुछ नहीं।', 'फ़र्क काबिलियत का नहीं,', 'तरीके का है।'],
  th: ['คุณอ่านหนังสือ 3 ชั่วโมง', 'เพื่อนคุณอ่านแค่ 40 นาที', 'วันต่อมาเขาจำได้หมด', 'คุณแทบจำอะไรไม่ได้', 'ไม่ได้ต่างกันที่พรสวรรค์', 'แต่ต่างกันที่วิธีเรียน'],
  vi: ['Bạn học ba tiếng.', 'Bạn của bạn chỉ học 40 phút.', 'Hôm sau, cậu ấy nhớ hết.', 'Bạn thì gần như quên sạch.', 'Khác biệt không ở năng khiếu.', 'Mà ở cách học.'],
  id: ['Kamu belajar tiga jam.', 'Temanmu cuma 40 menit.', 'Besoknya, dia ingat semuanya.', 'Kamu hampir lupa semua.', 'Bedanya bukan bakat.', 'Tapi cara belajar.'],
  tr: ['Üç saat çalışıyorsun.', 'Arkadaşın sadece 40 dakika.', 'Ertesi gün o her şeyi hatırlıyor.', 'Sense neredeyse hiçbir şey.', 'Fark yetenekte değil.', 'Yöntemde.'],
  nl: ['Jij studeert drie uur.', 'Je vriend maar 40 minuten.', 'De volgende dag weet hij nog alles.', 'Jij bijna niets.', 'Het ligt niet aan talent.', 'Het ligt aan de aanpak.'],
  pl: ['Uczysz się trzy godziny.', 'Twój kolega tylko 40 minut.', 'Nazajutrz on pamięta wszystko.', 'Ty prawie nic.', 'Nie chodzi o talent.', 'Chodzi o metodę.']
};

export function sampleCues(target: string): CueItem[] {
  const translation = lines[target];
  if (!translation) throw new Error('unsupported_sample');
  return times.map(([start, end], i) => ({
    id: `cue-${i + 1}`, startSec: start / 1000, endSec: end / 1000,
    sourceText: lines.en![i]!, targetText: translation[i]!
  }));
}

// Each boundary is a sample index in the 24 kHz mono stem, excluding its WAV header.
const chinese = { file: 'sample-321-dub-zh.wav', offsets: [0, 37200, 75600, 113520, 144480, 180720, 208320] } as const;
const altair = { voiceModel: 'grok-tts', voiceId: 'altair' } as const;
export function sampleTrack(target: string) {
  switch (target) {
    case 'zh_cn':
    case 'zh_tw': return chinese;
    case 'es': return { file: 'sample-321-dub-es.wav', voice: altair, offsets: [0, 35160, 79440, 121560, 151320, 179400, 201840] } as const;
    case 'ja': return { file: 'sample-321-dub-ja.wav', voice: altair, offsets: [0, 28440, 72240, 118200, 145800, 173040, 198000] } as const;
  }
}
type Track = NonNullable<ReturnType<typeof sampleTrack>>;

export function sampleWavs(bytes: ArrayBuffer, { offsets }: Track) {
  const header = new DataView(bytes, 0, 44);
  if (header.getUint32(0) !== 0x52494646 || header.getUint32(8) !== 0x57415645 ||
      header.getUint32(36) !== 0x64617461 || header.getUint16(20, true) !== 1 || header.getUint16(22, true) !== 1 ||
      header.getUint32(24, true) !== 24000 || header.getUint16(34, true) !== 16 ||
      bytes.byteLength !== 44 + offsets[6] * 2) throw new Error('invalid_wav');
  return offsets.slice(1).map((end, i) => {
    const start = offsets[i]!;
    const size = (end - start) * 2;
    // Keep the original PCM format chunk byte-for-byte and replace both RIFF lengths.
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
  const name = 'sample-321-10s.mp4';
  return new File([await asset(name, signal)], name, { type: 'video/mp4', lastModified: 0 });
}

export async function streamSample(target: string, dub: boolean, signal: AbortSignal,
  update: (cues: CueItem[], progress: Pick<WebStageProgress, 'step' | 'ratio' | 'totalItems' | 'completedItems'>) => void) {
  const cues = sampleCues(target);
  const source = cues.map(c => ({ ...c, targetText: '' }));
  await pause(500, signal);
  for (const step of ['transcribe', 'translate'] as const) {
    const ms = step === 'transcribe' ? 200 : 235;
    for (let done = 0; done <= cues.length; done++) {
      if (done) await pause(dub ? ms : ms + 125, signal);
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
    const nextStartSec = cues[i + 1]?.startSec ?? 10.75;
    // Let the recording use the silence before the next sentence, keeping subtitle timing intact.
    const take = await fit({ cue: { ...cue, endSec: nextStartSec - .04 }, nextStartSec,
      text: cue.targetText, wav: wavs[i]! });
    await pause(240, signal);
    publish(take, i + 1);
  }
}
