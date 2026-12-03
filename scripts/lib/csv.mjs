/**
 * Notion の「書き出し (CSV)」を読むための小さな部品。
 */
import fs from 'node:fs';
import { shortId } from './notion-import.mjs';

/** RFC 4180 の CSV を [{列名: 値}] にする (BOM・引用符内の改行・"" に対応)。戻り値に headers を付ける */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows;
  const out = body.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
  out.headers = head;
  return out;
}

export const readCsv = (file) => parseCsv(fs.readFileSync(file, 'utf8'));

const NOTION_LINK = /\(https:\/\/app\.notion\.com\/[^)\s]*?([0-9a-f]{32})(?:\?[^)\s]*)?\)/g;

/** 「名前 (https://app.notion.com/p/…<32桁ID>?pvs=21), 名前2 (…)」を [{ name, id(短ID) }] にする。名前に括弧・読点があってもよい */
export function relationPairs(value) {
  const v = String(value ?? '');
  const out = [];
  let last = 0;
  for (const m of v.matchAll(NOTION_LINK)) {
    const name = v.slice(last, m.index).replace(/^\s*,\s*/, '').trim();
    out.push({ name, id: shortId(m[1]) });
    last = m.index + m[0].length;
  }
  return out;
}

/** URL だけが並ぶ列 (https://app.notion.com/<32桁ID>, …) から短IDを取り出す */
export const relationIds = (value) => [...String(value ?? '').matchAll(/[0-9a-f]{32}/g)].map((m) => shortId(m[0]));

export const csvList = (v) => String(v ?? '').split(/,\s*/).map((s) => s.trim()).filter(Boolean);

/** 「2023年10月27日」「2023/10/28」→ YYYY-MM-DD */
export function csvDate(v) {
  const s = String(v ?? '');
  const m = s.match(/(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

/** 列の扱い一覧 (CSV 用)。mapping に無い列は「未分類」として警告する */
export function describeCsvColumns(rows, mapping, warn = () => {}) {
  const out = [];
  for (const name of rows.headers) {
    const m = mapping[name];
    if (!m) warn(`未分類の列: ${name}`);
    out.push({
      name,
      status: m?.status ?? 'unclassified',
      field: m?.field ?? '-',
      note: m?.note ?? '',
      // 個人用の列 (ジャケット等) は入力数が「画像の有無・枚数」を示すため、公開されるメタ情報には載せない
      ...(m?.status === 'private' ? {} : { filled: rows.filter((r) => r[name] !== '').length, total: rows.length }),
    });
  }
  for (const name of Object.keys(mapping)) if (!rows.headers.includes(name)) warn(`列の定義にあるが CSV に存在しない列: ${name}`);
  return out;
}
