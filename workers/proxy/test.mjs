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

test('worker verifies challenge, applies quota and returns JPEG', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'site.example' });
  try {
    const quota = makeQuota();
    let calls = 0;
    const env = { TURNSTILE_SECRET: 'test-secret', ALLOWED_ORIGINS: 'https://site.example', QUOTA: { idFromName: () => 'id', get: () => ({ fetch: (url, init) => quota.fetch(new Request(url, init)) }) }, AI: { run: async () => { calls++; return { image: '/9j/2Q==' }; } } };
    const request = (origin = 'https://site.example') => new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'original portrait', token: 'test' }) });
    assert.equal((await worker.fetch(request('https://evil.example'), env)).status, 403);
    const responses = await Promise.all(Array.from({ length: 7 }, () => worker.fetch(request(), env)));
    assert.equal(responses.filter(r => r.status === 200).length, 5);
    assert.equal(responses.filter(r => r.status === 429).length, 2);
    assert.equal(calls, 5);
    assert.equal(responses.find(r => r.status === 200).headers.get('content-type'), 'image/jpeg');
    assert.equal((await responses.find(r => r.status === 429).json()).error, 'visitor_quota');
    const newIp = new Request('https://worker.example/generate', { method: 'POST', headers: { Origin: 'https://site.example', 'CF-Connecting-IP': '192.0.2.2' }, body: JSON.stringify({ prompt: 'portrait', token: 'test' }) });
    env.AI.run = async () => { throw new Error('3036: account limited'); };
    const exhausted = await worker.fetch(newIp, env);
    assert.equal(exhausted.status, 429);
    assert.equal((await exhausted.json()).error, 'global_quota');
    globalThis.fetch = async () => Response.json({ success: false });
    assert.equal((await worker.fetch(request(), env)).status, 403);
    assert.equal(calls, 5);
  } finally { globalThis.fetch = originalFetch; }
});
