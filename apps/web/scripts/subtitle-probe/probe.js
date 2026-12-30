import { alignTranscript, runSubtitlePipeline, supportedLanguages } from '../../src/web/engine/wasm/client.ts';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

// Each numbered observation has a unique anchor and an independent simplified reference.
const observations = [
  ['面對同樣的爛攤子別急躁', '面对同样的烂摊子别急躁'],
  ['遇事卻不慌不忙穩住心態', '遇事却不慌不忙稳住心态'],
  ['想要游刃有餘就先做準備', '想要游刃有余就先做准备'],
  ['天賦高也要學會觀察別人', '天赋高也要学会观察别人'],
  ['認真學習這33條經驗吧', '认真学习这33条经验吧'],
  ['尊重彼此的人際邊界很難', '尊重彼此的人际边界很难'],
  ['今天繼續學習心態篇內容', '今天继续学习心态篇内容'],
  ['試著慢慢卸下內心負擔吧', '试着慢慢卸下内心负担吧'],
];
function fixture(column) {
  return Array.from({ length: 131 }, (_, i) =>
    `第${String(i + 1).padStart(3, '0')}${column ? '课' : '課'}${observations[i % observations.length][column]}`
  ).join('') + (column ? '第132课明天继续练习' : '第132課明天繼續練習');
}

function request(text, origin, target, missing = false) {
  const tokens = Array.from(text, (char, i) => {
    const start = i * 0.15;
    // Resume at a unique character so the greedy matcher sees a >24 rune gap.
    const zero = missing && ((i >= 55 && i < 85) || (i >= 100 && i < 100 + 223 * 9 && (i - 100) % 9 === 0));
    return { text: char, start, end: zero ? start : start + 0.14 };
  });
  const words = tokens.filter(word => word.end > word.start && word.text.trim());
  return { origin, target, duration: tokens.length * 0.15, transcript: { text, words } };
}

const sample = request(fixture(0), 'zh_cn', 'en', true);
const expected = fixture(1);
const errors = [];
document.addEventListener('securitypolicyviolation', event => errors.push(event.violatedDirective));

function mock(counts, translation) {
  return async (prompt, tokens) => {
    check(tokens > 0 && tokens <= 4096, `budget ${tokens}`);
    if (prompt.startsWith('Task split_long_sentence')) {
      counts.split++;
      const { searchable_text: text } = JSON.parse(prompt.split('\n').at(-1));
      const pos = text.indexOf('第', Math.floor(text.length / 2));
      check(pos > 8, 'missing split anchor');
      return JSON.stringify({ before: text.slice(pos - 12, pos), after: text.slice(pos, pos + 12) });
    }
    if (prompt.startsWith('Task source_sentence_boundaries')) {
      counts.group++;
      const { text } = JSON.parse(prompt.split('\n').at(-1));
      const boundaries = [...text.matchAll(/第\d{3}課/g)].slice(2).filter((_, i) => i % 2 === 0)
        .map(({ index }) => ({ end: text.slice(index - 16, index), next: text.slice(index, index + 12) }));
      return JSON.stringify({ boundaries });
    }
    const input = JSON.parse(prompt.split('Input JSON:\n').at(-1).split('\n')[0]);
    counts.paired++;
    if (!translation) check(input.max_source_characters === 16 && input.max_target_characters === 36, 'portrait limits');
    return JSON.stringify({ sentences: input.sentences.map(({ sentence_id, text }) => ({
      sentence_id,
      segments: text.split(/(?=第\d{3}課)/u).map(source => ({
        source, target: translation ?? `Consider lesson ${source.slice(1, 4)} carefully.`,
      })),
    })) });
  };
}

async function round() {
  check(sample.transcript.text.length === 2107 && sample.transcript.words.length === 1854, 'fixture sizes');
  let metrics;
  const counts = { split: 0, group: 0, paired: 0 };
  const events = [];
  const cues = await runSubtitlePipeline(sample, {
    chat: mock(counts), onProgress: (...args) => events.push(args), onFinish: data => { metrics = data; },
  });
  const source = cues.map(cue => cue.source).join('');
  check(source === expected, `simplification or coverage at ${[...expected].findIndex((c, i) => c !== source[i])}`);
  check(cues.every((cue, i) => cue.startMs >= (cues[i - 1]?.endMs ?? 0) && cue.endMs > cue.startMs), 'timeline');
  check(cues.every(cue => !/[的地得]$/u.test(cue.source) && cue.source.length <= 18 && cue.target.length <= 40), 'layout');
  check(counts.split && counts.group && counts.paired && events.some(([stage]) => stage === 'translate'), 'pipeline stages');
  check(metrics.pending === 0 && metrics.pendingClients === 0, 'retained handlers');
  return { metrics, counts, progress: events.length, cues: cues.length, preserved: source.length,
    sourceMax: Math.max(...cues.map(cue => cue.source.length)), targetMax: Math.max(...cues.map(cue => cue.target.length)) };
}

async function additional() {
  const languages = await supportedLanguages();
  const words = await alignTranscript(sample);
  check(words.length === 2107 && words.map(word => word.Text).join('') === sample.transcript.text, `LCS ${words.length}`);
  const samples = [
    ['ja', '今日は晴れです', 'en', 'It is sunny today.'],
    ['th', 'วันนี้อากาศดี เราไปกัน', 'en', 'Nice weather. Let us go.'],
    ['ar', 'أهلا بكم في الدرس', 'en', 'Welcome to the lesson.'],
    ['en', 'Dr. Lin used 3.3, i.e. the rate', 'zh_cn', '林博士用了三點三的比率'],
  ];
  const multilingual = [];
  for (const [origin, text, target, translation] of samples) {
    const result = await runSubtitlePipeline(request(text, origin, target), {
      chat: mock({ paired: 0 }, translation),
    });
    check(result.length === 1 && result[0].source === text && result[0].target === (target === 'zh_cn' ? '林博士用了三点三的比率' : translation), `sample ${origin}: ${JSON.stringify(result)}`);
    multilingual.push(result[0]);
  }
  check(languages.find(language => language.Code === 'ar')?.Direction === 'rtl', 'RTL metadata');
  let metrics, aborted = false, active = 0;
  const controller = new AbortController();
  try {
    await runSubtitlePipeline(sample, {
      signal: controller.signal,
      onFinish: data => { metrics = data; },
      chat: (_, __, signal) => new Promise((_, reject) => {
        active++;
        signal.addEventListener('abort', () => { active--; reject(signal.reason); }, { once: true });
        setTimeout(() => controller.abort(), 20);
      }),
    });
  } catch (error) {
    aborted = error.name === 'AbortError';
  }
  check(aborted && !active && !metrics.pending && !metrics.pendingClients, 'cancellation');
  check(!crossOriginIsolated && !errors.length, 'isolation or CSP');
  return { languages: languages.length, aligned: words.length, multilingual, aborted, active, metrics, errors };
}

window.probe = { round, additional };
