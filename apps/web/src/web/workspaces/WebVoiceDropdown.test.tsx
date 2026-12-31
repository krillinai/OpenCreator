import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CreatorTtsVoicesResponse } from '@opencreator/protocol';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { createWebAdapters } from '../adapters/web-adapters.js';
import { TranslationSession } from './translation-session.js';
import { WebVoiceDropdown } from './WebVoiceDropdown.js';

afterEach(cleanup);

async function open(language: 'zh-CN' | 'en-US', known = true) {
  const session = new TranslationSession(createWebAdapters(), vi.fn(), 'en');
  session.project.voiceId = 'castor';
  session.adapters.ttsPreview.getTtsVoices = vi.fn(async (): Promise<CreatorTtsVoicesResponse> => ({
    provider: 'openai' as const, model: 'grok-tts', voices: [
      { id: 'castor', name: 'Castor', provider: 'openai' as const, gender: known ? 'male' : undefined,
        traits: { zh: ['自然', '沉稳', '英式', '舒缓'], en: ['Natural', 'Calm'] },
        useCases: { zh: ['旁白', '广告'], en: ['Narration'] }, recommended: true },
      { id: 'eve', name: 'Eve', provider: 'openai' as const, gender: known ? 'female' : 'unknown',
        description: { zh: '清亮的女声', en: 'Bright and clear' }, traits: { en: ['Crisp'] } }
    ]
  }));
  render(<LanguageProvider initialPreference={language}><WebVoiceDropdown session={session} /></LanguageProvider>);
  fireEvent.click(await screen.findByText('Castor'));
  return within(screen.getByRole('list'));
}

it('shows localized voice profiles and searches both languages, including hidden metadata', async () => {
  const list = await open('zh-CN');
  expect(list.getByText('自然 · 沉稳 · 英式 · 适合旁白/广告')).toBeVisible();
  expect(list.getByText('清亮的女声')).toBeVisible();
  expect(list.getByLabelText('推荐')).toBeVisible();
  for (const value of ['舒缓', 'Narration', 'male', '男声', '旁白', 'Crisp', 'Bright', '女声']) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
    expect(list.getAllByRole('listitem')).toHaveLength(1);
    expect(list.getByText(['Crisp', 'Bright', '女声'].includes(value) ? 'Eve' : 'Castor')).toBeVisible();
  }
});

it('omits unknown genders and keeps English descriptions and scenarios', async () => {
  const list = await open('en-US', false);
  expect(screen.queryByRole('group', { name: 'Gender' })).toBeNull();
  expect(document.querySelector('.wt-voice-gender')).toBeNull();
  expect(list.getByText('Natural · Calm · For Narration')).toBeVisible();
  expect(list.getByText('Bright and clear')).toBeVisible();
});
