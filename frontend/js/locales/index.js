// Locale registry. To add a language:
//   1. Copy zh-TW.js to <code>.js (e.g. ja.js) and translate the values,
//      keeping every key and {0}/{1} placeholder.
//   2. Import it here and add one entry to LOCALES.
// The language selector in the top bar is generated from this list.
import { zhTW } from './zh-TW.js';
import { en } from './en.js';
import { ja } from './ja.js';

export const FALLBACK_LOCALE = 'zh-TW';
export const LOCALES = [
  { code: 'zh-TW', label: '繁體中文', htmlLang: 'zh-Hant', messages: zhTW },
  { code: 'en', label: 'English', htmlLang: 'en', messages: en },
  { code: 'ja', label: '日本語', htmlLang: 'ja', messages: ja },
];
export function localeByCode(code) {
  if (code === 'zh') code = 'zh-TW'; // legacy project files / storage
  return LOCALES.find(l => l.code === code) || LOCALES.find(l => l.code === FALLBACK_LOCALE);
}
// The first language in the browser's preference list (BCP 47 tags) that the app has, by primary
// subtag: zh-CN and zh-HK both get zh-TW. English when there is none.
export function localeForBrowser(tags) {
  const primary = tag => tag.toLowerCase().split('-')[0];
  for (const tag of tags) {
    const loc = LOCALES.find(l => primary(l.code) === primary(tag));
    if (loc) return loc.code;
  }
  return 'en';
}
