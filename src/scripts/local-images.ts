/**
 * 閲覧者のブラウザ内だけで完結するローカル画像の紐づけ (サーバー送信なし・URL.createObjectURL)。
 * データベース・衣装・立ち絵・カード・漫画・資料の各ページで共通利用する。
 * 対応する UI は src/components/LocalImagePanel.astro (同じ prefix を渡す)。
 *
 * ファイル名とキーの一致規則 (大文字小文字・区切り文字 `_` `-` `/` `空白` を区別しない):
 *   - `<キー>.png`                  例: `ea908b746ab9_2.png`  -> キー `ea908b746ab9/2`
 *   - フォルダ構成 `<ID>/<連番>.png` -> キー `<ID>/<連番>` (フォルダ選択時)
 *   - `<ID>.png` は `<ID>/1` (1枚目) に対応
 */
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i;
const norm = (s: string): string => s.toLowerCase().replace(/[\\/_\-\s]+/g, '/');

export interface LocalImages {
  get(key: string): string | undefined;
  has(key: string): boolean;
  readonly size: number;
  clear(): void;
}

export interface LocalImagesOptions {
  /** DOM id の接頭辞 (LocalImagePanel の prefix と同じ)。`<prefix>-folder-btn` などを探す */
  prefix: string;
  /** 紐づけ先として有効なキーの一覧 (取得時に毎回評価) */
  keys: () => Iterable<string>;
  /** 紐づけが変わったとき (再描画用) */
  onChange: () => void;
}

export function createLocalImages(o: LocalImagesOptions): LocalImages {
  const el = <T extends HTMLElement>(suffix: string): T => {
    const e = document.getElementById(`${o.prefix}-${suffix}`);
    if (!e) throw new Error(`#${o.prefix}-${suffix} が見つかりません`);
    return e as T;
  };
  const folderBtn = el('folder-btn');
  const filesBtn = el('files-btn');
  const clearBtn = el<HTMLButtonElement>('clear-btn');
  const folderInput = el<HTMLInputElement>('folder-input');
  const filesInput = el<HTMLInputElement>('files-input');
  const status = el('status');

  const urls = new Map<string, string>();
  let unmatched = 0;

  function updateStatus(selected?: number): void {
    clearBtn.disabled = urls.size === 0;
    if (urls.size === 0 && selected === undefined) {
      status.textContent = 'ローカル画像は紐づけられていません。';
      return;
    }
    status.textContent = `${urls.size}件のローカル画像を紐づけ中${selected !== undefined ? `(選択 ${selected} 枚中、IDに一致しなかった画像 ${unmatched} 枚)` : ''}`;
  }

  function link(fileList: FileList | null): void {
    const files = [...(fileList ?? [])].filter((f) => f.type.startsWith('image/') || IMAGE_EXT.test(f.name));
    if (files.length === 0) {
      status.textContent = '選択された中に画像ファイルが見つかりませんでした。';
      return;
    }
    const byNorm = new Map<string, string>();
    for (const k of o.keys()) byNorm.set(norm(k), k);
    unmatched = 0;
    for (const file of files) {
      const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(IMAGE_EXT, '');
      const parts = norm(rel).split('/').filter(Boolean);
      const candidates = [parts.slice(-2).join('/'), parts.slice(-1).join('/')];
      let key = '';
      for (const c of candidates) {
        key = byNorm.get(c) ?? byNorm.get(`${c}/1`) ?? '';
        if (key) break;
      }
      if (!key) {
        unmatched++;
        continue;
      }
      const prev = urls.get(key);
      if (prev) URL.revokeObjectURL(prev);
      urls.set(key, URL.createObjectURL(file));
    }
    updateStatus(files.length);
    o.onChange();
  }

  function clear(): void {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    unmatched = 0;
    updateStatus();
    o.onChange();
  }

  folderBtn.addEventListener('click', () => folderInput.click());
  filesBtn.addEventListener('click', () => filesInput.click());
  for (const input of [folderInput, filesInput]) {
    input.addEventListener('change', () => {
      link(input.files);
      input.value = '';
    });
  }
  clearBtn.addEventListener('click', clear);
  window.addEventListener('pagehide', () => {
    for (const u of urls.values()) URL.revokeObjectURL(u);
  });
  updateStatus();

  return {
    get: (k) => urls.get(k),
    has: (k) => urls.has(k),
    get size() {
      return urls.size;
    },
    clear,
  };
}
