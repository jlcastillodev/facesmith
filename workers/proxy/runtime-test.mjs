import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve('wrangler/package.json'));
const { Miniflare } = wranglerRequire('miniflare');
const workerSource = await readFile(process.env.WORKER_BUNDLE, 'utf8');
const script = `${workerSource.replace('export {\n  Quota,\n  src_default as default\n};', '')}\nexport { Quota };\nexport default { async fetch(request, env) { return env.QUOTA.get(env.QUOTA.idFromName('global')).fetch(request); } };`;

test('SQLite Durable Object serializes real concurrent requests', async () => {
  const mf = new Miniflare({ modules: true, script, compatibilityDate: '2024-10-01', durableObjects: { QUOTA: { className: 'Quota', useSQLite: true } } });
  try {
    const reserve = visitor => mf.dispatchFetch('http://localhost/reserve', { method: 'POST', body: JSON.stringify({ visitor }) }).then(r => r.json());
    const same = await Promise.all(Array.from({ length: 30 }, () => reserve('one')));
    assert.equal(same.filter(x => x.result === 'allowed').length, 5);
    const many = await Promise.all(Array.from({ length: 110 }, (_, i) => reserve(`visitor-${i}`)));
    assert.equal(many.filter(x => x.result === 'allowed').length, 95);
    assert.equal(many.filter(x => x.result === 'global').length, 15);
  } finally { await mf.dispose(); }
});
