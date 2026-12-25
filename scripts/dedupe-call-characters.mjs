/**
 * 呼称表の重複キャラクターを、残す id へ寄せて余分な行を消す。
 *
 *   npm run dedupe:call-characters
 *   node scripts/dedupe-call-characters.mjs --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, writeJson } from './lib/notion-import.mjs';

/** 残す id と、消す id */
export const CALL_CHARACTER_KEEP = {
  C0455: ['C0341'], // 木下 ひなた: ミリオン
  C0449: ['C0342'], // 高坂 海美: ミリオン
  C0378: ['C0402'], // 浜川 愛結奈
  C0139: ['C0614'], // かのんの母
  C0459: ['C0512'], // 馬場 このみ: シートの id。呼称がある方
};

/** 既存キャラの表示名を上書きする */
export const CALL_CHARACTER_RENAME = {
  C0452: 'エミリー スチュアート',
};

const dropToKeep = () => {
  const map = new Map();
  for (const [keep, drops] of Object.entries(CALL_CHARACTER_KEEP)) {
    for (const drop of drops) map.set(drop, keep);
  }
  return map;
};

const rewriteId = (id, map) => (id && map.has(id) ? map.get(id) : id);

function rewriteIds(ids, map) {
  if (!Array.isArray(ids)) return ids;
  const next = [];
  for (const id of ids) {
    const rewritten = rewriteId(id, map);
    if (rewritten && !next.includes(rewritten)) next.push(rewritten);
  }
  return next;
}

function fillEmpty(keep, drop) {
  for (const [key, value] of Object.entries(drop)) {
    if (key === 'id') continue;
    const current = keep[key];
    const empty =
      current === undefined ||
      current === null ||
      current === '' ||
      (Array.isArray(current) && current.length === 0);
    if (empty && value !== undefined && value !== null && value !== '') keep[key] = value;
  }
}

export function dedupeCallCharacters(dataset) {
  const map = dropToKeep();
  const characters = dataset.characters || [];
  const byId = new Map(characters.map((row) => [row.id, row]));
  const summary = { removed: [], renamed: [], remappedCalls: 0, remappedRelated: 0, missingKeep: [], missingDrop: [] };

  for (const [keepId, dropIds] of Object.entries(CALL_CHARACTER_KEEP)) {
    const keep = byId.get(keepId);
    if (!keep) {
      summary.missingKeep.push(keepId);
      for (const dropId of dropIds) map.delete(dropId);
      continue;
    }
    for (const dropId of dropIds) {
      const drop = byId.get(dropId);
      if (!drop) {
        summary.missingDrop.push(dropId);
        continue;
      }
      const sameBrand = (keep.brandIds || []).some((id) => (drop.brandIds || []).includes(id));
      if (sameBrand) fillEmpty(keep, drop);
    }
  }

  for (const character of characters) {
    if (!character.relatedIds) continue;
    const next = rewriteIds(character.relatedIds, map).filter((id) => id !== character.id);
    if (JSON.stringify(next) !== JSON.stringify(character.relatedIds)) {
      character.relatedIds = next;
      summary.remappedRelated += 1;
    }
  }

  const items = dataset.items || dataset.entries || [];
  for (const item of items) {
    let changed = false;
    if (item.callerId && map.has(item.callerId)) {
      item.callerId = map.get(item.callerId);
      const keep = byId.get(item.callerId);
      if (keep) item.caller = keep.name;
      changed = true;
    }
    if (item.targetId && map.has(item.targetId)) {
      item.targetId = map.get(item.targetId);
      const keep = byId.get(item.targetId);
      if (keep) item.target = keep.name;
      changed = true;
    }
    if (Array.isArray(item.targetIds)) {
      const next = rewriteIds(item.targetIds, map);
      if (JSON.stringify(next) !== JSON.stringify(item.targetIds)) {
        item.targetIds = next;
        if (Array.isArray(item.targetMembers)) {
          item.targetMembers = next.map((id) => byId.get(id)?.name).filter(Boolean);
        }
        changed = true;
      }
    }
    if (changed) summary.remappedCalls += 1;
  }

  const dropIds = new Set(map.keys());
  dataset.characters = characters.filter((row) => {
    if (!dropIds.has(row.id)) return true;
    summary.removed.push(row.id);
    return false;
  });

  summary.renamed = [];
  const renamedIds = new Set();
  for (const [id, name] of Object.entries(CALL_CHARACTER_RENAME)) {
    const character = dataset.characters.find((row) => row.id === id);
    if (!character) {
      summary.missingKeep.push(id);
      continue;
    }
    if (character.name === name) continue;
    if (dataset.characters.some((row) => row.id !== id && row.name === name)) continue;
    character.name = name;
    renamedIds.add(id);
    summary.renamed.push(`${id}:${name}`);
  }
  if (renamedIds.size) {
    const names = new Map(dataset.characters.map((row) => [row.id, row.name]));
    for (const item of items) {
      let changed = false;
      if (item.callerId && renamedIds.has(item.callerId)) {
        item.caller = names.get(item.callerId);
        changed = true;
      }
      if (item.targetId && renamedIds.has(item.targetId)) {
        item.target = names.get(item.targetId);
        changed = true;
      }
      if (Array.isArray(item.targetIds) && item.targetIds.some((id) => renamedIds.has(id))) {
        item.targetMembers = item.targetIds.map((id) => names.get(id)).filter(Boolean);
        changed = true;
      }
      if (changed) summary.remappedCalls += 1;
    }
  }
  return summary;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dryRun = process.argv.includes('--dry-run');
  const file = path.join(DATA_DIR, 'call-table.json');
  const dataset = JSON.parse(fs.readFileSync(file, 'utf8'));
  const summary = dedupeCallCharacters(dataset);
  if (!dryRun) await writeJson(file, dataset, { pretty: true });
  console.log(
    `${dryRun ? '[dry-run] ' : ''}削除 ${summary.removed.join('、') || 'なし'} / 改名 ${summary.renamed.join('、') || 'なし'} / 呼称の付け替え ${summary.remappedCalls} / 関連の付け替え ${summary.remappedRelated}`,
  );
  if (summary.missingKeep.length) console.log(`残す id が見つかりません: ${summary.missingKeep.join('、')}`);
  if (summary.missingDrop.length) console.log(`消す id は既にありません: ${summary.missingDrop.join('、')}`);
  if (summary.missingKeep.length) process.exitCode = 1;
}
