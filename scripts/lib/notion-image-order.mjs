/**
 * 公開 Notion ページの画像ブロックを、画面上の並び（子ブロックの深さ優先）で返す。
 * ダウンロード時刻は後から足した画像やカラムの並列取得で前後するため、並びの根拠にしない。
 */
import { getVal } from './notion-public.mjs';

export function normalizeBlockId(id) {
  return String(id || '').replace(/-/g, '').toLowerCase();
}

/** image-order.json の pages を blockId → 0始まり順位 にする。ブロック ID はページをまたいで一意 */
export function blockOrderMap(pages) {
  const map = new Map();
  if (!pages || typeof pages !== 'object') return map;
  for (const ids of Object.values(pages)) {
    if (!Array.isArray(ids)) continue;
    ids.forEach((id, index) => {
      const key = normalizeBlockId(id);
      if (key && !map.has(key)) map.set(key, index);
    });
  }
  return map;
}

async function loadChunk(client, pageId, blocks) {
  let cursor = { stack: [] };
  let chunkNumber = 0;
  const seen = new Set();
  while (chunkNumber < 40) {
    const key = JSON.stringify(cursor);
    if (seen.has(key)) break;
    seen.add(key);
    const chunk = await client.post('loadCachedPageChunk', {
      page: { id: pageId },
      limit: 100,
      cursor,
      chunkNumber,
      verticalColumns: false,
    });
    Object.assign(blocks, chunk.recordMap?.block || {});
    if (!chunk.cursor?.stack?.length) break;
    cursor = chunk.cursor;
    chunkNumber++;
  }
}

/** トグルなどの内側が最初のチャンクに無いとき、そのブロックを起点に追加取得する */
async function fillMissingChildren(client, rootId, blocks) {
  const fetched = new Set([rootId]);
  const visited = new Set();
  async function walk(id) {
    if (visited.has(id)) return;
    visited.add(id);
    let block = getVal(blocks[id]);
    if (!block && !fetched.has(id)) {
      fetched.add(id);
      await loadChunk(client, id, blocks).catch(() => {});
      block = getVal(blocks[id]);
    }
    if (!block || block.alive === false) return;
    if (id !== rootId && (block.type === 'page' || block.type === 'child_page' || block.type === 'collection_view' || block.type === 'collection_view_page')) return;
    const children = Array.isArray(block.content) ? block.content : [];
    if (children.some((cid) => !getVal(blocks[cid])) && !fetched.has(id)) {
      fetched.add(id);
      await loadChunk(client, id, blocks).catch(() => {});
      block = getVal(blocks[id]) || block;
    }
    for (const cid of block.content || []) await walk(cid);
  }
  await walk(rootId);
}

/**
 * @param {{ post: Function }} client createNotionClient の戻り値
 * @param {string} pageId
 * @returns {Promise<string[]>} 画像ブロック ID（Notion の表示順）
 */
export async function listImageBlockIds(client, pageId) {
  const blocks = {};
  await loadChunk(client, pageId, blocks);
  await fillMissingChildren(client, pageId, blocks);
  const ids = [];
  const seen = new Set();
  const walk = (id, isRoot) => {
    if (seen.has(id)) return;
    seen.add(id);
    const block = getVal(blocks[id]);
    if (!block || block.alive === false) return;
    if (!isRoot && (block.type === 'page' || block.type === 'child_page' || block.type === 'collection_view' || block.type === 'collection_view_page')) return;
    if (block.type === 'image') ids.push(block.id || id);
    for (const cid of block.content || []) walk(cid, false);
  };
  walk(pageId, true);
  return ids;
}
