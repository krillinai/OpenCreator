import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ChevronUp, Mic2, SlidersHorizontal } from 'lucide-react';
import AppSelect from '../../components/forms/Select.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { budgetClipLimitSec } from '../engine/types.js';
import { languages, sameLanguage } from '../engine/wasm/translation.js';
import type { TranslationSession } from './translation-session.js';
import { SpeechModel, useVoicePicker } from './WebVoiceDropdown.js';

export function useLanguageOptions() {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const names = new Intl.DisplayNames([language], { type: 'language' });
  const label = (code: string) => code === 'zh_cn' ? l('简体中文', 'Simplified Chinese') :
    code === 'zh_tw' ? l('繁體中文', 'Traditional Chinese') : names.of(code);
  return { label, options: languages.map(code => <option key={code} value={code}>{label(code)}</option>) };
}

function Switch({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled?: boolean; onChange(value: boolean): void;
}) {
  return <div className="wt-setting-row">
    <strong>{label}</strong>
    <button type="button" className="video-translation-switch" role="switch" aria-checked={checked}
      aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>
  </div>;
}

function Segments({ label, choices, second, disabled, onChange }: {
  label: string; choices: [string, string]; second: boolean; disabled?: boolean; onChange(second: boolean): void;
}) {
  return <div className="wt-setting-row">
    <span>{label}</span>
    <div className="wt-segments" role="group" aria-label={label}>
      {choices.map((choice, index) => <button type="button" key={choice} disabled={disabled} aria-pressed={second === (index === 1)}
        onClick={() => onChange(index === 1)}>{choice}</button>)}
    </div>
  </div>;
}

export type SettingsView = 'settings' | 'target' | undefined;

export function WebTranslationSettingsPopover({ session, srt, view, setView, checking }: {
  session: TranslationSession; srt: boolean; view: SettingsView; setView(value: SettingsView): void; checking: boolean;
}) {
  const l = useLocalizedCopy();
  const { label, options } = useLanguageOptions();
  const { project } = session;
  const { sourceLanguage, targetLanguage, style, dubbing = false, clipLimitSec } = project;
  const single = sameLanguage(sourceLanguage, targetLanguage);
  const bilingual = !single && session.captionDisplay === 'bilingual';
  const below = style.translationPosition === 'bottom';
  const voice = useVoicePicker(session, dubbing);
  const auto = l('自动检测', 'Auto-detect');
  const title = l('翻译设置', 'Translation settings');
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLLabelElement>(null);
  const open = !!view && !session.step;
  const restoreBilingual = useRef(false);
  useEffect(() => {
    if (single && session.captionDisplay === 'bilingual') {
      restoreBilingual.current = true;
      session.captionDisplay = 'target';
    } else if (!single && restoreBilingual.current) {
      restoreBilingual.current = false;
      session.captionDisplay = 'bilingual';
    }
  }, [single, session]);
  useEffect(() => { if (session.step) setView(undefined); }, [session.step, setView]);

  useLayoutEffect(() => {
    const button = trigger.current;
    const dialog = panel.current;
    if (!open || !button || !dialog) return;
    const viewport = window.visualViewport;
    const place = () => {
      const rect = button.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      const width = viewport?.width ?? window.innerWidth;
      const above = rect.top - top - 12;
      const below = top + (viewport?.height ?? window.innerHeight) - rect.bottom - 12;
      const flip = above > 80 || (below < 320 && above > below);
      const panelWidth = Math.max(0, Math.min(480, width - 16));
      Object.assign(dialog.style, {
        left: `${Math.max(left + 8, Math.min(rect.left, left + width - panelWidth - 8))}px`,
        top: `${flip ? rect.top - 8 : rect.bottom + 8}px`, width: `${panelWidth}px`,
        maxHeight: `${Math.max(0, Math.min(500, flip ? above : below))}px`,
        transform: flip ? 'translateY(-100%)' : ''
      });
    };
    place();
    const events = new AbortController();
    const { signal } = events;
    window.addEventListener('resize', place, { signal });
    window.addEventListener('scroll', place, { capture: true, signal });
    viewport?.addEventListener('resize', place, { signal });
    viewport?.addEventListener('scroll', place, { signal });
    document.addEventListener('pointerdown', event => {
      const node = event.target;
      if (!(node instanceof Element) || node.closest('.app-select-menu, .wt-voice-menu')) return;
      if (!button.contains(node) && !dialog.contains(node)) setView(undefined);
    }, { signal });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented ||
        document.querySelector('.app-select-menu, .wt-voice-menu')) return;
      event.preventDefault();
      setView(undefined);
      button.focus({ preventScroll: true });
    }, { signal });
    return () => events.abort();
  }, [open, setView]);

  useLayoutEffect(() => {
    if (!open) return;
    if (view === 'target') {
      const control = target.current?.control;
      control?.focus({ preventScroll: true });
      if (control?.getAttribute('aria-expanded') === 'false') control.click();
    } else panel.current?.focus({ preventScroll: true });
  }, [open, view]);

  return <div className="image-generation-settings dashboard-translation-settings">
    <button type="button" className="image-generation-settings-trigger" ref={trigger} disabled={!!session.step}
      aria-label={title} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setView(open ? undefined : 'settings')}>
      <span className="image-generation-settings-summary">
        <span aria-hidden><SlidersHorizontal size={14} strokeWidth={1.7} /></span>
        <span>{sourceLanguage ? label(sourceLanguage) : auto} → {label(targetLanguage)}</span>
        <span>{single ? l('单语字幕', 'Single language') : !bilingual ? l('仅译文', 'Target only')
          : below ? l('双语 · 译文在下', 'Bilingual · Bottom') : l('双语 · 译文在上', 'Bilingual · Top')}</span>
        <span>{dubbing ? `${l('AI 配音', 'AI dubbing')} · ${voice.name || l('自动', 'Auto')}` : l('仅字幕', 'Subtitles only')}</span>
        {!srt && <span>{clipLimitSec ? l('前 180 秒', 'First 180s') : l('全片', 'Full length')}</span>}
      </span>
      <ChevronUp size={14} className={open ? 'is-open' : undefined} aria-hidden />
    </button>
    {open && createPortal(<div id={id} ref={panel} role="dialog" aria-label={title} tabIndex={-1}
      className="image-generation-settings-panel dashboard-translation-settings-panel wt-settings-panel">
      <div className="dashboard-translation-settings-sections">
        <div className="wt-language-pair">
          <label>{l('源语言', 'Source language')}
            <AppSelect aria-label={l('源语言', 'Source language')} value={sourceLanguage ?? ''}
              onValueChange={value => session.change({ sourceLanguage: value || undefined })}>
              <option value="">{auto}</option>{options}
            </AppSelect>
          </label>
          <ArrowRight size={16} aria-hidden />
          <label ref={target}>{l('翻译为', 'Translate to')}
            <AppSelect aria-label={l('目标语言', 'Target language')} value={targetLanguage}
              onValueChange={targetLanguage => session.change({ targetLanguage })}>{options}</AppSelect>
          </label>
        </div>
        <section>
          <Switch label={l('双语字幕', 'Bilingual subtitles')} checked={bilingual} disabled={single}
            onChange={enabled => { session.captionDisplay = enabled ? 'bilingual' : 'target'; }} />
          {bilingual && <Segments label={l('译文位置', 'Translation position')} choices={[l('在上', 'Above'), l('在下', 'Below')]}
            second={below} onChange={bottom => session.change({ style: { ...style, translationPosition: bottom ? 'bottom' : 'top' } })} />}
        </section>
        <section>
          <Switch label={l('AI 配音', 'AI dubbing')} checked={dubbing} onChange={dubbing => session.change({ dubbing })} />
          {dubbing && <div className="wt-voice-grid">
            <div className="wt-voice-header">
              <strong><Mic2 size={14} />{l('配音设置', 'Dubbing settings')}</strong>
              <SpeechModel session={session} />
              <small>{l('免费试听', 'Free preview')}</small>
            </div>
            {voice.dropdown}
            <label><input type="checkbox" checked={session.autoDub}
              onChange={event => { session.autoDub = event.target.checked; session.render(); }} />
              {l('翻译完成后自动配音（不暂停）', 'Dub automatically after translation')}</label>
          </div>}
        </section>
        {!srt && <Segments label={l('翻译范围', 'Translation range')} disabled={checking} choices={[l('全片', 'Full length'), l('体验前 180 秒', 'First 180 seconds')]}
          second={!!clipLimitSec} onChange={clip => session.change({ clipLimitSec: clip ? budgetClipLimitSec : null })} />}
      </div>
    </div>, document.body)}
  </div>;
}
