import type { CreatorTtsVoice } from '@opencreator/protocol';
import { Check, ChevronDown, LoaderCircle, Play, Search, Square, Star } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import AppSelect from '../../components/forms/Select.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { TranslationSession } from './translation-session.js';
import './web-voice-dropdown.css';

type Props = { session: TranslationSession };

function voiceGender(value = '') {
  if (/^(female|女|女性|女声)$/i.test(value.trim())) return 'female';
  if (/^(male|男|男性|男声)$/i.test(value.trim())) return 'male';
  if (/^(neutral|中性)$/i.test(value.trim())) return 'neutral';
  return '';
}

export function SpeechModel({ session }: Props) {
  const l = useLocalizedCopy();
  return <AppSelect aria-label={l('语音模型', 'Speech model')} disabled={!!session.step || session.refitting} value={session.selectedVoice.voiceModel}
    onValueChange={value => session.change({ voiceModel: value === 'tts-1' ? 'tts-1' : 'grok-tts', voiceId: '' })}>
    <option value="grok-tts">Grok TTS</option><option value="tts-1">TTS-1</option>
  </AppSelect>;
}

function useVoicePreview(session: TranslationSession) {
  const [preview, setPreview] = useState<{ id: string; loading: boolean }>();
  const [failed, setFailed] = useState(false);
  const active = useRef<AbortController>();
  const stop = useCallback(() => {
    active.current?.abort();
    active.current = undefined;
    setPreview(undefined);
    setFailed(false);
  }, []);
  useEffect(() => () => active.current?.abort(), []);

  async function toggle(id: string, language: string) {
    stop();
    if (preview?.id === id) return;
    const controller = active.current = new AbortController();
    const { signal } = controller;
    setPreview({ id, loading: true });
    const fail = () => {
      if (signal.aborted) return;
      stop();
      setFailed(true);
    };
    try {
      const response = await session.adapters.ttsPreview.previewTtsVoice({
        provider: 'openai', model: session.selectedVoice.voiceModel, voiceId: id, language
      }, signal);
      if (!response.ok) throw new Error('voice_preview_failed');
      const blob = await response.blob();
      if (signal.aborted) return;
      const audio = new Audio();
      const url = URL.createObjectURL(blob);
      signal.addEventListener('abort', () => {
        audio.onended = audio.onerror = null;
        audio.pause();
        audio.removeAttribute('src');
        URL.revokeObjectURL(url);
      }, { once: true });
      audio.onended = stop;
      audio.onerror = fail;
      audio.src = url;
      await audio.play();
      if (!signal.aborted) setPreview({ id, loading: false });
    } catch { fail(); }
  }
  return { preview, failed, toggle, stop };
}

export function WebVoiceDropdown({ session }: Props) {
  return useVoicePicker(session, true).dropdown;
}

// Keep the selected voice and its catalog available while the settings portal is closed.
export function useVoicePicker(session: TranslationSession, enabled: boolean) {
  const { voiceId, voiceModel } = session.selectedVoice;
  const target = session.project.targetLanguage.replace(/^zh_.*/, 'zh');
  const [catalog, setCatalog] = useState<{ model: string; voices: CreatorTtsVoice[] }>();
  const [retry, setRetry] = useState(0);
  const disabled = !enabled || !!session.step || session.refitting;
  useEffect(() => {
    if (disabled) return;
    let active = true;
    void session.adapters.ttsPreview.getTtsVoices('openai', voiceModel).then(({ voices }) => {
      if (!active) return;
      setCatalog({ model: voiceModel, voices });
      if (session.step || session.selectedVoice.voiceId || session.selectedVoice.voiceModel !== voiceModel) return;
      const voice = voices.find(v => v.previewLanguages?.includes(target)) ?? voices.find(v => v.recommended) ?? voices[0];
      if (voice) session.change({ voiceId: voice.id });
      else if (voiceModel === 'grok-tts') session.change({ voiceModel: 'tts-1' });
    }).catch(() => { if (active) setCatalog({ model: voiceModel, voices: [] }); });
    return () => { active = false; };
  }, [session, disabled, target, voiceModel, retry]);
  const voices = catalog?.model === voiceModel ? catalog.voices : undefined;
  return {
    name: voices?.find(voice => voice.id === voiceId)?.name || voiceId,
    dropdown: <VoiceDropdown key={`${voiceModel}:${session.project.targetLanguage}`} session={session} voices={voices}
      reload={() => { setCatalog(undefined); setRetry(value => value + 1); }} />
  };
}

function VoiceDropdown({ session, voices, reload }: Props & { voices?: CreatorTtsVoice[]; reload(): void }) {
  const l = useLocalizedCopy();
  const { language } = useAppLanguage();
  const { voiceId } = session.selectedVoice;
  const { targetLanguage } = session.project;
  const target = targetLanguage.replace(/^zh_.*/, 'zh');
  const disabled = !!session.step || session.refitting;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [gender, setGender] = useState('');
  const [override, setOverride] = useState('');
  const { preview, failed, toggle, stop } = useVoicePreview(session);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const close = useCallback((restore = false) => {
    stop();
    setOpen(false);
    setQuery('');
    setGender('');
    if (restore) trigger.current?.focus({ preventScroll: true });
  }, [stop]);

  useEffect(() => { if (disabled) close(); }, [disabled, close]);

  useLayoutEffect(() => {
    const panel = menu.current;
    const field = anchor.current;
    if (!open || !panel || !field) return;
    const viewport = window.visualViewport;
    const place = () => {
      const rect = field.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const right = left + (viewport?.width ?? innerWidth) - 16;
      const bottom = top + (viewport?.height ?? innerHeight) - 16;
      const below = bottom - rect.bottom - 6;
      const above = rect.top - top - 6;
      const flip = below < 240 && above > below;
      const width = Math.min(Math.max(420, rect.width), 480, right - left);
      Object.assign(panel.style, {
        width: `${width}px`, left: `${Math.max(left, Math.min(rect.left, right - width))}px`,
        top: `${flip ? rect.top - 6 : rect.bottom + 6}px`, transform: flip ? 'translateY(-100%)' : '',
        maxHeight: `${Math.min(364, flip ? above : below)}px`
      });
    };
    const outside = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.app-select-menu')) return;
      if (!panel.contains(event.target as Node) && !field.contains(event.target as Node)) close();
    };
    place();
    search.current?.focus({ preventScroll: true });
    panel.querySelector('.wt-voice-choice[aria-pressed=true]')?.scrollIntoView?.({ block: 'nearest' });
    const events = new AbortController();
    const { signal } = events;
    document.addEventListener('pointerdown', outside, { signal });
    document.addEventListener('focusin', outside, { signal });
    window.addEventListener('resize', place, { signal });
    window.addEventListener('scroll', place, { capture: true, signal });
    viewport?.addEventListener('resize', place, { signal });
    viewport?.addEventListener('scroll', place, { signal });
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
    observer?.observe(field);
    return () => { events.abort(); observer?.disconnect(); };
  }, [open, close]);

  const names = new Intl.DisplayNames([language], { type: 'language' });
  const languageName = (code: string) => names.of(code) ?? code;
  const codes = [...new Set(voices?.flatMap(v => v.previewLanguages ?? []))];
  const preferred = override || target;
  const labels = { '': l('全部', 'All'), male: l('男声', 'Male'), female: l('女声', 'Female'), neutral: l('中性', 'Neutral') };
  const genders = new Set(voices?.map(v => voiceGender(v.gender)).filter(Boolean));
  function badge(voice: CreatorTtsVoice) {
    const value = voiceGender(voice.gender);
    return value && <span className="wt-voice-gender" data-gender={value}>{labels[value]}</span>;
  }
  function detail(voice: CreatorTtsVoice, summary = false) {
    const base = language.split('-')[0]!;
    for (const key of [language, base, 'en', 'zh']) {
      const description = voice.description?.[key]?.trim();
      const traits = voice.traits?.[key]?.slice(0, summary ? 2 : 3).join(' · ');
      const uses = voice.useCases?.[key]?.slice(0, 2);
      if (summary && traits) return traits;
      if (description) return description;
      if (traits || uses?.length) return [traits, uses?.length && l(`适合${uses.join('/')}`, `For ${uses.join(', ')}`)]
        .filter(Boolean).join(' · ');
    }
    return voice.scenario ?? '';
  }
  const selected = voices?.find(v => v.id === voiceId);
  const keyword = query.trim().toLowerCase();
  const filtered = voices?.filter(v => {
    const value = voiceGender(v.gender);
    if (gender && gender !== value) return false;
    if (!keyword) return true;
    const match = voiceGender(keyword);
    if (match) return match === value;
    return [v.id, v.name, v.scenario, ...Object.values(v.traits ?? {}).flat(),
      ...Object.values(v.useCases ?? {}).flat(), ...Object.values(v.description ?? {})]
      .some(item => item?.toLowerCase().includes(keyword));
  }) ?? [];
  function choose(voice: CreatorTtsVoice) {
    close(true);
    if (voice.id !== voiceId) session.change({ voiceId: voice.id });
  }
  function keyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Enter' && event.target === search.current && filtered[0]) {
      event.preventDefault();
      choose(filtered[0]);
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!open) return setOpen(true);
    const rows = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('.wt-voice-choice') ?? []);
    if (!rows.length) return;
    const current = rows.indexOf(event.target as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? current + 1 : current <= 0 ? rows.length - 1 : current - 1;
    rows[next % rows.length]?.focus();
  }
  function previewButton(voice: CreatorTtsVoice) {
    const available = voice.previewLanguages ?? [];
    const code = available.includes(preferred) ? preferred : available.includes(target) ? target : available[0];
    const active = preview?.id === voice.id;
    const Icon = active ? preview.loading ? LoaderCircle : Square : Play;
    const label = !code ? l('暂无试听样音', 'No preview available') : active
      ? l(`停止试听 ${voice.name}`, `Stop preview of ${voice.name}`)
      : l(`免费试听 ${voice.name}（${languageName(code)}）`, `Preview ${voice.name} for free (${languageName(code)})`);
    return <button type="button" className="wt-voice-play" aria-label={label} title={label}
      aria-busy={active && preview.loading} data-active={active} disabled={disabled || !code}
      onClick={() => code && void toggle(voice.id, code)}>
      <Icon size={14} aria-hidden="true" />
    </button>;
  }
  const error = failed && <small role="alert">{l('试听失败，请重试。', 'Preview failed. Please try again.')}</small>;
  const label = l('音色', 'Voice');
  return <div className="wt-voice-dropdown" onKeyDown={keyDown}>
    <div className="wt-voice-field" ref={anchor}>
      <button type="button" ref={trigger} className="wt-voice-trigger" disabled={disabled || !voices?.length}
        aria-label={`${label} · ${selected?.name ?? voiceId}`} aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => open ? close() : setOpen(true)}>
        <strong>{selected?.name || voiceId || (voices ? l('暂无可用音色', 'No voices available') : l('加载音色中', 'Loading voices'))}</strong>
        {selected && <>{badge(selected)}<small>{detail(selected, true)}</small></>}<ChevronDown size={15} />
      </button>
      {selected && previewButton(selected)}
    </div>
    {voices?.length === 0 && <button type="button" className="wt-button" onClick={reload}>{l('重新加载音色', 'Reload voices')}</button>}
    {!open && error}
    {open && createPortal(<div className="wt-voice-menu" id={id} role="group" aria-label={l('选择音色', 'Choose a voice')} ref={menu}>
      <div className="wt-voice-search"><Search size={15} />
        <input type="search" ref={search} placeholder={l('搜索音色', 'Search voices')} aria-label={l('搜索音色', 'Search voices')}
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="wt-voice-filters">
        {!!genders.size && <div className="wt-voice-genders" role="group" aria-label={l('性别', 'Gender')}>
          {(['', 'male', 'female', 'neutral'] as const).map(value => (!value || genders.has(value)) &&
            <button key={value} type="button" aria-pressed={gender === value}
              onClick={() => { stop(); setGender(value); }}>{labels[value]}</button>)}
        </div>}
        {!!codes.length && <AppSelect aria-label={l('试听语言', 'Preview language')} value={override}
          onValueChange={value => { stop(); setOverride(value); }}>
          <option value="">{l('自动', 'Auto')} · {languageName(codes.includes(target) ? target : codes[0]!)}</option>
          {codes.map(code => <option key={code} value={code}>{languageName(code)}</option>)}
        </AppSelect>}
      </div>
      <ul>
        {filtered.map(voice => <li key={voice.id} data-playing={preview?.id === voice.id}>
          <button type="button" className="wt-voice-choice" aria-pressed={voice.id === voiceId} onClick={() => choose(voice)}>
            <span className="wt-voice-title">
              <strong>{voice.name}</strong>{badge(voice)}
              {voice.recommended && <Star size={13} fill="currentColor" aria-label={l('推荐', 'Recommended')} />}
              {voice.id === voiceId && <Check size={15} />}
            </span>
            <small>{detail(voice)}</small>
          </button>
          {previewButton(voice)}
        </li>)}
        {!filtered.length && <li>{l('没有匹配的音色', 'No matching voices')}</li>}
      </ul>
      {error}
    </div>, document.body)}
  </div>;
}
