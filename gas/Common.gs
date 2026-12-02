const CACHE_SEC = 300; // 5分キャッシュ

const DEFAULT_SHEET_NAMES = {
  CHARACTER: 'キャラクター',
  ADDRESSING: '呼称データ',
  BRAND: 'ブランド',
  UNIT: 'ユニット',
  DATABASE: 'データベース'
};

let activeSpreadsheetCache_ = null;

function getScriptProp_(key, fallback) {
  const props = PropertiesService.getScriptProperties();
  const val = props ? props.getProperty(key) : null;
  const trimmed = val === null || val === undefined ? '' : String(val).trim();
  return trimmed || (fallback || '');
}

function getSheetName_(kind) {
  return getScriptProp_('SHEET_' + kind, DEFAULT_SHEET_NAMES[kind]);
}

function getSpreadsheet_() {
  if (activeSpreadsheetCache_) return activeSpreadsheetCache_;
  const spreadsheetId = getScriptProp_('SPREADSHEET_ID', '');
  let ss = null;
  if (spreadsheetId) {
    ss = SpreadsheetApp.openById(spreadsheetId);
  } else if (typeof SpreadsheetApp.getActiveSpreadsheet === 'function') {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  if (!ss) {
    throw new Error(
      'スプレッドシートを取得できません。スクリプトプロパティ SPREADSHEET_ID を設定するか、スプレッドシートに紐づくスクリプトから実行してください。'
    );
  }
  activeSpreadsheetCache_ = ss;
  return ss;
}

function resetSpreadsheetMemo_() {
  activeSpreadsheetCache_ = null;
}

function getSheetOrNull_(sheetName) {
  return getSpreadsheet_().getSheetByName(sheetName);
}

function getSheetRequired_(sheetName) {
  const sheet = getSheetOrNull_(sheetName);
  if (!sheet) {
    throw new Error('シート「' + sheetName + '」が見つかりません。シート名またはスクリプトプロパティを確認してください。');
  }
  return sheet;
}

/**
 * シートの全データ行を読み込む。
 * 1行目をヘッダ行とみなし、列名の前後空白を除いたマップとして返す。
 * 戻り値: { headers: string[], headerIndex: Object, rows: Array<{ rowNumber: number, values: any[], byName: Object }> }
 */
function readSheetTable_(sheetName, required) {
  const sheet = required === false ? getSheetOrNull_(sheetName) : getSheetRequired_(sheetName);
  if (!sheet) {
    return { headers: [], headerIndex: {}, rows: [] };
  }
  const values = sheet.getDataRange().getValues();
  if (!values || values.length === 0) {
    return { headers: [], headerIndex: {}, rows: [] };
  }

  const headers = values[0].map(h => cellStr_(h));
  const headerIndex = {};
  headers.forEach((h, idx) => {
    if (h && !(h in headerIndex)) {
      headerIndex[h] = idx;
    }
  });

  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const rowValues = values[r];
    const hasAnyValue = rowValues.some(v => cellStr_(v) !== '');
    if (!hasAnyValue) continue;
    const byName = {};
    headers.forEach((h, idx) => {
      if (h) byName[h] = rowValues[idx];
    });
    rows.push({
      rowNumber: r + 1,
      values: rowValues,
      byName: byName
    });
  }

  return { headers: headers, headerIndex: headerIndex, rows: rows };
}

function cellStr_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return formatDateIso_(val);
  }
  return String(val).trim();
}

function formatDateIso_(date) {
  const tz = typeof Session !== 'undefined' && Session.getScriptTimeZone
    ? Session.getScriptTimeZone()
    : 'Asia/Tokyo';
  if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
    return Utilities.formatDate(date, tz, 'yyyy-MM-dd');
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

function cellNum_(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  const s = String(val).replace(/[^\d.-]/g, '');
  if (!s || s === '-' || s === '.' || s === '-.') return null;
  const n = Number(s);
  return isNaN(n) ? null : n;
}

function splitMulti_(val) {
  const s = cellStr_(val);
  if (!s) return [];
  return s
    .split(/[,、，\n]/)
    .map(part => part.trim())
    .filter(Boolean);
}

/**
 * 複数候補の列名から最初に見つかった非空の文字列を返す
 */
function pickFieldStr_(row, candidates) {
  const names = Array.isArray(candidates) ? candidates : [candidates];
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    if (key in row.byName) {
      const s = cellStr_(row.byName[key]);
      if (s !== '') return s;
    }
  }
  return '';
}

function pickFieldRaw_(row, candidates) {
  const names = Array.isArray(candidates) ? candidates : [candidates];
  for (let i = 0; i < names.length; i++) {
    const key = names[i];
    if (key in row.byName && row.byName[key] !== '' && row.byName[key] !== null && row.byName[key] !== undefined) {
      return row.byName[key];
    }
  }
  return null;
}

function hasAnyColumn_(table, candidates) {
  const names = Array.isArray(candidates) ? candidates : [candidates];
  return names.some(name => name in table.headerIndex);
}

function findColumnName_(table, candidates) {
  const names = Array.isArray(candidates) ? candidates : [candidates];
  return names.find(name => name in table.headerIndex) || '';
}

function getCacheJson_(key, forceRefresh) {
  if (forceRefresh) return null;
  try {
    const cache = CacheService.getScriptCache();
    const raw = cache.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function putCacheJson_(key, value, sec) {
  try {
    const cache = CacheService.getScriptCache();
    cache.put(key, JSON.stringify(value), sec || CACHE_SEC);
  } catch (e) {
    // CacheService の約100KB上限を超えた場合はキャッシュ保存をスキップ
  }
}

function clearAllCache() {
  try {
    const cache = CacheService.getScriptCache();
    cache.removeAll([
      'characters_sheets_v1',
      'masters_sheets_v1',
      'calltable_entries_v1',
      'database_items_v1'
    ]);
  } catch (e) {}
  resetSpreadsheetMemo_();
}

/**
 * ID または名前配列をマスターID配列へ解決する（未知の値はそのまま文字として保持せず、存在するもの優先、なければ生文字列）
 */
function resolveMasterIds_(rawTokens, lookupMap) {
  const out = [];
  const seen = new Set();
  rawTokens.forEach(token => {
    const id = lookupMap.get(token) || token;
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  });
  return out;
}

/**
 * ID / 名前の両方でルックアップできる Map を作る
 */
function buildLookupMap_(items) {
  const map = new Map();
  items.forEach(item => {
    if (item.id && !map.has(item.id)) map.set(item.id, item.id);
    if (item.name && !map.has(item.name)) map.set(item.name, item.id);
  });
  return map;
}
