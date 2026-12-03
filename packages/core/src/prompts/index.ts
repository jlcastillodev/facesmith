export interface PromptCategory {
  id: string;
  label: string;
  description: string;
  promptTemplate: (prompt: string) => string;
}

export const CATEGORIES: PromptCategory[] = [
  {
    id: 'painterly',
    label: 'Painterly',
    description: 'Hand-painted aesthetic with rich textures and soft lighting.',
    promptTemplate: (prompt) => `${prompt}, painterly digital art, volumetric lighting`
  },
  {
    id: 'synthwave',
    label: 'Synthwave',
    description: 'Retro-futuristic neon palette and sharp contrast.',
    promptTemplate: (prompt) => `${prompt}, synthwave grid background, neon lighting`
  },
  {
    id: 'line-art',
    label: 'Line Art',
    description: 'Minimal monochrome illustration with clean lines.',
    promptTemplate: (prompt) => `${prompt}, high contrast line art, white background`
  },
  {
    id: 'clay',
    label: 'Clay Render',
    description: 'Soft 3D clay render with subtle shadows.',
    promptTemplate: (prompt) => `${prompt}, 3d clay render, studio softbox lighting`
  },
  {
    id: 'manga', label: 'Manga', description: 'Expressive black-and-white manga illustration.',
    promptTemplate: (prompt) => `${prompt}, original manga portrait, expressive ink linework, screentone shading, monochrome`
  },
  {
    id: 'anime', label: 'Anime', description: 'Vibrant anime-inspired character portrait.',
    promptTemplate: (prompt) => `${prompt}, original anime character portrait, expressive eyes, cel shading, vibrant palette`
  },
  {
    id: 'pixel', label: 'Pixel Art', description: 'Retro pixel-art portrait with a limited palette.',
    promptTemplate: (prompt) => `${prompt}, original pixel art avatar, crisp pixel edges, limited palette, retro game portrait`
  },
  {
    id: 'fantasy', label: 'Fantasy', description: 'Illustrated fantasy character with atmospheric lighting.',
    promptTemplate: (prompt) => `${prompt}, original fantasy character portrait, detailed illustration, atmospheric lighting`
  },
  {
    id: 'comic', label: 'Comic', description: 'Bold graphic-novel illustration with inked contours.',
    promptTemplate: (prompt) => `${prompt}, original comic book character portrait, bold ink contours, graphic shading`
  },
  {
    id: 'photo', label: 'Photorealistic', description: 'A realistic fictional portrait with studio lighting.',
    promptTemplate: (prompt) => `${prompt}, fictional character, photorealistic headshot, studio lighting, neutral background`
  }
];

export const getCategoryById = (id: string): PromptCategory =>
  CATEGORIES.find((category) => category.id === id) ?? CATEGORIES[0];
