import { cleanPrompt } from './safety/ip-safety';
import { getCategoryById, type PromptCategory } from './prompts/categories';
import { config } from '@/lib/config';
import { resizeAvatar } from '@/lib/resize-avatar';

export interface GenerationPlan { safePrompt: string; flaggedTerms: string[]; category: PromptCategory; placeholderImage: string }
export interface AvatarGenerationOptions { token: string; count: number; onImage?: (image: string) => void }
export interface AvatarGenerationResult { images: string[]; usedProxy: boolean }

// Kept for compatibility with the legacy response parser tests.
export const __testing = { normaliseImages: (payload: unknown): string[] => {
  const images = (payload as { images?: unknown })?.images;
  return Array.isArray(images) ? images.filter((v): v is string => typeof v === 'string').map(v => v.trim()).filter(Boolean).map(v => v.startsWith('data:') ? v : `data:image/png;base64,${v}`) : [];
} };

export const generateAvatars = async (plan: GenerationPlan, options: AvatarGenerationOptions): Promise<AvatarGenerationResult> => {
  const apiUrl = config.apiUrl.trim().replace(/\/+$/, '');
  if (!apiUrl) throw new Error('Generation is not configured.');
  const response = await fetch(`${apiUrl}/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
    body: JSON.stringify({ prompt: plan.safePrompt, token: options.token, count: options.count }),
  });
  if (!response.ok) {
    if (response.status === 429) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(body.error === 'visitor_quota' ? 'You have reached your daily limit of 5 images. Please return after 00:00 UTC.' : 'The shared daily quota is exhausted. Please return after 00:00 UTC.');
    }
    throw new Error('Generation is temporarily unavailable.');
  }
  if (!response.headers.get('Content-Type')?.startsWith('application/x-ndjson') || !response.body) throw new Error('Invalid image response.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const images: string[] = [];
  let pending = '';
  let completed = false;
  while (true) {
    const chunk = await reader.read();
    pending += decoder.decode(chunk.value, { stream: !chunk.done });
    const lines = pending.split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as { type?: string; image?: string; error?: string };
      if (event.type === 'image' && typeof event.image === 'string' && /^[A-Za-z0-9+/=]+$/.test(event.image)) {
        const image = await resizeAvatar(`data:image/jpeg;base64,${event.image}`);
        images.push(image);
        options.onImage?.(image);
      } else if (event.type === 'error') {
        throw new Error(event.error === 'visitor_quota' ? 'Daily visitor limit reached. Your generated avatars are saved.' : event.error === 'global_quota' ? 'Shared daily quota exhausted. Your generated avatars are saved.' : event.error === 'model_busy' ? 'The image model is temporarily busy. Your generated avatars are saved; try again later.' : 'Generation stopped. Your generated avatars are saved.');
      } else if (event.type === 'done') completed = true;
      else throw new Error('Invalid generation response.');
    }
    if (chunk.done) break;
  }
  if (!completed || pending.trim()) throw new Error('Generation interrupted. Your generated avatars are saved.');
  return { images, usedProxy: true };
};

export const buildGenerationPlan = (rawPrompt: string, categoryId: string): GenerationPlan => {
  const category = getCategoryById(categoryId);
  const safety = cleanPrompt(rawPrompt, category.label);
  return { safePrompt: category.promptTemplate(safety.prompt), flaggedTerms: safety.flaggedTerms, category, placeholderImage: `${config.baseUrl}facesmithLogo.png` };
};
