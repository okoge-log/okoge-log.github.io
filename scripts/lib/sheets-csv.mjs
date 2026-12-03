/**
 * Google スプレッドシートの公開 CSV (またはローカル CSV) の取得・パース・正規化・書き出し用共通ヘルパー。
 * 認証トークン不要の公開 CSV エクスポート URL を基本線とし、公開メタデータ専用として利用する。
 * 個人用画像URL・枚数・歌詞等の禁止列が混入していた場合は検出してブロックする。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** 公開シートに含めてはいけない秘匿・禁止列名 (小文字・正規化後で判定) */
const FORBIDDEN_HEADER_RE =
  /^(private[_-]?.*|imagecount|imagescount|imagetotal|totalimages|gallerycount|photocount|privateimagecount|privatecount|hasimages?|hasprivateimages?|withimages?|withprivateimages?|imageflag|imagenum|lyrics?|lyricstext|jacket|jacketimage|jacketpath|artwork|albumartwork|artworkpath|coverimage|coverpath|個人用画像.*|画像枚数|画像数|歌詞|ジャケット|アートワーク)$/i;

/** RFC 4180 準拠の CSV パーサ (BOM除去・引用符内改行・""エスケープ対応) */
export function parseRawCsv(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

/**
 * CSV テキストをオブジェクト配列へ変換する。
 * aliases: { [原ヘッダー or 小文字]: '正規キー' }
 */
export function parseSheetCsv(text, { aliases = {}, ignoreHeaders = [] } = {}) {
  const rawRows = parseRawCsv(text);
  if (rawRows.length === 0) {
    return { headers: [], mappedHeaders: [], unknownHeaders: [], forbiddenHeaders: [], rows: [] };
  }

  const ignoreSet = new Set(ignoreHeaders.map((h) => h.trim().toLowerCase()));
  const headers = rawRows[0].map((h) => h.trim());
  const unknownHeaders = [];
  const forbiddenHeaders = [];
  const mappedHeaders = headers.map((h) => {
    if (!h) return '';
    if (FORBIDDEN_HEADER_RE.test(h)) forbiddenHeaders.push(h);
    const mapped = aliases[h] ?? aliases[h.toLowerCase()];
    if (mapped) return mapped;
    if (!ignoreSet.has(h.toLowerCase())) unknownHeaders.push(h);
    return h;
  });

  const rows = rawRows.slice(1).map((cols, idx) => {
    const obj = {};
    mappedHeaders.forEach((key, colIdx) => {
      if (!key) return;
      obj[key] = (cols[colIdx] ?? '').trim();
    });
    obj.__rowNo = idx + 2;
    return obj;
  });

  return { headers, mappedHeaders, unknownHeaders, forbiddenHeaders, rows };
}

/**
 * ローカル CSV または公開 CSV URL からシートを読み込む。
 * Google スプレッドシートの共有URLが HTML を返した場合は設定ミスとして明示エラーにする。
 */
export async function fetchSheetCsv({ url = '', csvPath = '', aliases = {}, ignoreHeaders = [], requiredKeys = [], label = 'シート' } = {}) {
  let text = '';
  let source = '';
  if (csvPath) {
    text = await fs.readFile(csvPath, 'utf8');
    source = `csv:${path.basename(csvPath)}`;
  } else if (url) {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`${label}の公開CSV取得に失敗しました (HTTP ${res.status}): ${url}`);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    text = await res.text();
    if (ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text.slice(0, 200))) {
      throw new Error(`${label}のURLがCSVではなくHTMLを返しました。スプレッドシートの公開設定または /export?format=csv&gid=... URLを確認してください`);
    }
    source = 'sheets-csv';
  } else {
    throw new Error(`${label}の取得元が未指定です (--csv <file> または公開CSV URL / 環境変数を設定してください)`);
  }

  const parsed = parseSheetCsv(text, { aliases, ignoreHeaders });
  if (parsed.forbiddenHeaders.length > 0) {
    throw new Error(`${label}に公開禁止の列が含まれています: ${parsed.forbiddenHeaders.join(', ')}`);
  }
  const presentKeys = new Set(parsed.mappedHeaders.filter(Boolean));
  const missing = requiredKeys.filter((k) => !presentKeys.has(k));
  if (missing.length > 0) {
    throw new Error(`${label}に必須列が見つかりません: ${missing.join(', ')}`);
  }
  return { ...parsed, source };
}

/** RFC 4180 準拠 + UTF-8 BOM 付き CSV 文字列を生成する */
export function toCsv(headers, rows) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => esc(Array.isArray(row) ? row[headers.indexOf(h)] : row[h])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export const str = (v) => (v == null ? '' : String(v).trim());

/** カンマ / 読点 / 改行区切りを重複除去した配列にする */
export function parseList(v, { splitNewlines = true } = {}) {
  if (Array.isArray(v)) return [...new Set(v.map(str).filter(Boolean))];
  const re = splitNewlines ? /[,、，\r\n]+/ : /[,、，]+/;
  return [...new Set(str(v).split(re).map((s) => s.trim()).filter(Boolean))];
}

/** YYYY-MM-DD へ正規化する。空は { value: '', invalid: false }、書式崩れは { value: '', invalid: true } */
export function normalizeDate(v) {
  const s = str(v);
  if (!s) return { value: '', invalid: false };
  const m = s.match(/^(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?(?:[T\s].*)?$/);
  if (!m) return { value: '', invalid: true };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return { value: '', invalid: true };
  return {
    value: `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    invalid: false,
  };
}

export function parseBool(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = str(v).toLowerCase();
  return ['true', 'yes', '1', '○', '公開', 'はい', 'y'].includes(s);
}

export function parseTriBool(v) {
  if (v === true) return true;
  if (v === false) return false;
  const s = str(v).toLowerCase();
  if (!s) return undefined;
  if (['true', 'yes', '1', '○', '公開', '要', 'あり', 'はい', 'y'].includes(s)) return true;
  if (['false', 'no', '0', '×', '非公開', '不要', 'なし', 'いいえ', 'n'].includes(s)) return false;
  return undefined;
}

export function parseNum(v) {
  const s = str(v).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeHttpUrl(v) {
  const s = str(v);
  if (!s) return { value: '', invalid: false };
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return { value: u.href, invalid: false };
    return { value: '', invalid: true };
  } catch {
    return { value: '', invalid: true };
  }
}

/** URL のパスセグメントとして安全な固定 ID か検査する */
export function isValidId(id) {
  const s = str(id);
  return s.length > 0 && s.length <= 80 && /^[a-zA-Z0-9._-]+$/.test(s);
}

/** リストを CSV セル用のカンマ区切り文字列に整形する */
export const joinCsvList = (arr) => (Array.isArray(arr) ? arr.filter(Boolean).join(', ') : '');
