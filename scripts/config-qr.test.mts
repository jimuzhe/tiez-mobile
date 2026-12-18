// Run: node --experimental-strip-types scripts/config-qr.test.mts
import assert from 'node:assert/strict';
import { register } from 'node:module';

// configQr.ts imports './e2eCore' the bundler way, without an extension.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\\.[cm]?[jt]s$/.test(specifier)) {
      return next(specifier + '.ts', context);
    }
    return next(specifier, context);
  }
`));
const { applyConfigQrToSettings, parseTiezConfigQr } = await import('../src/lib/configQr.ts');

const current = { mqttPort: '8084', mqttProtocol: 'wss://', e2eKey: '' } as any;
const qr = (protocol: string, port: string) => parseTiezConfigQr(JSON.stringify({
  v: 1, type: 'tiez-mqtt', mqtt: { server: 'broker.example.com', port, protocol, topic: 't' },
}));

// Native client (iOS): the desktop's protocol and port as they are, no warning.
let { next, warnings } = applyConfigQrToSettings(current, qr('mqtts://', '8883'), { tcp: true });
assert.equal(next.mqttProtocol, 'mqtts://');
assert.equal(next.mqttPort, '8883');
assert.deepEqual(warnings, []);
({ next } = applyConfigQrToSettings(current, qr('mqtt://', '1883'), { tcp: true }));
assert.equal(next.mqttProtocol, 'mqtt://');
assert.equal(next.mqttPort, '1883');

// WebSocket-only client (Android): converted as before, with a warning.
({ next, warnings } = applyConfigQrToSettings(current, qr('mqtts://', '8883')));
assert.equal(next.mqttProtocol, 'wss://');
assert.equal(next.mqttPort, '8084');
assert.equal(warnings.length, 1);
console.log('config qr ok');
