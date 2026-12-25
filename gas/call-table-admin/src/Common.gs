/**
 * スプレッドシート読み書き・スクリプトプロパティ・分割キャッシュ共通処理
 * 仕様準拠: HANDOFF.md 3章・4章・6章・11〜13章
 */

const CT_ADMIN_SHEETS = {
  CHARACTERS: 'キャラクター',
  BRANDS: 'ブランド',
  UNITS: 'ユニット',
  ADDRESSING: '呼称',
};

// シートの見出し列名定数 (列順に依存しない。「（参考）」列・変換メモ列は読まない)
const CT_ADMIN_CHAR_COLS = {
  ID: 'ID',
  NAME: '名前',
  NO: 'No',
  AGE: '年齢',
  AGE_LABEL: '年齢（特殊表記）',
  TYPE: 'キャラクタータイプ',
  BRAND_IDS: 'ブランドID',
  UNIT_IDS: 'ユニットID',
  THUMB_FILE: 'サムネイル（ファイル名）',
};

const CT_ADMIN_BRAND_COLS = {
  ID: 'ブランドID',
  NAME: '名前',
  SHORT_NAME: '略称（タグ）',
  COLOR: 'カラーコード',
  NO: 'No',
};

const CT_ADMIN_UNIT_COLS = {
  ID: 'ユニットID',
  NAME: '名前',
  YOMI: 'よみがな',
  BRAND_ID: 'ブランドID',
  COLOR: 'カラーコード',
  NO: 'No',
};

const CT_ADMIN_ADDR_COLS = {
  ID: 'ID',
  NAME: '名前',
  MAIN_CHAR_ID: 'メインキャラID',
  TARGET_CHAR_ID: '対象キャラID',
  TARGET_GROUP: '対象グループ名',
  CALL_NAME: '呼び方',
  PRIORITY: '優先度',
  NOTE: '備考・ソース',
};

const CT_ADMIN_CACHE_KEYS = {
  CHARACTERS: 'ct_admin_chars_v1_',
  MASTERS: 'ct_admin_masters_v1_',
  ADDRESSING: 'ct_admin_addr_v1_',
};

const CT_ADMIN_CACHE_TTL_SEC = 300; // 5分
const CT_ADMIN_CACHE_CHUNK_SIZE = 90000; // CacheService 100KB 上限の安全マージン

function getScriptProp_(key) {
  return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function getSpreadsheet_() {
  const id = getScriptProp_('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('スクリプトプロパティ SPREADSHEET_ID が未設定です。GASエディタのプロジェクト設定から登録してください。');
  }
  return active;
}

function getThumbBaseUrl_() {
  const raw = getScriptProp_('THUMB_BASE_URL');
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  return raw.replace(/\/+$/, '');
}

/**
 * サムネイルの相対パス (例: "sidem/1.webp") を正規化する。
 * 先頭スラッシュは除去し、".." セグメント・絶対 URL・// 始まり・バックスラッシュ・クエリ/フラグメントを含む値は空文字にする。
 */
function normalizeThumbPath_(fileName) {
  const raw = cleanText_(fileName);
  if (/^\/\//.test(raw)) return '';
  const file = raw.replace(/^\/+/, '');
  if (!file) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(file) || /[\\?#]/.test(file)) return '';
  const segments = file.split('/');
  for (let i = 0; i < segments.length; i++) {
    if (!segments[i] || segments[i] === '.' || segments[i] === '..') return '';
  }
  return file;
}

function buildThumbUrl_(fileName) {
  const base = getThumbBaseUrl_();
  const file = normalizeThumbPath_(fileName);
  if (!base || !file) return '';
  return base + '/' + file;
}

/**
 * 指定シートを「見出し名 → 値」のオブジェクト配列で取得する
 * - 列順に依存しない
 * - 「（参考）」始まり列・変換メモ列は読み込まない
 */
function getSheetRows_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('シートが見つかりません: ' + sheetName);

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(function (h) {
    return cleanText_(h);
  });
  const cols = [];
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if (!h || h.indexOf('（参考）') === 0 || h === '変換メモ') continue;
    cols.push({ idx: i, name: h });
  }

  const out = [];
  for (let r = 1; r < values.length; r++) {
    const line = values[r];
    const obj = {};
    let hasAny = false;
    for (let k = 0; k < cols.length; k++) {
      const col = cols[k];
      const val = line[col.idx];
      if (val !== '' && val !== null && val !== undefined) hasAny = true;
      obj[col.name] = val;
    }
    if (hasAny) out.push(obj);
  }
  return out;
}

/**
 * 指定シートの末尾に見出し名ベースで複数行を一括追記する (setValues 使用)
 * 呼び出し側で LockService による排他制御を行うこと。
 */
function appendRows_(sheetName, rowObjects) {
  if (!rowObjects || !rowObjects.length) return 0;
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('シートが見つかりません: ' + sheetName);

  const lastCol = sheet.getLastColumn();
  if (lastCol <= 0) throw new Error('見出し行が空です: ' + sheetName);

  const headers = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return cleanText_(h);
    });

  const matrix = rowObjects.map(function (obj) {
    return headers.map(function (h) {
      return Object.prototype.hasOwnProperty.call(obj, h) && obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
    });
  });

  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
  return matrix.length;
}

function cleanText_(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function toNullableNumber_(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  const s = cleanText_(v);
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

function splitIdList_(v) {
  const s = cleanText_(v);
  if (!s) return [];
  const parts = s.split(/[,、，\n]/);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const id = parts[i].trim();
    if (id && out.indexOf(id) === -1) out.push(id);
  }
  return out;
}

function readChunkedCache_(prefix) {
  const cache = CacheService.getScriptCache();
  const countStr = cache.get(prefix + 'chunks');
  if (!countStr) return null;
  const count = Number(countStr);
  if (!isFinite(count) || count <= 0) return null;
  const keys = [];
  for (let i = 0; i < count; i++) keys.push(prefix + 'p' + i);
  const map = cache.getAll(keys);
  let text = '';
  for (let i = 0; i < count; i++) {
    const part = map[keys[i]];
    if (part === undefined || part === null) return null;
    text += part;
  }
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

function writeChunkedCache_(prefix, value, ttlSec) {
  const text = JSON.stringify(value);
  const cache = CacheService.getScriptCache();
  const count = Math.ceil(text.length / CT_ADMIN_CACHE_CHUNK_SIZE) || 1;
  const entries = {};
  entries[prefix + 'chunks'] = String(count);
  for (let i = 0; i < count; i++) {
    entries[prefix + 'p' + i] = text.slice(i * CT_ADMIN_CACHE_CHUNK_SIZE, (i + 1) * CT_ADMIN_CACHE_CHUNK_SIZE);
  }
  cache.putAll(entries, ttlSec || CT_ADMIN_CACHE_TTL_SEC);
}

function clearChunkedCache_(prefix) {
  const cache = CacheService.getScriptCache();
  const countStr = cache.get(prefix + 'chunks');
  const keys = [prefix + 'chunks'];
  const count = Number(countStr);
  if (isFinite(count) && count > 0) {
    for (let i = 0; i < count; i++) keys.push(prefix + 'p' + i);
  }
  cache.removeAll(keys);
}

/** 管理画面から全キャッシュを手動クリアして再取得するための公開関数 */
function clearAdminCaches() {
  clearChunkedCache_(CT_ADMIN_CACHE_KEYS.CHARACTERS);
  clearChunkedCache_(CT_ADMIN_CACHE_KEYS.MASTERS);
  clearChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING);
  return { ok: true };
}
