import type { PricingReference } from '../../adapters/web-billing.js';
import type { VoiceModel } from '../types.js';

export function availableCredits(summary: { balance: { availableUnits: string | number } }, ref?: PricingReference) {
  const value = Number(summary.balance.availableUnits) / Number(ref?.unitScale || 1_000_000);
  if (!Number.isFinite(value)) throw new Error('invalid_balance');
  return value;
}

function price(ref: PricingReference | undefined, ...ids: (string | undefined)[]) {
  for (const id of ids) {
    const model = id && ref?.models?.find(m => m.id === id ||
      (m.id.startsWith('oc_') && 'name' in m && String(m.name).toLowerCase().replace(/\s+/g, '-') === id));
    if (model && model.price) return model.price;
  }
}

export function estimateTranslation(ref: PricingReference | undefined, seconds: number, srtChars?: number) {
  const minutes = srtChars === undefined ? seconds / 60 : srtChars / 300;
  const asr = price(ref, 'whisper-1', ref?.defaults?.transcription);
  const chat = price(ref, 'deepseek-v4.1-flash', 'oc_708ac39a01ac1a51', ref?.defaults?.text);
  const asrCredits = srtChars === undefined ? (asr?.perMinute ?? 12) * minutes : 0;
  // Include prompt/context overhead from both passes. Final billing uses actual tokens.
  const estIn = Math.ceil(850 * minutes + 1200);
  const estOut = Math.ceil(550 * minutes + 350);
  const translateCredits = chat?.inputPerMillion != null && chat.outputPerMillion != null
    ? (chat.inputPerMillion * estIn + chat.outputPerMillion * estOut) / 1_000_000
    : minutes * 2.5;
  return { asrCredits, translateCredits, total: asrCredits + translateCredits };
}

export function estimateSpeech(ref: PricingReference | undefined, model: VoiceModel, characters: number) {
  const rates = price(ref, model, model === 'grok-tts' ? ref?.defaults?.speech : undefined);
  const perThousand = rates?.perMillionCharacters != null
    ? rates.perMillionCharacters / 1000 : model === 'tts-1' ? 15.69 : undefined;
  return perThousand == null ? undefined : perThousand * characters / 1000;
}
