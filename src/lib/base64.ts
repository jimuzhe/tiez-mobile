// Pure, lookup-table Base64 encoder/decoder shared by E2E crypto, LAN sealing,
// and WebDAV sync (no platform imports so Node tests can run directly).

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const B64_DECODE_TABLE = new Int16Array(128).fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i += 1) {
  B64_DECODE_TABLE[B64_ALPHABET.charCodeAt(i)] = i;
}
// URL-safe alphabet aliases
B64_DECODE_TABLE['-'.charCodeAt(0)] = 62;
B64_DECODE_TABLE['_'.charCodeAt(0)] = 63;

const utf8Encoder = new TextEncoder();

export function encodeBase64Bytes(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  const chunks: string[] = [];
  let part = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    part +=
      B64_ALPHABET[(n >> 18) & 63] +
      B64_ALPHABET[(n >> 12) & 63] +
      (has1 ? B64_ALPHABET[(n >> 6) & 63] : '=') +
      (has2 ? B64_ALPHABET[n & 63] : '=');
    if (part.length >= 16384) {
      chunks.push(part);
      part = '';
    }
  }
  if (part) chunks.push(part);
  return chunks.length === 1 ? chunks[0] : chunks.join('');
}

export function encodeBase64Utf8(text: string): string {
  return encodeBase64Bytes(utf8Encoder.encode(text));
}

/**
 * Decodes standard or URL-safe Base64 (padding optional, whitespace ignored).
 * Returns null if the input contains invalid characters or invalid length.
 */
export function decodeBase64Bytes(text: string): Uint8Array | null {
  let cleanLen = 0;
  // Pass 1: count valid base64 chars and validate characters (ignoring whitespace and trailing '=')
  let sawPadding = false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 32 || code === 9 || code === 10 || code === 13) continue;
    if (code === 61) { // '='
      sawPadding = true;
      continue;
    }
    if (sawPadding || code >= 128 || B64_DECODE_TABLE[code] < 0) return null;
    cleanLen += 1;
  }

  if (cleanLen % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((cleanLen * 3) / 4));
  let bits = 0;
  let value = 0;
  let outIndex = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 32 || code === 9 || code === 10 || code === 13 || code === 61) continue;
    const digit = B64_DECODE_TABLE[code];
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex++] = (value >> bits) & 0xff;
    }
  }
  return out;
}
