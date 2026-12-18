import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalog } from '../src/i18n/catalog.ts';
import { isPreference, locales, resolveLanguage, setLanguage, t } from '../src/i18n/core.ts';

for (const [tag, expected] of Object.entries({
  'zh-CN': 'zh-Hans', 'zh-Hans-TW': 'zh-Hans', 'zh_HK': 'zh-Hant',
  'zh-TW': 'zh-Hant', 'zh-MO': 'zh-Hant', 'zh-Hant-US': 'zh-Hant',
  'en-GB': 'en', 'ja-JP': 'ja', 'de-DE': 'en',
})) assert.equal(resolveLanguage('system', [tag]), expected);
assert.equal(resolveLanguage('system', ['fr-FR', 'ja-JP']), 'ja');
assert.equal(isPreference('zh'), false);

const slots = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort();
const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const keys = (file: string, pattern: RegExp) => [...read(file).matchAll(pattern)].map(m => m[1]).sort();
const android = (suffix: string) => keys('modules/tiez-keyboard/android/src/main/res/values' + suffix + '/strings.xml', /<string name="([^"]+)"/g);
const keyboard = (lang: string) => keys('plugins/clipboard-keyboard/' + lang + '.lproj/Localizable.strings', /^"([^"]+)"\s*=/gm);
const permissions = (lang: string) => JSON.parse(read('locales/' + lang + '.json'));
const privacy = JSON.parse(read('src/screens/settings/iosPrivacy.json'));
for (const lang of locales) {
  assert.ok(isPreference(lang));
  assert.equal(resolveLanguage(lang, ['fr']), lang);
  setLanguage(lang);
  for (const key of Object.keys(catalog) as (keyof typeof catalog)[]) {
    assert.ok(t(key).trim(), lang + ' ' + key);
    assert.deepEqual(slots(t(key)), slots(key), lang + ' ' + key);
  }
  assert.ok(t('{0} 档', 3).includes('3'));
  assert.deepEqual(keyboard(lang), keyboard('zh-Hans'));
  assert.deepEqual(android(({ 'zh-Hans': '-zh', 'zh-Hant': '-b+zh+Hant', en: '', ja: '-ja' })[lang]), android(''));
  for (const os of ['ios', 'android']) {
    assert.deepEqual(Object.keys(permissions(lang)[os]).sort(), Object.keys(permissions('en')[os]).sort());
  }
  if (lang !== 'zh-Hans') {
    const policy = JSON.parse(read('src/i18n/privacy.' + lang + '.json'));
    assert.equal(policy.contact, privacy.contact);
    assert.equal(policy.sections.length, privacy.sections.length);
  }
}
console.log('Localization OK:', locales.join(', '), Object.keys(catalog).length, 'messages');
