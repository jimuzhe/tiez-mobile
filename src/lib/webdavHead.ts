/**
 * head.json is the shared index of a WebDAV sync space: one entry per device
 * with its newest op and snapshot. Every device rewrites the whole file, so a
 * write is read back and repeated when another device's write replaced it.
 */
export type WebDavDeviceHead = {
  latest_op_seq: number;
  snapshot_updated_at: number;
  snapshot_op_seq: number;
  settings_updated_at: number;
};

export type WebDavSyncHead = {
  updated_at: number;
  devices: Record<string, WebDavDeviceHead>;
};

export function updateWebDavHeadDevice(
  head: WebDavSyncHead,
  deviceId: string,
  updater: (device: WebDavDeviceHead) => void,
) {
  const current = head.devices[deviceId] ?? {
    latest_op_seq: 0,
    snapshot_updated_at: 0,
    snapshot_op_seq: 0,
    settings_updated_at: 0,
  };
  updater(current);
  head.devices[deviceId] = current;
}

export function mergeWebDavSyncHeads(base: WebDavSyncHead, incoming: WebDavSyncHead) {
  for (const [deviceId, incomingDevice] of Object.entries(incoming.devices)) {
    updateWebDavHeadDevice(base, deviceId, (device) => {
      device.latest_op_seq = Math.max(device.latest_op_seq, incomingDevice.latest_op_seq);
      device.snapshot_updated_at = Math.max(device.snapshot_updated_at, incomingDevice.snapshot_updated_at);
      device.snapshot_op_seq = Math.max(device.snapshot_op_seq, incomingDevice.snapshot_op_seq);
      device.settings_updated_at = Math.max(device.settings_updated_at, incomingDevice.settings_updated_at);
    });
  }
  base.updated_at = Math.max(base.updated_at, incoming.updated_at);
}

export function webDavSyncHeadCovers(actual: WebDavSyncHead, expected: WebDavSyncHead) {
  return Object.entries(expected.devices).every(([deviceId, expectedDevice]) => {
    const actualDevice = actual.devices[deviceId];
    return (
      actualDevice != null &&
      actualDevice.latest_op_seq >= expectedDevice.latest_op_seq &&
      actualDevice.snapshot_updated_at >= expectedDevice.snapshot_updated_at &&
      actualDevice.snapshot_op_seq >= expectedDevice.snapshot_op_seq &&
      actualDevice.settings_updated_at >= expectedDevice.settings_updated_at
    );
  });
}

export type WebDavHeadStore = {
  read: () => Promise<WebDavSyncHead | null>;
  write: (head: WebDavSyncHead) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  now: () => number;
};

/** Pause before the second look in each attempt: some services show a new file late. */
const RECHECK_DELAYS_MS = [500, 1000, 2000];

/**
 * Writes `head`, merged with what is on the server, and reads it back.
 * Returns true once the server shows it. Returns false when it was written but
 * could not be seen: the caller keeps it to publish again on the next sync.
 * Throws only when nothing could be written.
 */
export async function publishWebDavSyncHead(store: WebDavHeadStore, head: WebDavSyncHead): Promise<boolean> {
  const candidate: WebDavSyncHead = { updated_at: head.updated_at, devices: {} };
  mergeWebDavSyncHeads(candidate, head);
  let written = false;

  for (const delay of RECHECK_DELAYS_MS) {
    const latest = await store.read().catch(() => null);
    if (latest) mergeWebDavSyncHeads(candidate, latest);
    candidate.updated_at = Math.max(candidate.updated_at, store.now());

    try {
      await store.write(candidate);
      written = true;
    } catch (error) {
      if (!written) throw error;
      return false;
    }

    let seen: WebDavSyncHead | null = null;
    for (const pause of [0, delay]) {
      if (pause) await store.wait(pause);
      seen = await store.read().catch(() => null);
      if (seen && webDavSyncHeadCovers(seen, candidate)) {
        head.updated_at = seen.updated_at;
        head.devices = seen.devices;
        return true;
      }
    }
    if (seen) mergeWebDavSyncHeads(candidate, seen);
  }
  return false;
}
