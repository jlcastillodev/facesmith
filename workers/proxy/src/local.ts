// Local development entry point. Production always uses index.ts and its real quota.
import worker from './index';

export default {
  async fetch(request: Request, env: any): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return new Response('Local development only', { status: 403 });
    const localQuota = { idFromName: () => 'local', get: () => ({ fetch: async () => Response.json({ result: 'allowed' }) }) };
    return worker.fetch(request, { AI: env.AI, TURNSTILE_SECRET: env.TURNSTILE_SECRET, ALLOWED_ORIGINS: 'http://localhost:4321', QUOTA: localQuota } as any);
  },
};
