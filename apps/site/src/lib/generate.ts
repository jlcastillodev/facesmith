import { cleanPrompt } from './safety/ip-safety';
import { getCategoryById, type PromptCategory } from './prompts/categories';
import { config } from '@/lib/config';

export interface GenerationPlan { safePrompt: string; flaggedTerms: string[]; category: PromptCategory; placeholderImage: string }
export interface AvatarGenerationOptions { token: string }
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
    body: JSON.stringify({ prompt: plan.safePrompt, token: options.token }),
  });
  if (!response.ok) {
    if (response.status === 429) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(body.error === 'visitor_quota' ? 'You have reached your daily limit of 5 images. Please return after 00:00 UTC.' : 'The shared daily quota is exhausted. Please return after 00:00 UTC.');
    }
    throw new Error('Generation is temporarily unavailable.');
  }
  if (!response.headers.get('Content-Type')?.startsWith('image/jpeg')) throw new Error('Invalid image response.');
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
  });
  return { images: [dataUrl], usedProxy: true };
};

export const buildGenerationPlan = (rawPrompt: string, categoryId: string): GenerationPlan => {
  const category = getCategoryById(categoryId);
  const safety = cleanPrompt(rawPrompt, category.label);
  return { safePrompt: category.promptTemplate(safety.prompt), flaggedTerms: safety.flaggedTerms, category, placeholderImage: `${config.baseUrl}facesmithLogo.png` };
};
