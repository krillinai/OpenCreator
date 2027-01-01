import { ArrowUpRight, Clapperboard, Download, History, Image, Languages } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { GatewayAccountState } from '@opencreator/protocol';
import { publicAssetUrl } from '../app/public-asset-url.js';
import type { DashboardGenerationMode } from '../features/dashboard/DashboardGenerationComposer.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';
import type { WebAdapters } from './adapters/web-adapters.js';
import { WebLanguageToggle } from './WebLanguageToggle.js';
import WebGenerationWorkspace from './workspaces/WebGenerationWorkspace.js';
import WebVideoTranslationWorkspace from './workspaces/WebVideoTranslationWorkspace.js';
import './styles/WebDashboardHome.css';

type Tab = 'translation' | 'image' | 'video';
type Generation = Exclude<Tab, 'translation'>;
export default function WebDashboardHome(props: {
  adapters: WebAdapters;
  account?: GatewayAccountState;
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
  const [sample, setSample] = useState(false);
  const composer = useRef<HTMLElement>(null);
  const name = props.account?.authState === 'signed_in' && props.account.account?.email.split('@')[0];
  useEffect(() => {
    if (props.shortcut) setTab('translation');
  }, [props.shortcut]);
  useEffect(() => { props.onModeChange(tab); }, [tab, props.onModeChange]);
  const items = [
    { key: 'translation', Icon: Languages, label: l('视频翻译', 'Video Translation'),
      title: l('视频翻译与配音', 'Video translation & dubbing'),
      detail: l('19 种语言 · Grok TTS 配音 · 硬字幕导出', '19 languages · Grok TTS · Burned-in subtitles') },
    { key: 'image', Icon: Image, label: l('图像生成', 'Image Generation'),
      title: l('图像生成', 'Image generation'), detail: 'GPT Images · Seedream · Nano Banana',
      prompt: l('复古未来主义插画，一家人站在观景窗前，望向环形太空城里向上弯曲的山谷、河流和小镇。温暖的午后阳光，细腻胶片颗粒，宽银幕构图。',
        'A retrofuturist illustration of a family at a panoramic window overlooking the valley, river and towns curving into the sky inside a rotating space colony. Warm afternoon light, fine film grain, widescreen composition.') },
    { key: 'video', Icon: Clapperboard, label: l('视频生成', 'Video Generation'),
      title: l('视频生成', 'Video generation'), detail: 'Veo 3.1 · Grok · Seedance',
      prompt: l('低机位跟拍一名轮滑者穿过清晨的城市街道，在出租车与公交车之间灵活转弯，阳光掠过玻璃幕墙，电影感长镜头。',
        'A low tracking shot follows a roller skater carving between taxis and buses on a city street at sunrise. Sunlight sweeps across glass towers in one continuous cinematic take.') }
  ] as const;
  function select(key: Tab, prompt?: string) {
    if (key !== 'translation') {
      const panel = composer.current?.querySelector(`[data-tool="${key}"]`);
      if (prompt && (panel?.querySelector('textarea')?.value.trim() || panel?.querySelector('[data-loaded=true]')) &&
          !window.confirm(l('用示例替换当前草稿？', 'Replace your current draft with this example?'))) return;
      if (prompt || !drafts[key]) setDrafts({ ...drafts, [key]: { prompt, revision: (drafts[key]?.revision ?? 0) + 1 } });
    }
    setTab(key);
  }
  return <div className="web-home">
    <div className="web-home-inner">
      <header className="web-home-heading">
        <h1>{name ? l(`欢迎回来，${name}`, `Welcome back, ${name}`) : 'OpenCreator Web Studio'}</h1>
        <div className="web-home-actions">
          <WebLanguageToggle />
          <a href={l('/zh/#download', '/#download')} target="_blank" rel="noopener noreferrer"
            onClick={props.adapters.telemetry.trackDesktopDownload}><Download size={15} />{l('下载桌面端', 'Download desktop app')}</a>
        </div>
      </header>
      <section ref={composer} className="web-home-composer" aria-label={l('快速生成', 'Quick generation')}>
        <div className="web-home-toolbar">
          <div role="tablist" aria-label={l('创作工具', 'Creation tools')}>
            {items.map(({ key, Icon, label }) => <button key={key} role="tab" type="button" aria-selected={tab === key}
              onClick={() => select(key)}><Icon size={17} />{label}</button>)}
          </div>
          <button type="button" onClick={props.onHistory}><History size={15} />{l('生成记录', 'History')}</button>
        </div>
        <div hidden={tab !== 'translation'}>
          <WebVideoTranslationWorkspace adapters={props.adapters} embeddedTabs={<></>} jobId={props.jobId}
            sampleRequest={sample} onSampleHandled={() => setSample(false)}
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
      <section className="web-home-examples" aria-label={l('快速开始', 'Quick start')}>
        <h2>{l('快速开始', 'Quick start')}</h2>
        {items.map(item => <button type="button" key={item.key} onClick={() => {
          if (item.key === 'translation') { select('translation'); setSample(true); }
          else select(item.key, item.prompt);
          composer.current?.scrollIntoView?.({ block: 'nearest' });
        }}>
          <img alt="" src={publicAssetUrl(`/dashboard/templates/web-card-${item.key}-v1.webp`)} />
          <strong>{item.title}<ArrowUpRight size={16} /></strong><span>{item.detail}</span>
        </button>)}
      </section>
    </div>
  </div>;
}
