interface Env {
  AI: { run(model: string, input: { prompt: string }): Promise<{ image?: string }> };
  TURNSTILE_SECRET: string;
  ALLOWED_ORIGINS: string;
  QUOTA: DurableObjectNamespace;
}
import { detectBlocklistedTerms } from '../../../packages/core/src/safety/index';

const MODEL = '@cf/black-forest-labs/flux-1-schnell';
const json = (body: object, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers });

// A single object serializes reservations across all Worker locations.
export class Quota {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const { visitor } = await request.json() as { visitor: string };
    const day = new Date().toISOString().slice(0, 10);
    const allowed = await this.state.storage.transaction(async (storage) => {
      const lastDay = await storage.get<string>('day');
      if (lastDay !== day) {
        const previous = await storage.list();
        if (previous.size) await storage.delete([...previous.keys()]);
        await storage.put('day', day);
      }
      const globalKey = `global:${day}`;
      const visitorKey = `visitor:${day}:${visitor}`;
      const globalCount = await storage.get<number>(globalKey) ?? 0;
      const visitorCount = await storage.get<number>(visitorKey) ?? 0;
      if (globalCount >= 100) return 'global';
      if (visitorCount >= 5) return 'visitor';
      await storage.put(globalKey, globalCount + 1);
      await storage.put(visitorKey, visitorCount + 1);
      return 'allowed';
    });
    return json({ result: allowed });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!origin || !allowed.includes(origin)) return json({ error: 'Forbidden' }, 403);
    const cors = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } });
    if (new URL(request.url).pathname !== '/generate' || request.method !== 'POST') return json({ error: 'Not found' }, 404, cors);
    if (!env.TURNSTILE_SECRET || !env.QUOTA || !env.AI) return json({ error: 'Service unavailable' }, 503, cors);
    if (Number(request.headers.get('Content-Length') || 0) > 8192) return json({ error: 'Request too large' }, 413, cors);
    try {
      if (!request.body) return json({ error: 'Invalid request' }, 400, cors);
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > 8192) { await reader.cancel(); return json({ error: 'Request too large' }, 413, cors); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      const text = new TextDecoder().decode(bytes);
      const body = JSON.parse(text) as { prompt?: unknown; token?: unknown; count?: unknown };
      if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 1000 || typeof body.token !== 'string' || body.token.length > 2048) return json({ error: 'Invalid request' }, 400, cors);
      if (!Number.isInteger(body.count) || (body.count as number) < 1 || (body.count as number) > 5) return json({ error: 'Invalid count' }, 400, cors);
      if (detectBlocklistedTerms(body.prompt).length) return json({ error: 'Prompt contains a restricted reference' }, 400, cors);
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return json({ error: 'Service unavailable' }, 503, cors);
      const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: body.token, remoteip: ip }),
      });
      const result = await verification.json() as { success?: boolean; hostname?: string };
      if (!verification.ok || !result.success || result.hostname !== new URL(origin).hostname) return json({ error: 'Verification failed' }, 403, cors);
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${env.TURNSTILE_SECRET}:${new Date().toISOString().slice(0, 10)}:${ip}`));
      const visitor = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const quota = env.QUOTA.get(env.QUOTA.idFromName('global'));
      const reserve = async () => {
        const response = await quota.fetch('https://quota/reserve', { method: 'POST', body: JSON.stringify({ visitor }) });
        if (!response.ok) throw new Error('Quota unavailable');
        const value = (await response.json() as { result: string }).result;
        if (!['allowed', 'global', 'visitor'].includes(value)) throw new Error('Quota unavailable');
        return value;
      };
      const first = await reserve();
      if (first !== 'allowed') return json({ error: first === 'global' ? 'global_quota' : 'visitor_quota' }, 429, cors);
      const prompt = body.prompt.trim();
      const count = body.count as number;
      const encoder = new TextEncoder();
      let generated = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          let stage: 'quota' | 'inference' = 'quota';
          try {
            if (generated > 0) {
              const next = await reserve();
              if (next !== 'allowed') { controller.enqueue(encoder.encode(JSON.stringify({ type: 'error', error: next === 'global' ? 'global_quota' : 'visitor_quota' }) + '\n')); controller.close(); return; }
            }
            stage = 'inference';
            const image = await env.AI.run(MODEL, { prompt });
            if (typeof image.image !== 'string' || !image.image) throw new Error('Invalid image');
            generated++;
            controller.enqueue(encoder.encode(JSON.stringify({ type: 'image', image: image.image }) + '\n'));
            if (generated === count) { controller.enqueue(encoder.encode(JSON.stringify({ type: 'done', count: generated }) + '\n')); controller.close(); }
          } catch (error) {
            const code = (error as { code?: unknown })?.code;
            const exhausted = String(code) === '3036' || (error instanceof Error && /\b3036\b/.test(error.message));
            const numericCode = /^\d{4}$/.test(String(code)) ? String(code) : error instanceof Error ? error.message.match(/\b(?:3\d{3}|5\d{3}|7\d{3})\b/)?.[0] : undefined;
            const message = error instanceof Error ? error.message : '';
            const kind = message === 'Invalid image' ? 'invalid_image' : /cannot perform i\/o|different request/i.test(message) ? 'io_context' : /capacity|busy/i.test(message) ? 'capacity' : /timeout|timed out|deadline/i.test(message) ? 'timeout' : /disconnected|cancelled|aborted/i.test(message) ? 'disconnected' : 'unknown';
            const errorType = error instanceof TypeError ? 'TypeError' : error instanceof Error ? 'Error' : 'non_error';
            console.error(JSON.stringify({ event: 'avatar_pack_failed', stage, code: numericCode ?? 'unknown', kind, errorType, generated }));
            controller.enqueue(encoder.encode(JSON.stringify({ type: 'error', error: exhausted ? 'global_quota' : numericCode === '3040' ? 'model_busy' : 'generation_failed' }) + '\n'));
            controller.close();
          }
        },
      });
      return new Response(stream, { headers: { ...cors, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    } catch {
      return json({ error: 'Generation unavailable' }, 503, cors);
    }
  },
};
