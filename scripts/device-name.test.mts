// The phone name shown on the computer (src/lib/deviceNameCore.ts). The desktop
// side is tiez-clipboard src-tauri/src/domain/phone_source.rs; the sealed MQTT
// vector below is also opened by its mqtt_sub.rs tests. Run:
//   node --experimental-strip-types scripts/device-name.test.mts
import assert from 'node:assert/strict';
import {
  buildMqttMessage,
  isPhoneSourceApp,
  MAX_DEVICE_NAME_CHARS,
  modelNameFrom,
  phoneNameOf,
  phoneSourceApp,
  sanitizeDeviceName,
} from '../src/lib/deviceNameCore.ts';
import { openBox, parseE2eKey, sealMqttTextWithNonce } from '../src/lib/e2eCore.ts';
import { setThisPhoneName, sourceLabel } from '../src/lib/records.ts';
import { setLanguage } from '../src/i18n/core.ts';

// 1. Cleaning: same rules as the desktop.
assert.equal(sanitizeDeviceName('  工作机 '), '工作机');
assert.equal(sanitizeDeviceName('iPhone\n15\u0000  Pro'), 'iPhone 15 Pro');
assert.equal(sanitizeDeviceName('abc\u202Egpj.exe'), 'abcgpj.exe');
assert.equal(sanitizeDeviceName('\u200B \u2066'), '');
assert.equal(sanitizeDeviceName(null), '');
assert.equal(Array.from(sanitizeDeviceName('😀'.repeat(100))).length, MAX_DEVICE_NAME_CHARS);
assert.equal(sanitizeDeviceName(`${'a'.repeat(MAX_DEVICE_NAME_CHARS - 1)} b`), 'a'.repeat(MAX_DEVICE_NAME_CHARS - 1));

// 2. WebDAV source_app: plain `mobile` when off, so older desktops see no change.
assert.equal(phoneSourceApp(''), 'mobile');
assert.equal(phoneSourceApp('  '), 'mobile');
assert.equal(phoneSourceApp('工作机'), 'mobile:工作机');
assert.equal(phoneSourceApp('Google Chrome'), 'mobile:Google Chrome');
for (const source of ['mobile', 'Mobile', 'mobile:工作机']) assert.ok(isPhoneSourceApp(source), source);
for (const source of ['mobile app', 'Mobile Safari', 'MacBook', '', undefined]) assert.ok(!isPhoneSourceApp(source), String(source));
assert.equal(phoneNameOf('mobile:  工作机 '), '工作机');
assert.equal(phoneNameOf('mobile'), '');
assert.equal(phoneNameOf('MacBook'), '');

// 3. MQTT: `sender` unchanged, `device` only when named.
assert.deepEqual(buildMqttMessage('hi', '', 1), { msg: 'hi', sender: 'mobile', timestamp: 1 });
assert.deepEqual(buildMqttMessage('hi', ' \u200B', 1), { msg: 'hi', sender: 'mobile', timestamp: 1 });
assert.deepEqual(buildMqttMessage('hi', ' 工作机 ', 1), { msg: 'hi', sender: 'mobile', timestamp: 1, device: '工作机' });

// 4. End to end: the name travels inside the sealed body, not beside it.
const keys = parseE2eKey('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')!;
const json = JSON.stringify({ ...buildMqttMessage('hi', '工作机', 1700000000000), id: '0011223344556677' });
const sealed = sealMqttTextWithNonce(keys, json, new Uint8Array(12).fill(7));
assert.ok(!sealed.includes('工作机'));
const opened = openBox(keys, 'mqtt', Uint8Array.from(Buffer.from(sealed.slice('tze1:'.length), 'base64')));
assert.equal(JSON.parse(new TextDecoder().decode(opened!)).device, '工作机');
// Pinned in tiez-clipboard src-tauri/src/services/mqtt_sub.rs (sealed_phone_message_keeps_its_name).
assert.equal(sealed, 'tze1:VFpFMQcHBwcHBwcHBwcHBycS77ABpLnMRpRLyHVMUsvfgPP0bJzKVvuPTIzPcfdVPxeOE3hq1uHQsk/wUBvXr7f9ohFElemR07ImZjzpMOITTj035krpcz5A3XwXJriRNwyWV8S/WYb4Rg6UfqqPSf7etAUBtCW6ugcb21L8URzQ9gvFAQ==');

// 5. Suggested model name.
const info = (deviceName: string | null, manufacturer: string | null, modelName: string | null) => ({ deviceName, manufacturer, modelName });
assert.equal(modelNameFrom('ios', info('iPhone', 'Apple', 'iPhone 15 Pro')), 'iPhone 15 Pro');
assert.equal(modelNameFrom('ios', info(null, 'Apple', null)), '');
assert.equal(modelNameFrom('android', info('Xiaomi 14', 'Xiaomi', '23127PN0CC')), 'Xiaomi 14');
assert.equal(modelNameFrom('android', info(null, 'xiaomi', '23127PN0CC')), 'Xiaomi 23127PN0CC');
assert.equal(modelNameFrom('android', info(null, 'Google', 'Google Pixel 8')), 'Google Pixel 8');
assert.equal(modelNameFrom('android', info(' ', 'samsung', null)), 'samsung');

// 6. The phone's own list: this phone is 本机, other phones show their name.
setLanguage('zh-Hans');
setThisPhoneName('');
assert.equal(sourceLabel('mobile'), '本机');
assert.equal(sourceLabel('mobile:备用机'), '备用机');
setThisPhoneName(' 工作机 ');
assert.equal(sourceLabel('mobile:工作机'), '本机');
assert.equal(sourceLabel('mobile:备用机'), '备用机');
assert.equal(sourceLabel('MacBook'), 'MacBook');

console.log('device-name tests passed');
