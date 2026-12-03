import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { default: worker } = await import(pathToFileURL(process.env.WORKER_BUNDLE).href);

test('local entry blocks public hosts and permits multiple local packs', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, hostname: 'localhost' });
  let calls = 0;
  const env = { TURNSTILE_SECRET: 'test', AI: { run: async () => { calls++; return { image: '/9j/2Q==' }; } } };
  const request = host => new Request(`http://${host}/generate`, { method: 'POST', headers: { Origin: 'http://localhost:4321', 'CF-Connecting-IP': '127.0.0.1' }, body: JSON.stringify({ prompt: 'portrait', token: 'test', count: 5 }) });
  try {
    assert.equal((await worker.fetch(request('example.com'), env)).status, 403);
    for (let i = 0; i < 2; i++) {
      const response = await worker.fetch(request('localhost:8896'), env);
      const events = (await response.text()).trim().split('\n').map(JSON.parse);
      assert.equal(events.filter(x => x.type === 'image').length, 5);
    }
    assert.equal(calls, 10);
  } finally { globalThis.fetch = originalFetch; }
});
