import type { AppLanguage } from '../../i18n/language.js';

export const additionalLanguageCatalogs: Readonly<Partial<Record<AppLanguage, Readonly<Record<string, string>>>>> = {};

export function hasLanguageCatalog(language: AppLanguage): boolean {
  return language === 'zh-CN' || language === 'en-US';
}

export async function loadLanguageCatalog(language: AppLanguage): Promise<void> {
  if (!hasLanguageCatalog(language)) throw new RangeError(`Unsupported language: ${language}`);
}

export function translateTraditionalChinese(_english: string): string | undefined {
  return undefined;
}

export function translateEnglishCopy(_language: AppLanguage, english: string): string {
  return english;
}
