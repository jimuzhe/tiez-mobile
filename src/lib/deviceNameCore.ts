/**
 * The optional name this phone shows on the computer ("工作机", "iPhone 15 Pro").
 * Empty means off: the computer shows a generic "手机".
 *
 * Wire format, read by tiez-clipboard (src-tauri/src/domain/phone_source.rs):
 * - MQTT: `sender: "mobile"` stays as is (older desktops key on it) and the
 *   name goes in a separate `device` field.
 * - WebDAV: the item's `source_app` is `mobile:<name>` instead of `mobile`.
 * - LAN: the name is the `sender_name`.
 *
 * No platform imports here, so scripts/device-name.test.mts can run it in Node.
 */

/** Same cap as the desktop; longer names are cut there anyway. */
export const MAX_DEVICE_NAME_CHARS = 32;

export const PHONE_SOURCE = 'mobile';
const PHONE_SOURCE_PREFIX = 'mobile:';

// Control characters become spaces; bidi controls and zero-width characters,
// which could make a name render as something else, are dropped.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
const INVISIBLE_CHARS = /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** The name as it is sent: cleaned, single-spaced, trimmed and capped ('' = no name). */
export function sanitizeDeviceName(raw: string | null | undefined): string {
  const collapsed = (raw ?? '')
    .replace(CONTROL_CHARS, ' ')
    .replace(INVISIBLE_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(collapsed).slice(0, MAX_DEVICE_NAME_CHARS).join('').trim();
}

/** `source_app` for what this phone uploads: `mobile`, or `mobile:<name>`. */
export function phoneSourceApp(deviceName: string | null | undefined): string {
  const name = sanitizeDeviceName(deviceName);
  return name ? `${PHONE_SOURCE_PREFIX}${name}` : PHONE_SOURCE;
}

/** True for anything a TieZ phone uploaded, named or not. */
export function isPhoneSourceApp(sourceApp: string | null | undefined): boolean {
  const key = (sourceApp ?? '').trim().toLowerCase();
  return key === PHONE_SOURCE || key.startsWith(PHONE_SOURCE_PREFIX);
}

/** The phone name in a `mobile:<name>` source, or '' for an unnamed phone. */
export function phoneNameOf(sourceApp: string | null | undefined): string {
  if (!isPhoneSourceApp(sourceApp)) return '';
  return sanitizeDeviceName((sourceApp ?? '').trim().slice(PHONE_SOURCE_PREFIX.length));
}

/**
 * `sender: "mobile"` is what desktops key on; the optional `device` names this
 * phone (newer desktops show it, older ones ignore it). Inside the sealed body
 * when end-to-end encryption is on.
 */
export function buildMqttMessage(content: string, deviceName: string, now = Date.now()) {
  const device = sanitizeDeviceName(deviceName);
  return { msg: content, sender: 'mobile', timestamp: now, ...(device ? { device } : {}) };
}

export type DeviceInfo = {
  deviceName: string | null;
  manufacturer: string | null;
  modelName: string | null;
};

/**
 * A readable model name to suggest, or '' when none is known.
 * iOS: expo-device's marketing name ("iPhone 15 Pro"); iOS hasn't exposed the
 * user's own device name since iOS 16. Android: the name under About phone
 * ("Xiaomi 14"), else manufacturer + model code.
 */
export function modelNameFrom(os: string, info: DeviceInfo): string {
  if (os === 'ios') return sanitizeDeviceName(info.modelName);
  const settingsName = sanitizeDeviceName(info.deviceName);
  if (settingsName) return settingsName;
  const model = sanitizeDeviceName(info.modelName);
  const maker = sanitizeDeviceName(info.manufacturer);
  if (!model) return maker;
  if (!maker || model.toLowerCase().startsWith(maker.toLowerCase())) return model;
  // "xiaomi" → "Xiaomi": Build.MANUFACTURER is often lower case.
  return sanitizeDeviceName(`${maker.charAt(0).toUpperCase()}${maker.slice(1)} ${model}`);
}
