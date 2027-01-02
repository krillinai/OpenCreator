import { useState } from 'react';
import { BookmarkPlus, Check, Circle, Palette, Pencil, RotateCcw, X } from 'lucide-react';
import AppSelect from '../../components/forms/Select.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { applySubtitlePreset, defaultPosition, normalizeSubtitleStyle, subtitlePresets, subtitleSizes,
  subtitleStyleThumbnailCss, type NormalizedStyle } from '../engine/subtitle/subtitle-presets.js';
import { maxSavedStyles, readStyles, writeStyles, type SavedStyle } from './studio-preferences.js';
import { StudioSlider } from './WebVideoTransportBar.js';
import type { TranslationSession } from './translation-session.js';

const colors = ['#ffffff', '#f4d914', '#fef3c7', '#67e8f9', '#fbcfe8', '#101214'];
function Swatches({ label, value, change }: { label: string; value: string; change(value: string): void }) {
  const l = useLocalizedCopy();
  const [open, setOpen] = useState(false);
  return <div className="wt-colors" role="group" aria-label={label}>
    <span>{label}</span>
    <div>{colors.map(color => <button key={color} title={color} aria-label={color}
      aria-pressed={value.toLowerCase() === color}
      onClick={() => { change(color); setOpen(false); }}><Circle size={21} fill={color} stroke="none" /></button>)}
      <button aria-label={l('自定义颜色', 'Custom color')} title={l('自定义颜色', 'Custom color')}
        aria-expanded={open} aria-pressed={!colors.includes(value.toLowerCase())}
        onClick={() => setOpen(!open)}><Palette size={16} /></button>
    </div>
    {open && <label><input type="color" aria-label={l('选择颜色', 'Choose color')} value={value}
      onChange={event => change(event.target.value)} />{value}</label>}
  </div>;
}

function Templates({ style, change }: { style: NormalizedStyle; change(s: NormalizedStyle): void }) {
  const l = useLocalizedCopy();
  const [saved, setSaved] = useState(readStyles);
  const [mine, setMine] = useState(() => saved.some(s => s.id === style.presetId));
  const [editing, setEditing] = useState<{ name: string; id?: string }>();
  const save = l('另存为模版', 'Save as preset');
  function update(items: SavedStyle[]) {
    setSaved(items);
    writeStyles(items);
    setEditing(undefined);
  }
  function confirm() {
    const name = editing?.name.trim();
    if (!editing || !name) return;
    if (editing.id) return update(saved.map(s => s.id === editing.id ? { ...s, name } : s));
    if (saved.length >= maxSavedStyles) return;
    const id = crypto.randomUUID();
    const entry = { id, name, style: { ...style, presetId: id } };
    update([entry, ...saved]);
    setMine(true);
    change(entry.style);
  }
  return <div className="wt-templates">
    <div className="wt-template-toolbar">
      <div className="creator-tool-segmented">
        <button aria-pressed={!mine} onClick={() => { setMine(false); setEditing(undefined); }}>{l('推荐', 'Recommended')}</button>
        <button aria-pressed={mine} onClick={() => { setMine(true); setEditing(undefined); }}>{l('我的样式', 'My styles')}</button>
      </div>
      <button className="wt-icon" aria-label={save} disabled={saved.length >= maxSavedStyles}
        title={saved.length >= maxSavedStyles ? l('最多保存 12 个模版', 'Limit of 12 presets') : save}
        onClick={() => setEditing({ name: l(`样式 ${saved.length + 1}`, `Style ${saved.length + 1}`) })}><BookmarkPlus size={16} /></button>
    </div>
    {editing && <div className="wt-preset-edit">
      <input autoFocus maxLength={24} aria-label={l('模版名称', 'Preset name')} value={editing.name}
        onFocus={e => e.target.select()} onChange={e => setEditing({ ...editing, name: e.target.value })}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') confirm();
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(undefined); }
        }} />
      <button className="wt-icon" disabled={!editing.name.trim()} title={l('保存', 'Save')} onClick={confirm}><Check size={15} /></button>
      <button className="wt-icon" title={l('取消', 'Cancel')} onClick={() => setEditing(undefined)}><X size={15} /></button>
    </div>}
    {mine && !saved.length && <small>{l('暂无已保存的样式', 'No saved styles')}</small>}
    <div className="wt-preset-grid">
      {(mine ? saved : subtitlePresets).map(item => {
        const name = typeof item.name === 'string' ? item.name : l(...item.name);
        return <div key={item.id} className="wt-preset">
          <button className="wt-preset-tile" aria-label={name} title={name} aria-pressed={style.presetId === item.id}
            onClick={() => change(applySubtitlePreset(style, item))}>
            <span style={subtitleStyleThumbnailCss(item.style)} aria-hidden
              data-pill={item.style.backdropMode === 'pill'}
              data-scrim={item.style.backdropMode === 'scrim'}>
              <span>{l('你好，世界', 'Hello world')}</span>
              <span style={{ color: item.style.secondaryColor }}>{l('Hello world', '你好，世界')}</span>
            </span>
            <span>{name}</span>
          </button>
          {mine && <div className="wt-preset-actions">
            <button className="wt-icon" title={l('重命名', 'Rename')} onClick={() => setEditing({ id: item.id, name })}><Pencil size={12} /></button>
            <button className="wt-icon" title={l('删除', 'Delete')} onClick={() => {
              update(saved.filter(s => s.id !== item.id));
              if (style.presetId === item.id) change({ ...style, presetId: undefined });
            }}><X size={13} /></button>
          </div>}
        </div>;
      })}
    </div>
  </div>;
}

function Slider({ label, value, min = 0, max, step, onChange, display = String(value) }: {
  label: string; value: number; min?: number; max: number; step: number; onChange(value: number): void; display?: string;
}) {
  return <div className="wt-style-slider">{label}
    <StudioSlider label={label} min={min} max={max} step={step} value={value} description={display} onChange={onChange} />
    <span>{display}</span>
  </div>;
}

export function WebSubtitleStylePanel({ session }: { session: TranslationSession }) {
  const l = useLocalizedCopy();
  const s = normalizeSubtitleStyle(session.project.style);
  const change = (style: NormalizedStyle) => session.change({ style });
  const patch = (values: Partial<NormalizedStyle>) => change(normalizeSubtitleStyle({ ...s, presetId: undefined, ...values }));
  const bilingual = session.captionDisplay === 'bilingual';
  const reset = l('重置居中', 'Reset position');
  return <div className="wt-style-panel">
    <Templates style={s} change={change} />
    {bilingual && <div className="wt-style-row">{l('译文位置', 'Translation')}
      <div className="creator-tool-segmented">
        <button aria-pressed={s.translationPosition === 'top'} onClick={() => patch({ translationPosition: 'top' })}>{l('译文在上', 'On top')}</button>
        <button aria-pressed={s.translationPosition === 'bottom'} onClick={() => patch({ translationPosition: 'bottom' })}>{l('译文在下', 'Below')}</button>
      </div>
    </div>}
    <section>
      <h3>{l('文字', 'Text')}</h3>
      <div className="wt-fonts">
        <AppSelect aria-label={l('字幕字体', 'Font family')} value={s.fontFamily} onValueChange={value => patch({ fontFamily: value as typeof s.fontFamily })}>
          <option value="system">{l('系统默认', 'System')}</option><option value="sans">{l('无衬线', 'Sans serif')}</option>
          <option value="serif">{l('衬线', 'Serif')}</option><option value="rounded">{l('圆体', 'Rounded')}</option>
        </AppSelect>
        <AppSelect aria-label={l('字重', 'Font weight')} value={s.fontWeight} onValueChange={value => patch({ fontWeight: value as typeof s.fontWeight })}>
          <option value="regular">{l('常规', 'Regular')}</option><option value="medium">{l('中等', 'Medium')}</option>
          <option value="semibold">{l('半粗', 'Semibold')}</option><option value="bold">{l('粗体', 'Bold')}</option>
        </AppSelect>
      </div>
      <div className="creator-tool-segmented wt-size-presets">
        {(['small', 'medium', 'large'] as const).map((size, i) =>
          <button key={size} aria-pressed={s.sizePreset === size} onClick={() => patch({ fontScale: subtitleSizes[size] })}>{['S','M','L'][i]}</button>)}
      </div>
      <Slider label={l('字号', 'Font size')} min={.6} max={1.6} step={.01} value={s.fontScale}
        display={`${Math.round(s.fontScale * 100)}%`} onChange={fontScale => patch({ fontScale })} />
      <Swatches label={bilingual ? l('译文颜色', 'Translation color') : l('字幕颜色', 'Subtitle color')}
        value={s.primaryColor} change={primaryColor => patch({ primaryColor })} />
      {bilingual && <Swatches label={l('原文颜色', 'Source color')} value={s.secondaryColor} change={secondaryColor => patch({ secondaryColor })} />}
    </section>
    <section>
      <div className="wt-style-row"><h3>{l('位置', 'Position')}</h3>
        <button className="wt-reset" title={reset} disabled={s.posX === .5 && s.posY === .93}
          onClick={() => change({ ...s, ...defaultPosition })}><RotateCcw size={12} />{reset}</button></div>
      <Slider label={l('底边距', 'Bottom margin')} min={2} max={95} step={1} value={s.bottomMarginPct}
        display={`${s.bottomMarginPct}%`} onChange={bottomMarginPct => change({ ...s, bottomMarginPct, posY: +(1 - bottomMarginPct / 100).toFixed(4) })} />
      <div className="wt-style-row">{l('水平位置', 'Horizontal position')}<output>{Math.round(s.posX * 100)}%</output></div>
    </section>
    <section>
      <h3>{l('描边与背景', 'Outline and background')}</h3>
      <AppSelect aria-label={l('底框模式', 'Backdrop')} value={s.backdropMode}
        onValueChange={value => patch({ backdropMode: value === 'pill' ? 'pill' : value === 'scrim' ? 'scrim' : 'none' })}>
        <option value="scrim">{l('底部柔暗渐变', 'Soft scrim')}</option>
        <option value="none">{l('无底框', 'No backdrop')}</option><option value="pill">{l('半透明底框', 'Translucent backdrop')}</option>
      </AppSelect>
      <Swatches label={l('描边颜色', 'Outline color')} value={s.outlineColor} change={outlineColor => patch({ outlineColor })} />
      <Slider label={l('描边宽度', 'Outline width')} max={8} step={.5} value={s.outlineWidth} onChange={outlineWidth => patch({ outlineWidth })} />
    </section>
    <section>
      <label className="wt-style-row">{l('字幕阴影', 'Subtitle shadow')}
        <input type="checkbox" checked={s.shadowEnabled} onChange={e => patch({ shadowEnabled: e.target.checked })} /></label>
      {s.shadowEnabled && <>
        <Swatches label={l('阴影颜色', 'Shadow color')} value={s.shadowColor} change={shadowColor => patch({ shadowColor })} />
        <Slider label={l('不透明度', 'Opacity')} max={1} step={.05} value={s.shadowOpacity} onChange={shadowOpacity => patch({ shadowOpacity })} />
        <Slider label={l('水平偏移', 'Offset X')} min={-20} max={20} step={.5} value={s.shadowOffsetX} onChange={shadowOffsetX => patch({ shadowOffsetX })} />
        <Slider label={l('垂直偏移', 'Offset Y')} min={-20} max={20} step={.5} value={s.shadowOffsetY} onChange={shadowOffsetY => patch({ shadowOffsetY })} />
        <Slider label={l('模糊', 'Blur')} max={10} step={.5} value={s.shadowBlur} onChange={shadowBlur => patch({ shadowBlur })} />
      </>}
    </section>
  </div>;
}
