import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GatewayAccountState } from '@opencreator/protocol';
import { Download, History, Image, Video } from 'lucide-react';
import { publicAssetUrl } from '../app/public-asset-url.js';
import type { DashboardGenerationMode } from '../features/dashboard/DashboardGenerationComposer.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';
import type { WebAdapters } from './adapters/web-adapters.js';
import WebGenerationWorkspace from './workspaces/WebGenerationWorkspace.js';
import WebVideoTranslationWorkspace from './workspaces/WebVideoTranslationWorkspace.js';
import { openingLine } from './workspaces/sample-preview.js';
import './styles/WebDashboardHome.css';

type Tab = 'translation' | 'image' | 'video';
type Generation = Exclude<Tab, 'translation'>;
export default function WebDashboardHome(props: {
  adapters: WebAdapters;
  account?: GatewayAccountState;
  preferences: ReactNode;
  jobId?: string;
  shortcut?: DashboardGenerationMode;
  onStateChange(state: GatewayAccountState): void;
  onModeChange(mode: DashboardGenerationMode): void;
  onHistory(): void;
  onBack(): void;
  onJobCreated(id: string): void;
  onGenerated(tool: 'image-generation' | 'video-generation', id: string): void;
}) {
  const l = useLocalizedCopy();
  const [tab, setTab] = useState<Tab>('translation');
  const [drafts, setDrafts] = useState<Partial<Record<Generation, { prompt?: string; revision: number }>>>({});
  const [sampleSlot, setSampleSlot] = useState<HTMLDivElement | null>(null);
  const composer = useRef<HTMLElement>(null);
  const name = props.account?.authState === 'signed_in' && props.account.account?.email.split('@')[0];
  useEffect(() => {
    if (props.shortcut) setTab('translation');
  }, [props.shortcut]);
  useEffect(() => { props.onModeChange(tab); }, [tab, props.onModeChange]);
  const items = [
    { key: 'translation', label: l('视频翻译', 'Video Translation'),
      alt: l('从轨道上看到的地球日出', 'Sunrise over Earth from orbit'),
      caption: 'Orbital Dawn',
      detail: l('10 秒 · 19 种语言 · Orion 旁白', '10s · 19 languages · Orion voice') },
    { key: 'image', label: l('图像生成', 'Image Generation'),
      alt: l('太空城的全景插画', 'Illustrated panorama of a space colony'),
      caption: l('用文字或参考图创作', 'Start with text or a reference'),
      detail: 'GPT Image, Seedream, Nano Banana',
      prompt: l('复古未来主义插画，一家人站在观景窗前，望向环形太空城里向上弯曲的山谷、河流和小镇。温暖的午后阳光，细腻胶片颗粒，宽银幕构图。',
        'A retrofuturist illustration of a family at a panoramic window overlooking the valley, river and towns curving into the sky inside a rotating space colony. Warm afternoon light, fine film grain, widescreen composition.') },
    { key: 'video', label: l('视频生成', 'Video Generation'),
      alt: l('穿过城市街道的轮滑者', 'A skater on a city street'),
      caption: l('将文字或首帧图变成短片', 'Animate a prompt or a still'),
      detail: 'Veo 3.1, Grok, Seedance',
      prompt: l('低机位跟拍一名轮滑者穿过清晨的城市街道，在出租车与公交车之间灵活转弯，阳光掠过玻璃幕墙，电影感长镜头。',
        'A low tracking shot follows a roller skater carving between taxis and buses on a city street at sunrise. Sunlight sweeps across glass towers in one continuous cinematic take.') }
  ] as const;
  const active = items.find(item => item.key === tab)!;
  function select(key: Tab, prompt?: string) {
    if (key !== 'translation') {
      const panel = composer.current?.querySelector(`[data-tool="${key}"]`);
      if (prompt && (panel?.querySelector('textarea')?.value.trim() || panel?.querySelector('[data-loaded=true]')) &&
          !window.confirm(l('用示例替换当前草稿？', 'Replace your current draft with this example?'))) return;
      if (prompt || !drafts[key]) setDrafts({ ...drafts, [key]: { prompt, revision: (drafts[key]?.revision ?? 0) + 1 } });
    }
    setTab(key);
    if (prompt) composer.current?.querySelector<HTMLButtonElement>(`[data-tab="${key}"]`)?.focus();
  }
  function focusTab(key: Tab) {
    select(key);
    composer.current?.querySelector<HTMLButtonElement>(`[data-tab="${key}"]`)?.focus();
  }
  return <div className="web-home">
    <div className="web-home-inner ts-directory">
      <header className="web-home-heading">
        <h1 className="ts-title">{name ? l(`欢迎回来，${name}`, `Welcome back, ${name}`) : 'OpenCreator Web Studio'}</h1>
        <div className="web-home-actions">
          <button type="button" onClick={props.onHistory}><History size={16} />{l('生成记录', 'History')}</button>
          <a href={l('/zh/#download', '/#download')} target="_blank" rel="noopener noreferrer"
            onClick={props.adapters.telemetry.trackDesktopDownload}><Download size={16} />{l('下载桌面端', 'Download desktop app')}</a>
        </div>
      </header>
      <section ref={composer} className="web-home-composer" aria-label={l('快速生成', 'Quick generation')}>
        <div className="web-home-toolbar" role="tablist" aria-label={l('创作工具', 'Creation tools')}>
          {items.map(({ key, label }, i) => <button key={key} role="tab" type="button" data-tab={key}
            aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => select(key)}
            onKeyDown={event => {
              const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: items.length - 1 }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              focusTab(items[(next + items.length) % items.length]!.key);
            }}>{label}</button>)}
        </div>
        <div hidden={tab !== 'translation'}>
          <WebVideoTranslationWorkspace adapters={props.adapters} embeddedTabs={<></>} jobId={props.jobId}
            sampleSlot={sampleSlot} preferences={props.preferences}
            initialDubbing={props.shortcut === 'voiceover' ? true : props.shortcut === 'translation-subtitles' ? false : undefined}
            onBack={props.onBack} onJobCreated={props.onJobCreated} />
        </div>
        {(['image', 'video'] as const).map(key => {
          const draft = drafts[key];
          if (!draft) return null;
          const tool = `${key}-generation` as const;
          return <div key={key} data-tool={key} hidden={tab !== key}>
            <WebGenerationWorkspace key={draft.revision} adapters={props.adapters} tool={tool} tabs={<></>}
              initialPrompt={draft.prompt} state={props.account} onStateChange={props.onStateChange}
              onBack={props.onBack} onGenerated={id => props.onGenerated(tool, id)} />
          </div>;
        })}
      </section>
      <aside className="web-specimen" aria-label={l('样片', 'Sample')}>
        <div className="web-film">
          <img key={tab} alt={active.alt} src={publicAssetUrl(`/dashboard/templates/${tab === 'translation'
            ? 'orbital-dawn-poster' : `web-card-${tab}-v1`}.webp`)} />
          {tab === 'translation' && <>
            <span className="web-sample-badge">{l('0 积分 · 免费', '0 credits · Free')}</span>
            <div className="web-caption">
              <strong lang={l('zh-CN', 'es')}>{l(openingLine.zh_cn, openingLine.es)}</strong>
              <span lang="en">{openingLine.en}</span>
            </div>
          </>}
        </div>
        <div className="web-monitor-controls">
          <div><h2>{active.caption}</h2><span>{active.detail}</span></div>
          {active.key === 'translation' ? <div className="web-specimen-actions" ref={setSampleSlot} /> :
            <div className="web-specimen-actions">
              <button type="button" onClick={() => select(active.key, active.prompt)}>{l('载入示例提示词', 'Load sample prompt')}</button>
            </div>}
        </div>
      </aside>
      <div className="web-quick-start">
        {items.map(item => item.key !== 'translation' && <section key={item.key} aria-labelledby={`quick-${item.key}`}>
          <img className="web-quick-thumb" alt={item.alt}
            src={publicAssetUrl(`/dashboard/templates/web-card-${item.key}-v1.webp`)} />
          <div className="web-quick-body">
            <header>
              <h2 id={`quick-${item.key}`}>{item.key === 'image' ? <Image size={16} /> : <Video size={16} />}
                {l(`${item.label}快速起稿`, `Quick start: ${item.label}`)}</h2>
              <span>{item.detail}</span>
            </header>
            <p>{item.prompt}</p>
            <button type="button" onClick={() => select(item.key, item.prompt)}>{l('载入提示词', 'Load prompt')}</button>
          </div>
        </section>)}
      </div>
    </div>
  </div>;
}
