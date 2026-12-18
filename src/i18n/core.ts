import { catalog } from './catalog.ts';

export const locales = ['zh-Hans', 'zh-Hant', 'en', 'ja'] as const;
export type Language = typeof locales[number];
export type Preference = Language | 'system';

export function isPreference(value: unknown): value is Preference {
  return value === 'system' || locales.some(tag => tag === value);
}

export function resolveLanguage(preference: Preference, preferred: readonly string[]): Language {
  if (preference !== 'system') return preference;
  for (const tag of preferred) {
    const [language, ...parts] = tag.toLowerCase().split(/[-_]/);
    if (language === 'en' || language === 'ja') return language;
    if (language === 'zh') {
      if (parts.includes('hans')) return 'zh-Hans';
      return parts.some(p => ['hant', 'tw', 'hk', 'mo'].includes(p)) ? 'zh-Hant' : 'zh-Hans';
    }
  }
  return 'en';
}

// Keep the translator usable in non-React code (sync, errors, and the CLI tests).
let language: Language = 'zh-Hans';
export const getLanguage = () => language;
export function setLanguage(tag: Language) {
  language = tag;
}

export function t(key: keyof typeof catalog, ...args: (string | number)[]): string {
  const message = language === 'zh-Hans' ? key : catalog[key][language];
  return message.replace(/\{(\d+)\}/g, (match, index: string) => String(args[Number(index)] ?? match));
}
