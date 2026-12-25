import { OPEN_MODES, type OpenMode, isOpenMode, resolveOpenMode } from '../lib/detail-open';
import { $ } from './list-ui';

const STORAGE_KEY = 'okoge-log:detail-open-mode';
/** ストーリー一覧だけにあった頃の保存キー。未移行の選択を引き継ぐ */
const LEGACY_KEY = 'okoge-log:stories:open-mode';
const WINDOW_NAME = 'okoge-log-detail';
const WINDOW_FEATURES = 'popup=yes,width=980,height=820,noopener,noreferrer';
const OPEN_LINK = 'a[data-detail-open], a[data-story-open]';

const EMBED_STYLE = `
  body > header, body > footer, a[href="#main"], .detail-back, p:has(> #s-back), p:has(> #r-back) { display: none !important; }
  main { padding-top: 1rem !important; padding-bottom: 1rem !important; }
`;

const readSaved = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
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

const linkName = (a: HTMLAnchorElement): string => a.dataset.detailName ?? a.dataset.storyName ?? '';

/** ポップアップ内の詳細リンクは、一覧で選んでいる開き方で開く */
let openEmbedded: ((href: string, name: string) => void) | null = null;

/** 詳細ページを iframe に出すとき、ヘッダー・フッターを隠し、通常のリンクは外側のウィンドウで開く */
function prepareEmbeddedPage(frame: HTMLIFrameElement): void {
  try {
    const doc = frame.contentDocument;
    if (!doc?.head) return;
    if (!doc.getElementById('okoge-embed')) {
      const style = doc.createElement('style');
      style.id = 'okoge-embed';
      style.textContent = EMBED_STYLE;
      doc.head.append(style);
      const base = doc.createElement('base');
      base.target = '_top';
      doc.head.prepend(base);
    }
    if (doc.documentElement.dataset.detailOpenBound === '1') return;
    doc.documentElement.dataset.detailOpenBound = '1';
    doc.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(OPEN_LINK);
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      if (!href) return;
      e.preventDefault();
      openEmbedded?.(href, linkName(a));
    });
  } catch {
    /* 別オリジンなどで中身を触れないときは、そのまま表示する */
  }
}

/** 詳細リンク (a[data-detail-open]) の開き方: ポップアップ / 別ウィンドウ / 同じ画面 */
export function initDetailOpener(): void {
  const dialog = $<HTMLDialogElement>('detail-open-dialog');
  if (dialog.dataset.ready === '1') return;
  dialog.dataset.ready = '1';
  const frame = $<HTMLIFrameElement>('detail-open-frame');
  const title = $('detail-open-title');
  const modeEl = $('detail-open-mode');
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
  const openByMode = (href: string, name: string) => {
    if (mode === 'popup') openPopup(href, name);
    else if (mode === 'window') openWindow(href);
    else openSame(href);
  };
  openEmbedded = openPopup;

  $('detail-open-window').addEventListener('click', () => {
    openWindow(current.href);
    closeDialog();
  });
  $('detail-open-same').addEventListener('click', () => openSame(current.href));
  $('detail-open-close').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeDialog();
  });

  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(OPEN_LINK);
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href') ?? '';
    if (!href) return;
    e.preventDefault();
    openByMode(href, linkName(a));
  });
}
