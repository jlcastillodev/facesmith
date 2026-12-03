import { useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';
import { CATEGORIES, type PromptCategory } from '@/lib/prompts/categories';
import { buildGenerationPlan, generateAvatars } from '@/lib/generate';
import { downloadDataUrl } from '@/lib/download';
import { CategoryPicker } from './CategoryPicker';
import { AvatarCard } from './AvatarCard';
import { GeneratedGrid } from './GeneratedGrid';
import { DownloadAll } from './DownloadAll';
import { config } from '@/lib/config';

const COLLECTION_KEY = 'facesmith.avatar-collection.v1';

declare global { interface Window { turnstile?: { render: (element: HTMLElement, options: Record<string, unknown>) => string; reset: (id: string) => void; remove: (id: string) => void } } }

export interface PromptTunerProps {
  categories?: PromptCategory[];
  defaultPrompt?: string;
  defaultCategoryId?: string;
}

export const PromptTuner: FC<PromptTunerProps> = ({
  categories = CATEGORIES,
  defaultPrompt = 'Original hero portrait, confident expression',
  defaultCategoryId = CATEGORIES[0]?.id ?? 'painterly',
}) => {
  const [categoryId, setCategoryId] = useState(defaultCategoryId);
  const [promptInput, setPromptInput] = useState(defaultPrompt);

  // plan always reflects current form state
  const plan = useMemo(() => buildGenerationPlan(promptInput, categoryId), [promptInput, categoryId]);

  // preview image shown in the card (starts with placeholder, replaced if proxy succeeds)
  const [previewImage, setPreviewImage] = useState<string>(plan.placeholderImage);
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [phase, setPhase] = useState<'idle' | 'generating' | 'ready' | 'error'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const [token, setToken] = useState('');
  const packSize = 5;
  const widget = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string>();
  const storageReadable = useRef(true);
  const restoredCollection = useRef(false);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COLLECTION_KEY);
      if (!saved) return;
      const parsed: unknown = JSON.parse(saved);
      if (!Array.isArray(parsed) || !parsed.every((image) => typeof image === 'string' && /^data:image\/jpeg;base64,/.test(image))) throw new Error('Invalid collection');
      if (parsed.length) {
        restoredCollection.current = true;
        setGeneratedImages(parsed);
        setPreviewImage(parsed[parsed.length - 1]);
        setPhase('ready');
        setStatusMessage(`${parsed.length} avatar${parsed.length === 1 ? '' : 's'} restored from this browser.`);
      }
    } catch {
      storageReadable.current = false;
      setStorageWarning('Your saved collection could not be loaded. Download any new images before closing this page.');
    }
  }, []);
  useEffect(() => {
    const sitekey = config.siteKey;
    if (!sitekey || !widget.current) return;
    let active = true;
    const render = () => {
      if (active && widget.current && window.turnstile && !widgetId.current) widgetId.current = window.turnstile.render(widget.current, {
        sitekey, callback: (value: string) => setToken(value), 'expired-callback': () => setToken(''), 'error-callback': () => setToken(''),
      });
    };
    let script = document.querySelector<HTMLScriptElement>('script[data-turnstile]');
    if (!script) { script = document.createElement('script'); script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; script.async = true; script.dataset.turnstile = 'true'; document.head.appendChild(script); }
    script.addEventListener('load', render); render();
    return () => { active = false; script?.removeEventListener('load', render); if (widgetId.current) window.turnstile?.remove(widgetId.current); widgetId.current = undefined; };
  }, []);

  const isGenerating = phase === 'generating';

  // keep placeholder in sync when no successful batch exists
  useEffect(() => {
    if (restoredCollection.current || phase === 'ready' || generatedImages.length > 0) {
      return;
    }

    setPreviewImage(plan.placeholderImage);
  }, [generatedImages.length, phase, plan.placeholderImage]);

  const handleGenerate = useCallback(async () => {
    setPhase('generating');
    setStatusMessage('Generating…');
    try {
      let collection = [...generatedImages];
      let received = 0;
      const addImage = (image: string) => {
        received += 1;
        collection = [...collection, image];
        setGeneratedImages(collection);
        setPreviewImage(image);
        setStatusMessage(`Generated ${received} of ${packSize} avatars.`);
        try {
          if (!storageReadable.current) throw new Error('Saved collection unavailable');
          window.localStorage.setItem(COLLECTION_KEY, JSON.stringify(collection));
          setStorageWarning('');
        } catch {
          setStorageWarning('Your latest images could not be saved in this browser. Download your collection before closing or reloading this page.');
        }
      };
      const result = await generateAvatars(plan, { token, count: packSize, onImage: addImage });

      if (result.usedProxy && result.images.length > 0) {
        if (!received) result.images.forEach(addImage);
        setPhase('ready');
        setStatusMessage(`${collection.length} avatar${collection.length === 1 ? '' : 's'} in your collection.`);

        return;
      }

      setPhase('error');
      setStatusMessage('Generation is unavailable.');
    } catch (error) {
      setPhase('error');
      setStatusMessage(error instanceof Error ? error.message : 'Generation is unavailable.');
    } finally {
      setToken('');
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    }
  }, [generatedImages, packSize, plan, token]);

  const handleDownloadOne = useCallback(
    (index: number) => {
      const image = generatedImages[index];
      if (!image) {
        return;
      }

      downloadDataUrl(image, `facesmith-${index + 1}.jpg`);
    },
    [generatedImages],
  );

  const handleImageClick = useCallback(
    (index: number) => {
      const image = generatedImages[index];
      if (image) {
        setPreviewImage(image);
      }
    },
    [generatedImages],
  );

  const handleRemove = useCallback((index: number) => {
    if (!generatedImages[index] || !window.confirm('Remove this avatar from your collection? This cannot be undone.')) return;
    const remaining = generatedImages.filter((_, position) => position !== index);
    try {
      if (!storageReadable.current) throw new Error('Saved collection unavailable');
      window.localStorage.setItem(COLLECTION_KEY, JSON.stringify(remaining));
    } catch {
      setStorageWarning('The avatar could not be removed from browser storage. Your collection has not changed.');
      return;
    }
    setGeneratedImages(remaining);
    setStorageWarning('');
    if (previewImage === generatedImages[index]) setPreviewImage(remaining[remaining.length - 1] ?? plan.placeholderImage);
    if (!remaining.length) { restoredCollection.current = false; setPhase('idle'); }
    setStatusMessage(remaining.length ? `${remaining.length} avatar${remaining.length === 1 ? '' : 's'} in your collection.` : 'Avatar removed. Your collection is empty.');
  }, [generatedImages, plan.placeholderImage, previewImage]);

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[360px_1fr] xl:grid-cols-[400px_1fr]">
        <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-lg text-slate-900 dark:text-slate-100">Prompt designer</h2>
          <CategoryPicker categories={categories} value={categoryId} onChange={setCategoryId} />
          <label className="flex flex-col gap-2 text-sm text-slate-600 dark:text-slate-300">
            Description
            <textarea
              value={promptInput}
              onChange={(event) => setPromptInput(event.target.value)}
              rows={4}
              spellCheck="false"
              disabled={isGenerating}
              className="min-h-[120px] rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-primary focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </label>
          <div ref={widget} />
          {!config.siteKey && <p>Generation is not configured.</p>}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || !token}
            aria-label="Generate avatars"
            className="w-full rounded-md bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 hover:bg-blue-700 dark:focus-visible:ring-offset-slate-900"
          >
            {isGenerating ? 'Generating...' : 'Generate 5 avatars'}
          </button>
          <p className="text-xs text-slate-500 dark:text-slate-400">Five avatars per pack, shown one at a time. The public service allows five per visitor per day; removing an image does not reset the limit.</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Please avoid copyrighted characters, trademarks, and likenesses without permission. Automated checks cannot guarantee rights clearance.
          </p>
        </section>

        <div className="flex flex-col gap-4">
          <AvatarCard
            image={previewImage}
            prompt={plan.safePrompt}
            category={plan.category}
            flaggedTerms={plan.flaggedTerms}
            loading={isGenerating}
            statusMessage={statusMessage}
          />
          {storageWarning && <p role="alert" className="rounded-md bg-amber-100 p-3 text-sm text-amber-900">{storageWarning}</p>}
          {generatedImages.length > 0 && <p className="text-xs text-slate-500">Your collection is stored in this browser on this device. Download it for a backup.</p>}
          {generatedImages.length > 0 ? (
            <>
              <GeneratedGrid
                images={generatedImages}
                onDownload={handleDownloadOne}
                onRemove={handleRemove}
                onImageClick={handleImageClick}
                showDownloads={!isGenerating}
              />
              {!isGenerating && (
                <div className="flex justify-center gap-3">
                  <DownloadAll
                    items={generatedImages.map((img, index) => ({
                      filename: `facesmith-${index + 1}.jpg`,
                      dataUrl: img
                    }))}
                  />
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </>
  );
};

export default PromptTuner;
