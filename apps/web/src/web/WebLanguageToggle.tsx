import { useAppLanguage } from '../i18n/LanguageProvider.js';
import { useLocalizedCopy } from '../i18n/useLocalizedCopy.js';
import './styles/WebLanguageToggle.css';

// A link's initial language would otherwise override the user's choice on reload.
function clearLanguageOverride() {
  const url = new URL(window.location.href);
  const [path, query] = url.hash.split('?');
  const params = new URLSearchParams(query);
  if (!url.searchParams.has('lang') && !params.has('lang')) return;
  if (url.searchParams.has('lang')) url.searchParams.delete('lang');
  if (params.has('lang')) {
    params.delete('lang');
    url.hash = `${path}${params.size ? `?${params}` : ''}`;
  }
  window.history.replaceState(window.history.state, '', url);
}

export function WebLanguageToggle() {
  const { language, setPreference, t } = useAppLanguage();
  const l = useLocalizedCopy();
  function select(next: 'en-US' | 'zh-CN') {
    setPreference(next);
    clearLanguageOverride();
  }
  return <div className="web-language-toggle" role="group" aria-label={t('settings.language')}>
    <button type="button" lang="en" aria-label={t('settings.language.en')} aria-pressed={language === 'en-US'}
      onClick={() => select('en-US')}>EN</button>
    <button type="button" lang="zh-CN" aria-label={t('settings.language.zh')} aria-pressed={language === 'zh-CN'}
      onClick={() => select('zh-CN')}>{l('中文', '中文')}</button>
  </div>;
}
