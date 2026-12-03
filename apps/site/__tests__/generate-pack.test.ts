import { TextDecoder, TextEncoder } from 'node:util';
import { buildGenerationPlan, generateAvatars } from '../src/lib/generate';

jest.mock('../src/lib/resize-avatar', () => ({ resizeAvatar: async (image: string) => image }));

it('parses fragmented stream records and delivers each image progressively', async () => {
  const originalDecoder = global.TextDecoder;
  const originalFetch = global.fetch;
  Object.assign(global, { TextDecoder });
  const encoder = new TextEncoder();
  const chunks = ['{"type":"image","im', 'age":"YQ=="}\n{"type":"image","image":"Yg=="}\n', '{"type":"done","count":2}\n'].map(s => encoder.encode(s));
  let position = 0;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => 'application/x-ndjson' }, body: { getReader: () => ({ read: async () => position < chunks.length ? { done: false, value: chunks[position++] } : { done: true } }) } });
  try {
    const onImage = jest.fn();
    const result = await generateAvatars(buildGenerationPlan('portrait', 'painterly'), { token: 'token', count: 2, onImage });
    expect(onImage.mock.calls.map(call => call[0])).toEqual(['data:image/jpeg;base64,YQ==', 'data:image/jpeg;base64,Yg==']);
    expect(result.images).toHaveLength(2);
  } finally { global.TextDecoder = originalDecoder; global.fetch = originalFetch; }
});
