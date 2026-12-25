import { siteConfig } from '../config/site';
import { buildGallery, loadWorkPrivateIndexes } from '../lib/image-visibility';
import { gallerySignature, renderLiveGallerySection } from '../lib/live-gallery';
import { withBase } from '../lib/url';

const DATA_FILE: Record<string, string> = {
  series: 'series.json',
  stories: 'stories.json',
  costumes: 'costumes.json',
  documents: 'documents.json',
  cards: 'cards.json',
  manga: 'manga.json',
};

async function livePublicImages(db: string, id: string, fallback: Record<string, string>): Promise<Record<string, string>> {
  const file = DATA_FILE[db];
  if (!file) return fallback;
  try {
    const res = await fetch(withBase(`/data/${file}`), { cache: 'no-store' });
    if (!res.ok) return fallback;
    const rows = await res.json();
    if (!Array.isArray(rows)) return fallback;
    const row = rows.find((item) => item && typeof item === 'object' && String((item as { id?: string }).id) === id) as
      | { publicImages?: Record<string, string> }
      | undefined;
    if (!row) return fallback;
    return row.publicImages && typeof row.publicImages === 'object' ? row.publicImages : {};
  } catch {
    return fallback;
  }
}

export async function refreshLiveGalleries(root: ParentNode = document): Promise<void> {
  if (typeof window === 'undefined' || siteConfig.channel !== 'work') return;
  const sections = [...root.querySelectorAll<HTMLElement>('[data-live-gallery]')];
  if (!sections.length) return;
  const dbs = [...new Set(sections.map((section) => section.dataset.galleryDb || '').filter(Boolean))];
  await loadWorkPrivateIndexes(dbs);
  await Promise.all(
    sections.map(async (section) => {
      const db = section.dataset.galleryDb || '';
      const id = section.dataset.galleryId || '';
      if (!db || !id) return;
      let fallback: Record<string, string> = {};
      try {
        fallback = JSON.parse(section.dataset.publicImages || '{}') as Record<string, string>;
      } catch {
        fallback = {};
      }
      const publicImages = await livePublicImages(db, id, fallback);
      const images = buildGallery({ db, id, publicImages });
      const current = section.dataset.gallerySignature || '';
      const next = gallerySignature(images);
      if (current === next && (images.length === 0) === section.hidden) return;
      renderLiveGallerySection(section, images, {
        alt: section.dataset.galleryTitle || '',
        heading: section.dataset.galleryHeading || '画像',
        placeholder: section.dataset.galleryPlaceholder || '',
        frameClass: section.dataset.galleryFrame || 'w-full max-w-3xl',
        imageClass: section.dataset.galleryImage || 'block h-auto max-w-full',
        columns: Number(section.dataset.galleryColumns) === 2 ? 2 : 1,
      });
      section.dataset.gallerySignature = next;
      section.dataset.publicImages = JSON.stringify(publicImages);
    }),
  );
}
