import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pages = [
  ['zh-Hans', '简体中文', '更新于 ', '隐私咨询和删除请求请联系 '],
  ['zh-Hant', '繁體中文', '更新於 ', '隱私諮詢與刪除要求請聯絡 '],
  ['en', 'English', 'Updated ', 'For privacy questions or deletion requests, contact '],
  ['ja', '日本語', '更新日：', 'プライバシーに関するお問い合わせ・削除のご依頼：'],
];
const file = lang => lang === 'zh-Hans' ? 'ios-privacy.html' : 'ios-privacy.' + lang + '.html';
const links = pages.map(([lang, name]) => '<a hreflang="' + lang + '" href="' + file(lang) + '">' + name + '</a>').join(' · ');

for (const [lang, , updated, contact] of pages) {
  const source = lang === 'zh-Hans' ? '../src/screens/settings/iosPrivacy.json' : '../src/i18n/privacy.' + lang + '.json';
  const policy = JSON.parse(readFileSync(new URL(source, import.meta.url), 'utf8'));
  const output = new URL('../build/app-store/' + file(lang), import.meta.url);
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const sections = policy.sections.map(({ heading, body }) =>
    `<section><h2>${escape(heading)}</h2><p>${escape(body)}</p></section>`
  );
  mkdirSync(new URL('.', output), { recursive: true });
  writeFileSync(output, `<!doctype html>
<html lang="${lang}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(policy.title)}</title>
<style>
  :root { color-scheme: light dark; font: 17px/1.85 system-ui, sans-serif }
  body { margin: auto; max-width: 42rem; padding: 3rem 1.3rem }
  header, footer { padding: 1.2rem 0 }
  h1, h2 { line-height: 1.35; margin: 0 0 .6rem }
  h1 { font-size: 1.8rem }
  h2 { font-size: 1.2rem }
  p { margin: 0 }
  section { border-top: 1px solid #8885; padding: 1.5rem 0 }
  a { color: inherit; text-underline-offset: .2rem }
</style>
<main>
<nav>${links}</nav>
<header><h1>${escape(policy.title)}</h1><p>${updated}${escape(policy.date)}</p></header>
${sections.join('\n')}
<footer>${contact}<a href="mailto:${escape(policy.contact)}">${escape(policy.contact)}</a></footer>
</main>
</html>
`);
  console.log(fileURLToPath(output));
}
