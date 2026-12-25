/**
 * `.notion-assets/manifest.json` の画像を、衣装 DB の行 ID（Notion ページ ID の末尾 12 桁）へ並べる。
 * 並びは Notion の表示順（blockOrder: ブロック ID → 0 始まり順位）。
 * 順位が無い画像だけ、ダウンロード時刻 → key の辞書順で後ろに付ける。
 */
import { shortId } from './notion-import.mjs';
import { normalizeBlockId } from './notion-image-order.mjs';

/**
 * @param {object[]} items manifest.items
 * @param {Set<string>} knownIds 対象 DB の行 id
 * @param {Map<string, number> | null} [blockOrder] normalizeBlockId 済みの順位
 * @returns {{ planned: object[], skipped: { notOk: number, notBlock: number, unknownPage: number, missingFileMeta: number }, rows: number }}
 */
export function planNotionCostumeImages(items, knownIds, blockOrder = null) {
  const groups = new Map();
  const skipped = { notOk: 0, notBlock: 0, unknownPage: 0, missingFileMeta: 0 };
  for (const it of items || []) {
    if (it?.status !== 'ok') {
      skipped.notOk++;
      continue;
    }
    if (it.role !== 'block') {
      skipped.notBlock++;
      continue;
    }
    const rowId = shortId(it.pageId);
    if (!knownIds.has(rowId)) {
      skipped.unknownPage++;
      continue;
    }
    if (!it.path || !it.sha256 || !it.key) {
      skipped.missingFileMeta++;
      continue;
    }
    if (!groups.has(rowId)) groups.set(rowId, []);
    groups.get(rowId).push(it);
  }

  const planned = [];
  for (const [rowId, list] of groups) {
    const rank = (it) => {
      if (!blockOrder) return null;
      const value = blockOrder.get(normalizeBlockId(it.blockId));
      return Number.isInteger(value) ? value : null;
    };
    list.sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== null && rb !== null && ra !== rb) return ra - rb;
      if (ra !== null && rb === null) return -1;
      if (ra === null && rb !== null) return 1;
      return String(a.downloadedAt || '').localeCompare(String(b.downloadedAt || '')) || String(a.key).localeCompare(String(b.key));
    });
    list.forEach((it, i) => {
      planned.push({
        rowId,
        index: i + 1,
        key: it.key,
        sha256: it.sha256,
        path: it.path,
        bytes: Number(it.bytes) || 0,
        blockId: it.blockId || '',
      });
    });
  }
  planned.sort((a, b) => a.rowId.localeCompare(b.rowId) || a.index - b.index);
  return { planned, skipped, rows: groups.size };
}
