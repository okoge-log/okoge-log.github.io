const IDLE_LABEL = 'コピー';
const DONE_LABEL = 'コピーしました';
const FAIL_LABEL = 'コピーできませんでした';
const RESET_MS = 1800;
const BOUND_KEY = '__okogeCopyLinkBound';

function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

type CopyState = 'idle' | 'done' | 'fail';

function setCopyState(btn: HTMLButtonElement, state: CopyState): void {
  const name = btn.dataset.copyName?.trim() || 'リンク';
  const feedback = btn.parentElement?.querySelector<HTMLElement>('[data-copy-feedback]');
  btn.dataset.copied = state === 'done' ? '1' : state === 'fail' ? 'fail' : '0';

  const label = state === 'done' ? DONE_LABEL : state === 'fail' ? FAIL_LABEL : IDLE_LABEL;
  btn.setAttribute('aria-label', `${name}のURLを${label}`);

  if (!feedback) return;
  if (state === 'idle') {
    feedback.textContent = '';
    feedback.classList.add('hidden');
    return;
  }
  // aria-live が読めるよう、表示してから文言を入れる
  feedback.classList.remove('hidden');
  feedback.textContent = '';
  feedback.textContent = label;
}

async function copyUrl(btn: HTMLButtonElement): Promise<void> {
  const url = btn.dataset.copyLink ?? '';
  if (!url) return;

  const prev = Number(btn.dataset.copyTimer || 0);
  if (prev) window.clearTimeout(prev);

  const finish = (ok: boolean) => {
    setCopyState(btn, ok ? 'done' : 'fail');
    btn.dataset.copyTimer = String(
      window.setTimeout(() => {
        if (btn.isConnected) setCopyState(btn, 'idle');
      }, RESET_MS),
    );
  };

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      finish(true);
      return;
    }
    finish(fallbackCopy(url));
  } catch {
    finish(fallbackCopy(url));
  }
}

/** 詳細ページの「リンクをコピー」ボタン。複数回呼んでもリスナーは1回だけ。 */
export function initCopyLinkButtons(): void {
  if (typeof document === 'undefined') return;
  const w = window as Window & { [BOUND_KEY]?: boolean };
  if (w[BOUND_KEY]) return;
  w[BOUND_KEY] = true;
  document.addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-copy-link]');
    if (!btn) return;
    ev.preventDefault();
    void copyUrl(btn);
  });
}
