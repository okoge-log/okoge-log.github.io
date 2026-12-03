/**
 * データ取り込み時の差分サマリ算出・急減ストップ (サーキットブレーカー)・Markdown出力共通ヘルパー。
 * コンソールと GitHub Actions の PR本文 / Job Summary の両方で再利用する。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** キー順を安定させてオブジェクトを比較する */
function stableStringify(val) {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(val[k])}`).join(',')}}`;
}

/**
 * 旧配列と新配列を id で比較し、追加/変更/削除件数と先頭サンプル、急減ストップ判定を返す。
 */
export function computeDiffSummary({
  label,
  prevRows = [],
  nextRows = [],
  idKey = 'id',
  nameKey = 'name',
  maxShrinkRatio = 0.1,
  allowShrink = false,
  sampleLimit = 10,
}) {
  const prevMap = new Map(prevRows.map((r) => [String(r?.[idKey] ?? ''), r]));
  const nextMap = new Map(nextRows.map((r) => [String(r?.[idKey] ?? ''), r]));

  const added = [];
  const updated = [];
  const removed = [];

  for (const [id, next] of nextMap) {
    const prev = prevMap.get(id);
    if (!prev) {
      added.push({ id, name: String(next?.[nameKey] ?? next?.title ?? '') });
    } else if (stableStringify(prev) !== stableStringify(next)) {
      updated.push({ id, name: String(next?.[nameKey] ?? next?.title ?? '') });
    }
  }
  for (const [id, prev] of prevMap) {
    if (!nextMap.has(id)) {
      removed.push({ id, name: String(prev?.[nameKey] ?? prev?.title ?? '') });
    }
  }

  let shrinkBlocked = false;
  let shrinkReason = '';
  if (nextRows.length === 0) {
    shrinkBlocked = !allowShrink;
    shrinkReason = `${label}: 取得件数が 0 件になりました (前回 ${prevRows.length} 件)`;
  } else if (prevRows.length >= 10) {
    const drop = prevRows.length - nextRows.length;
    const ratio = drop / prevRows.length;
    if (ratio > maxShrinkRatio) {
      shrinkBlocked = !allowShrink;
      shrinkReason = `${label}: 件数が前回比 ${(ratio * 100).toFixed(1)}% 減少しました (${prevRows.length} → ${nextRows.length} 件、上限 ${(maxShrinkRatio * 100).toFixed(0)}%)`;
    }
  }

  return {
    label,
    prevCount: prevRows.length,
    nextCount: nextRows.length,
    delta: nextRows.length - prevRows.length,
    addedCount: added.length,
    updatedCount: updated.length,
    removedCount: removed.length,
    addedSample: added.slice(0, sampleLimit),
    updatedSample: updated.slice(0, sampleLimit),
    removedSample: removed.slice(0, sampleLimit),
    hasChanges: added.length > 0 || updated.length > 0 || removed.length > 0,
    shrinkBlocked,
    shrinkReason,
  };
}

export function formatDiffConsole(s) {
  const sign = s.delta > 0 ? `+${s.delta}` : String(s.delta);
  const lines = [
    `[差分サマリ] ${s.label}: ${s.prevCount} → ${s.nextCount} 件 (${sign}) / 追加 ${s.addedCount}・変更 ${s.updatedCount}・削除 ${s.removedCount}`,
  ];
  const sample = (tag, list, total) => {
    if (!list.length) return;
    lines.push(`  ${tag}: ${list.map((x) => `${x.id}${x.name ? `(${x.name})` : ''}`).join(', ')}${total > list.length ? ` …ほか ${total - list.length} 件` : ''}`);
  };
  sample('追加', s.addedSample, s.addedCount);
  sample('変更', s.updatedSample, s.updatedCount);
  sample('削除', s.removedSample, s.removedCount);
  if (s.shrinkReason) lines.push(`  [!] ${s.shrinkReason}`);
  return lines.join('\n');
}

export function formatDiffMarkdown(summaries, { warnings = [], extraNotes = [] } = {}) {
  const list = Array.isArray(summaries) ? summaries : [summaries];
  const lines = [
    '| DB | 件数 (前 → 後) | 追加 | 変更 | 削除 |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const s of list) {
    const sign = s.delta > 0 ? `+${s.delta}` : String(s.delta);
    lines.push(`| ${s.label} | ${s.prevCount} → ${s.nextCount} (${sign}) | +${s.addedCount} | ~${s.updatedCount} | -${s.removedCount} |`);
  }

  for (const s of list) {
    if (!s.hasChanges) continue;
    const detail = [];
    const pushItems = (title, items, total) => {
      if (!items.length) return;
      detail.push(`- **${title}** (${total}件): ${items.map((x) => `\`${x.id}\` ${x.name}`.trim()).join(' / ')}${total > items.length ? ` …ほか${total - items.length}件` : ''}`);
    };
    pushItems('追加', s.addedSample, s.addedCount);
    pushItems('変更', s.updatedSample, s.updatedCount);
    pushItems('削除', s.removedSample, s.removedCount);
    if (detail.length) {
      lines.push('', `#### ${s.label} の変更内訳`, ...detail);
    }
  }

  if (extraNotes.length) {
    lines.push('', '#### 補足', ...extraNotes.map((n) => `- ${n}`));
  }
  if (warnings.length) {
    lines.push('', `#### 警告 (${warnings.length}件)`, ...warnings.slice(0, 30).map((w) => `- ${w}`));
    if (warnings.length > 30) lines.push(`- …ほか ${warnings.length - 30} 件`);
  }
  return `${lines.join('\n')}\n`;
}

export async function appendSummaryFile(filePath, markdown) {
  if (!filePath) return;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, `${markdown}\n`, 'utf8');
}
