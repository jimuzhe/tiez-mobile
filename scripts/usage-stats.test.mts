import assert from 'node:assert/strict';
import { createUsageStats, type UsageReport } from '../src/lib/usageStatsCore.ts';

function setup() {
  const store = new Map<string, string>();
  const state = { now: new Date(2026, 11, 23, 9), informed: true, fail: false, sent: [] as UsageReport[], ids: 0 };
  const stats = createUsageStats({
    storage: {
      getItem: async key => store.get(key) ?? null,
      setItem: async (key, value) => { store.set(key, value); },
    },
    informed: async () => state.informed,
    newId: () => `id-${++state.ids}`,
    platform: 'ios',
    version: '1.1.0',
    now: () => state.now,
    send: async report => {
      state.sent.push(report);
      if (state.fail) throw new Error('offline');
    },
  });
  const later = (hours: number) => { state.now = new Date(state.now.getTime() + hours * 3_600_000); };
  return { ...stats, state, store, later };
}

// Once a day with the same id, however often the app is opened.
let app = setup();
await Promise.all([app.reportDaily(), app.reportDaily()]);
app.later(5);
await app.reportDaily();
assert.deepEqual(app.state.sent, [{ id: 'id-1', platform: 'ios', version: '1.1.0' }]);
app.later(24);
await app.reportDaily();
assert.deepEqual(app.state.sent.map(r => r.id), ['id-1', 'id-1']);

// Nothing is sent, and no id is made, before the first-launch guide is passed.
app = setup();
app.state.informed = false;
await app.reportDaily();
assert.equal(app.state.sent.length + app.store.size, 0);
app.state.informed = true;
await app.reportDaily();
assert.equal(app.state.sent.length, 1);

// A failed report is tried again the same day, but not on every return to the app.
app = setup();
app.state.fail = true;
await app.reportDaily();
app.later(0.1);
await app.reportDaily();
assert.equal(app.state.sent.length, 1);
app.state.fail = false;
app.later(1);
await app.reportDaily();
app.later(1);
await app.reportDaily();
assert.equal(app.state.sent.length, 2);

console.log('usage stats ok');
