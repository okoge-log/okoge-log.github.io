import { siteConfig } from '../config/site';
import { characterAffiliationNote } from '../lib/character-affiliation';
import { normalizeCharacters } from '../lib/characters';
import { escapeHtml, richText } from '../lib/rich-text';
import { withBase } from '../lib/url';

const noteTriggerHtml = (name: string, note: string): string => {
  if (!note) return escapeHtml(name);
  return `<span data-note-trigger="1" data-note-title="${escapeHtml(name)}" data-note-body="${escapeHtml(note)}" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="c-note-pop" class="cursor-help rounded-sm underline decoration-stone-400 decoration-dotted underline-offset-4 hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-500">${escapeHtml(name)}<span class="sr-only">（説明）</span></span>`;
};

const characterIdFromPath = (pathname: string): string => {
  const match = pathname.match(/\/characters\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : '';
};

const setHidden = (el: HTMLElement | null, hidden: boolean) => {
  if (!el) return;
  el.hidden = hidden;
  el.classList.toggle('hidden', hidden);
};

/** 作業環境のキャラクター詳細は、保存直後の JSON で備考と所属先を描き直す */
export async function initLiveCharacter(): Promise<void> {
  if (typeof window === 'undefined' || siteConfig.channel !== 'work') return;
  const id = characterIdFromPath(location.pathname);
  if (!id) return;

  let rows: unknown;
  try {
    const res = await fetch(withBase('/data/characters.json'), { cache: 'no-store' });
    if (!res.ok) return;
    rows = await res.json();
  } catch {
    return;
  }

  const entry = normalizeCharacters(rows).find((row) => row.id === id);
  if (!entry) return;

  const romaji = document.getElementById('c-romaji');
  if (romaji) {
    romaji.textContent = entry.romaji;
    setHidden(romaji, !entry.romaji);
  }

  const noteSection = document.getElementById('c-note-section');
  const noteBody = document.getElementById('c-note-body');
  if (noteSection && noteBody) {
    const note = entry.note.trim();
    noteBody.innerHTML = note ? richText(note) : '';
    setHidden(noteSection, !note);
  }

  const affiliation = document.getElementById('c-affiliation');
  const affiliationValue = affiliation?.querySelector<HTMLElement>('dd .copy-text');
  if (affiliation && affiliationValue) {
    const name = entry.otherAffiliation.trim();
    const note = characterAffiliationNote(entry);
    affiliationValue.innerHTML = note ? noteTriggerHtml(name, note) : escapeHtml(name);
    setHidden(affiliation, !name);
  }

  const preference = document.getElementById('c-preference-sheet');
  if (preference) preference.dataset.characterName = entry.name;
}
