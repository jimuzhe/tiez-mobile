import type { MobileSyncSettings } from './sync';

type MqttUrlSettings = Pick<MobileSyncSettings, 'mqttServer' | 'mqttPort' | 'mqttProtocol' | 'mqttWsPath'>;

/**
 * Broker address from the settings, reading the server field as the PC does
 * (mqtt_sub.rs): a scheme, path or port typed into it is dropped (the port
 * field wins), and the WebSocket path gets its leading "/". The QR code passes
 * the field as typed on the PC, which accepts all of these. An IPv6 host keeps
 * its brackets.
 */
export function mqttEndpoint(settings: MqttUrlSettings) {
  let host = settings.mqttServer.trim().replace(/^(wss?|mqtts?):\/\//i, '').split('/')[0];
  if (host.startsWith('[')) {
    const end = host.lastIndexOf(']:');
    if (end >= 0 && /^\d+$/.test(host.slice(end + 2))) host = host.slice(0, end + 1);
  } else {
    const colon = host.lastIndexOf(':');
    if (colon >= 0 && /^\d+$/.test(host.slice(colon + 1))) host = host.slice(0, colon);
  }
  const wsPath = settings.mqttWsPath.trim() || '/mqtt';
  const path = settings.mqttProtocol.startsWith('ws')
    ? (wsPath.startsWith('/') ? wsPath : `/${wsPath}`)
    : '';
  return { protocol: settings.mqttProtocol, host, port: settings.mqttPort.trim(), path };
}

export function buildMqttUrl(settings: MqttUrlSettings) {
  const { protocol, host, port, path } = mqttEndpoint(settings);
  return `${protocol}${host}:${port}${path}`;
}
