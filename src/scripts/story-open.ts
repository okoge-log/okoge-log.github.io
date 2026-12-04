import { OPEN_MODES, type OpenMode, isOpenMode, resolveOpenMode } from '../lib/story-search';
import { $ } from './list-ui';

const STORAGE_KEY = 'okoge-log:stories:open-mode';
const WINDOW_NAME = 'okoge-log-story';
const WINDOW_FEATURES = 'popup=yes,width=980,height=820,noopener,noreferrer';

const EMBED_STYLE = `
  body > header, body > footer, a[href="#main"], p:has(> #s-back) { display: none !important; }
  main { padding-top: 1rem !important; padding-bottom: 1rem !important; }
`;

const readSaved = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};
const save = (mode: OpenMode): void => {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    /* 保存できなくても動作には影響しない */
  }
};

/** 詳細ページを iframe に出すとき、ヘッダー・フッターを隠し、中のリンクは外側のウィンドウで開く */
function prepareEmbeddedPage(frame: HTMLIFrameElement): void {
  try {
    const doc = frame.contentDocument;
    if (!doc?.head || doc.getElementById('okoge-embed')) return;
    const style = doc.createElement('style');
    style.id = 'okoge-embed';
    style.textContent = EMBED_STYLE;
    doc.head.append(style);
    const base = doc.createElement('base');
    base.target = '_top';
    doc.head.prepend(base);
  } catch {
    /* 別オリジンなどで中身を触れないときは、そのまま表示する */
  }
}

/** ストーリーカード (a[data-story-open]) の開き方: ポップアップ / 別ウィンドウ / 同じ画面 */
export function initStoryOpener(): void {
  const dialog = $<HTMLDialogElement>('s-dialog');
  const frame = $<HTMLIFrameElement>('s-dialog-frame');
  const title = $('s-dialog-title');
  const modeEl = $('s-open-mode');
  const isDesktop = () => window.matchMedia('(min-width: 768px) and (pointer: fine)').matches;

  let mode: OpenMode = resolveOpenMode(readSaved(), isDesktop());
  let current = { href: '', name: '' };

  modeEl.insertAdjacentHTML(
    'beforeend',
    OPEN_MODES.map((m) => `<button type="button" class="chip !px-2.5 !py-1" data-mode="${m.value}" aria-pressed="false">${m.label}</button>`).join(''),
  );
  const paintMode = () => {
    for (const b of modeEl.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  };
  paintMode();
  modeEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
    if (!b || !isOpenMode(b.dataset.mode)) return;
    mode = b.dataset.mode;
    save(mode);
    paintMode();
  });

  const openWindow = (href: string) => {
    window.open(href, WINDOW_NAME, WINDOW_FEATURES);
  };
  const openSame = (href: string) => {
    location.href = href;
  };
  const closeDialog = () => {
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('close', () => {
    frame.removeAttribute('src');
  });
  const openPopup = (href: string, name: string) => {
    current = { href, name };
    title.textContent = name;
    frame.addEventListener('load', () => prepareEmbeddedPage(frame), { once: true });
    frame.src = href;
    if (!dialog.open) dialog.showModal();
  };

  $('s-dialog-window').addEventListener('click', () => {
    openWindow(current.href);
    closeDialog();
  });
  $('s-dialog-same').addEventListener('click', () => openSame(current.href));
  $('s-dialog-close').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeDialog();
  });

  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-story-open]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href') ?? '';
    if (!href) return;
    e.preventDefault();
    if (mode === 'popup') openPopup(href, a.dataset.storyName ?? '');
    else if (mode === 'window') openWindow(href);
    else openSame(href);
  });
}
