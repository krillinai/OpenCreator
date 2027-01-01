import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';

export function SintelCredit() {
  const l = useLocalizedCopy();
  return <small className="web-sintel-credit">
    © copyright Blender Foundation | sintel.org (Sintel, <a href="https://creativecommons.org/licenses/by/3.0/"
      target="_blank" rel="noopener noreferrer">CC BY 3.0</a>). {l('片段经裁剪，由 OpenCreator 添加双语字幕与 AI 配音。',
      'Cropped excerpt with OpenCreator bilingual subtitles and AI voiceover.')}
  </small>;
}
