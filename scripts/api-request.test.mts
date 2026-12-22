import assert from 'node:assert/strict';
import { ApiTimeoutError, requestFirst, updateEndpoints } from '../src/lib/apiRequest.ts';

const PRIMARY = 'https://api.tiezapp.com/api/v1/latest-version';
const FALLBACK = 'https://tiez.name666.top/api/v1/latest-version';

// The builds set the primary address explicitly and must still get the fallback.
for (const configured of [undefined, '', ` ${PRIMARY} `]) {
  assert.deepEqual(updateEndpoints(configured).map(e => e.url), [PRIMARY, FALLBACK]);
}
assert.equal(updateEndpoints().reduce((sum, e) => sum + e.timeoutMs, 0), 12_000);
// A build pointed at a test server never reaches the public ones.
assert.deepEqual(updateEndpoints('http://localhost:3000/v').map(e => e.url), ['http://localhost:3000/v']);

type Reply = () => Response | Promise<Response>;
const json = (body: unknown, status = 200): Reply => () => new Response(JSON.stringify(body), { status });
const none: Reply = () => new Response(null, { status: 204 });
const offline: Reply = () => { throw new TypeError('Network request failed'); };
const slow: Reply = () => new Promise(() => {});

async function run(primary: Reply, fallback: Reply) {
  const asked: string[] = [];
  const fakeFetch = ((url: string, init: RequestInit) => {
    asked.push(url);
    return new Promise<Response>((resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new Error('Aborted')));
      Promise.resolve().then(url === PRIMARY ? primary : fallback).then(resolve, reject);
    });
  }) as typeof fetch;
  const endpoints = updateEndpoints().map(e => ({ ...e, timeoutMs: 30 }));
  const result = await requestFirst(endpoints, async response => {
    if (response.status === 204) return null;
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = await response.json() as { version?: string };
    if (!body.version) throw new Error('unusable');
    return body.version;
  }, undefined, fakeFetch).then(value => ({ value }), error => ({ error }));
  return { ...result, asked: asked.length } as { value?: string | null; error?: unknown; asked: number };
}

const ok = json({ version: '2.0.0' });
assert.deepEqual(await run(ok, offline), { value: '2.0.0', asked: 1 });
assert.deepEqual(await run(none, ok), { value: null, asked: 1 }, '"no update" is final');
for (const broken of [offline, slow, json({}, 502), json({}), () => new Response('<html>')] as Reply[]) {
  assert.deepEqual(await run(broken, ok), { value: '2.0.0', asked: 2 });
}
assert.deepEqual(await run(slow, none), { value: null, asked: 2 });
const bothSlow = await run(slow, slow);
assert.ok(bothSlow.error instanceof ApiTimeoutError);
assert.equal(((await run(slow, json({}, 503))).error as Error).message, 'status 503');
console.log('api request ok');
