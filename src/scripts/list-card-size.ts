/** 一覧カードの小/大。絞り込みとは別の表示で、ページをまたいで覚えている。 */

const STORAGE_KEY = 'okoge-log:list-card-size:3';
const RETIRED_KEYS = ['okoge-log:list-card-size', 'okoge-log:list-card-size:2'];

type CardSize = 'sm' | 'lg';

function readSize(): CardSize {
  try {
    for (const key of RETIRED_KEYS) localStorage.removeItem(key);
    return localStorage.getItem(STORAGE_KEY) === 'lg' ? 'lg' : 'sm';
  } catch {
    return 'sm';
  }
}

function applySize(grid: HTMLElement, controls: HTMLElement, size: CardSize): void {
  grid.dataset.cardSize = size;
  for (const button of controls.querySelectorAll<HTMLButtonElement>('[data-size]')) {
    button.setAttribute('aria-pressed', String(button.dataset.size === size));
  }
}

/** 未保存のときは小。列数は data-card-size を見た CSS が決める。 */
export function initListCardSize(grid: HTMLElement, controls: HTMLElement | null): void {
  if (!controls || controls.dataset.ready === '1') return;
  controls.dataset.ready = '1';
  applySize(grid, controls, readSize());
  controls.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-size]');
    const size = button?.dataset.size;
    if (size !== 'sm' && size !== 'lg') return;
    try {
      localStorage.setItem(STORAGE_KEY, size);
    } catch {
      /* 保存できなくても、この画面では切り替える */
    }
    applySize(grid, controls, size);
  });
}
