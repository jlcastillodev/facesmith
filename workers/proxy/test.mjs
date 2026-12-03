import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { default: worker, Quota } = await import(pathToFileURL(process.env.WORKER_BUNDLE).href);

function storage() {
  const data = new Map();
  let queue = Promise.resolve();
  const api = {
    get: async key => data.get(key),
    put: async (key, value) => { data.set(key, value); },
    list: async () => new Map(data),
    delete: async keys => { for (const key of keys) data.delete(key); },
    transaction: fn => {
      const current = queue.then(() => fn(api));
      queue = current.then(() => {}, () => {});
      return current;
    },
  };
  return api;
}
const makeQuota = () => new Quota({ storage: storage() });
const reserve = (quota, visitor) => quota.fetch(new Request('https://quota/reserve', { method: 'POST', body: JSON.stringify({ visitor }) })).then(r => r.json());

test('concurrent reservations enforce visitor and global limits', async () => {
  const quota = makeQuota();
  const oneVisitor = await Promise.all(Array.from({ length: 20 }, () => reserve(quota, 'one')));
  assert.equal(oneVisitor.filter(x => x.result === 'allowed').length, 5);
  const rest = await Promise.all(Array.from({ length: 120 }, (_, i) => reserve(quota, `visitor-${i}`)));
  assert.equal(rest.filter(x => x.result === 'allowed').length, 95);
  assert.equal(rest.filter(x => x.result === 'global').length, 25);
});

test('a partially available quota yields images before reporting exhaustion', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'site.example' });
  try {
    const quota = makeQuota();
    let reservations = 0;
    const env = { TURNSTILE_SECRET: 'secret', ALLOWED_ORIGINS: 'https://site.example', QUOTA: { idFromName: () => 'id', get: () => ({ fetch: async (url, init) => { reservations++; return reservations <= 2 ? Response.json({ result: 'allowed' }) : Response.json({ result: 'visitor' }); } }) }, AI: { run: async () => ({ image: '/9j/2Q==' }) } };
    const request = new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: 'https://site.example', 'CF-Connecting-IP': '192.0.2.3' }, body: JSON.stringify({ prompt: 'portrait', token: 'test', count: 5 }) });
    const response = await worker.fetch(request, env);
    const events = (await response.text()).trim().split('\n').map(JSON.parse);
    assert.deepEqual(events.map(x => x.type), ['image', 'image', 'error']);
    assert.equal(events.at(-1).error, 'visitor_quota');
  } finally { globalThis.fetch = originalFetch; }
});

test('reports temporary model capacity without logging prompt or provider message', async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const logs = [];
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'site.example' });
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const env = { TURNSTILE_SECRET: 'private-secret', ALLOWED_ORIGINS: 'https://site.example', QUOTA: { idFromName: () => 'id', get: () => ({ fetch: async () => Response.json({ result: 'allowed' }) }) }, AI: { run: async () => { throw new Error('3040 provider diagnostic private prompt'); } } };
    const request = new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: 'https://site.example', 'CF-Connecting-IP': '192.0.2.3' }, body: JSON.stringify({ prompt: 'private prompt', token: 'test', count: 5 }) });
    const response = await worker.fetch(request, env);
    assert.equal(JSON.parse((await response.text()).trim()).error, 'model_busy');
    assert.equal(JSON.parse(logs[0]).code, '3040');
    assert.equal(logs.join(' ').includes('private'), false);
  } finally { globalThis.fetch = originalFetch; console.error = originalError; }
});

test('worker streams a pack and enforces quota', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'site.example' });
  try {
    const quota = makeQuota();
    let calls = 0;
    const env = { TURNSTILE_SECRET: 'test-secret', ALLOWED_ORIGINS: 'https://site.example', QUOTA: { idFromName: () => 'id', get: () => ({ fetch: (url, init) => quota.fetch(new Request(url, init)) }) }, AI: { run: async () => { calls++; return { image: '/9j/2Q==' }; } } };
    const request = (origin = 'https://site.example') => new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'original portrait', token: 'test', count: 5 }) });
    assert.equal((await worker.fetch(request('https://evil.example'), env)).status, 403);
    const response = await worker.fetch(request(), env);
    const events = (await response.text()).trim().split('\n').map(JSON.parse);
    assert.equal(events.filter(x => x.type === 'image').length, 5);
    assert.equal(events.at(-1).type, 'done');
    assert.equal(calls, 5);
    assert.equal(response.headers.get('content-type'), 'application/x-ndjson');
    const limited = await worker.fetch(request(), env);
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error, 'visitor_quota');
    const newIp = new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: 'https://site.example', 'CF-Connecting-IP': '192.0.2.2' }, body: JSON.stringify({ prompt: 'portrait', token: 'test', count: 1 }) });
    env.AI.run = async () => { throw new Error('3036: account limited'); };
    const exhausted = await worker.fetch(newIp, env);
    assert.equal(JSON.parse((await exhausted.text()).trim()).error, 'global_quota');
    globalThis.fetch = async () => Response.json({ success: false });
    assert.equal((await worker.fetch(request(), env)).status, 403);
    assert.equal(calls, 5);
  } finally { globalThis.fetch = originalFetch; }
});
