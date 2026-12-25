import assert from 'node:assert/strict';
import { publishWebDavSyncHead, webDavSyncHeadCovers, type WebDavHeadStore, type WebDavSyncHead } from '../src/lib/webdavHead.ts';

const entry = (seq: number) => ({ latest_op_seq: seq, snapshot_updated_at: seq * 10, snapshot_op_seq: seq, settings_updated_at: 0 });
const headOf = (devices: Record<string, number>): WebDavSyncHead => ({
  updated_at: 1,
  devices: Object.fromEntries(Object.entries(devices).map(([id, seq]) => [id, entry(seq)])),
});

/** A server file on a fake clock; `lagMs` is how long reads keep showing the version before a write. */
function fakeServer(initial: WebDavSyncHead | null, options: { lagMs?: number; afterWrite?: (n: number) => void } = {}) {
  let time = 1_000;
  const versions: { at: number; body: string | null }[] = [{ at: 0, body: initial && JSON.stringify(initial) }];
  const state = {
    writes: 0,
    waited: 0,
    file: () => JSON.parse(versions[versions.length - 1].body ?? 'null') as WebDavSyncHead | null,
    put: (head: WebDavSyncHead) => { versions.push({ at: time, body: JSON.stringify(head) }); },
  };
  const store: WebDavHeadStore = {
    now: () => time,
    wait: async (ms) => { time += ms; state.waited += ms; },
    read: async () => {
      time += 1;
      const visible = versions.filter((v) => v.at === 0 || time - v.at >= (options.lagMs ?? 0));
      return JSON.parse(visible[visible.length - 1].body ?? 'null');
    },
    write: async (head) => {
      time += 1;
      state.put(head);
      state.writes += 1;
      options.afterWrite?.(state.writes);
    },
  };
  return { store, state };
}

// 1. A normal write needs no waiting and keeps the other devices' entries.
{
  const { store, state } = fakeServer(headOf({ pc: 7, phone: 1 }));
  const mine = headOf({ phone: 2 });
  assert.equal(await publishWebDavSyncHead(store, mine), true);
  assert.deepEqual([state.writes, state.waited], [1, 0]);
  assert.deepEqual(mine.devices, headOf({ pc: 7, phone: 2 }).devices);
}

// 2. The first head of an empty space.
{
  const { store, state } = fakeServer(null);
  assert.equal(await publishWebDavSyncHead(store, headOf({ phone: 1 })), true);
  assert.equal(state.writes, 1);
}

// 3. A service that shows the old file for a while after a write.
for (const lagMs of [300, 1200, 3000]) {
  const { store } = fakeServer(headOf({ pc: 7, phone: 1 }), { lagMs });
  assert.equal(await publishWebDavSyncHead(store, headOf({ phone: 2 })), true, `lag ${lagMs}`);
}

// 4. Another device replaces the file right after our write: both entries survive.
{
  const { store, state } = fakeServer(headOf({ pc: 7, phone: 1 }), {
    afterWrite: (n) => { if (n === 1) state.put(headOf({ pc: 8, phone: 1 })); },
  });
  assert.equal(await publishWebDavSyncHead(store, headOf({ phone: 2 })), true);
  assert.deepEqual(state.file()!.devices, headOf({ pc: 8, phone: 2 }).devices);
}

// 5. Written but never visible, or unreadable: reported as unconfirmed, not as a failure.
{
  const { store, state } = fakeServer(headOf({ phone: 1 }), { lagMs: 60_000 });
  assert.equal(await publishWebDavSyncHead(store, headOf({ phone: 2 })), false);
  assert.ok(webDavSyncHeadCovers(state.file()!, headOf({ phone: 2 })));
  const unreadable = fakeServer(null).store;
  unreadable.read = async () => { throw new Error('offline'); };
  assert.equal(await publishWebDavSyncHead(unreadable, headOf({ phone: 2 })), false);
}

// 6. Nothing written: a real failure. Failing only on a later attempt is not.
{
  const { store } = fakeServer(null);
  store.write = async () => { throw new Error('403'); };
  await assert.rejects(publishWebDavSyncHead(store, headOf({ phone: 2 })), /403/);
  const lagging = fakeServer(headOf({ phone: 1 }), { lagMs: 60_000 });
  const write = lagging.store.write;
  let calls = 0;
  lagging.store.write = async (head) => { calls += 1; if (calls > 1) throw new Error('429'); await write(head); };
  assert.equal(await publishWebDavSyncHead(lagging.store, headOf({ phone: 2 })), false);
}

console.log('WebDAV head publishing OK');
