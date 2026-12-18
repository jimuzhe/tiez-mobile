import assert from 'node:assert/strict';
import { buildMqttUrl, mqttEndpoint } from '../src/lib/mqttUrl.ts';

const url = (mqttServer: string, mqttWsPath = '/mqtt', mqttProtocol = 'wss://') =>
  buildMqttUrl({ mqttServer, mqttPort: '8084', mqttProtocol, mqttWsPath } as any);

// Written the ways the PC accepts them, the phone reaches the same broker.
assert.equal(url('broker.example.com'), 'wss://broker.example.com:8084/mqtt');
assert.equal(url('broker.example.com:8084'), 'wss://broker.example.com:8084/mqtt');
assert.equal(url('wss://broker.example.com/mqtt'), 'wss://broker.example.com:8084/mqtt');
assert.equal(url('broker.example.com', 'mqtt'), 'wss://broker.example.com:8084/mqtt');
assert.equal(url('[::1]:8084'), 'wss://[::1]:8084/mqtt');
assert.equal(url('broker.example.com', '/mqtt', 'mqtts://'), 'mqtts://broker.example.com:8084');

// The native client (iOS) gets the same address in parts; a WebSocket path only for ws.
const parts = (mqttServer: string, mqttProtocol: string, mqttPort = ' 8883 ') =>
  mqttEndpoint({ mqttServer, mqttPort, mqttProtocol, mqttWsPath: '' } as any);
assert.deepEqual(parts('mqtts://broker.example.com:1/x', 'mqtts://'), { protocol: 'mqtts://', host: 'broker.example.com', port: '8883', path: '' });
assert.deepEqual(parts('[::1]', 'ws://'), { protocol: 'ws://', host: '[::1]', port: '8883', path: '/mqtt' });
console.log('mqtt url ok');
