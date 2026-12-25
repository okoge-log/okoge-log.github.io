/**
 * 呼称表 公開 JSON API 用 Google Apps Script (GAS)
 * 仕様準拠: HANDOFF.md (キャラクター / ブランド / ユニット / 呼称 の 4 シート構成)
 *
 * 【セキュリティ方針】
 *   - このスクリプトは公開サイト (/call-table/) 向けの「読み取り専用」JSON API です。
 *   - 書き込み機能 (呼称レコード作成 Seed 等) は含めず、管理用ウェブアプリ (access: MYSELF) と分離してください。
 *   - 個人用画像・非公開メモは出力しません。サムネイル URL は THUMB_BASE_URL が設定された場合のみ組み立てます。
 *
 * 【スクリプトプロパティ (GAS エディタ → プロジェクトの設定 → スクリプトプロパティ)】
 *   - SPREADSHEET_ID : データの Google スプレッドシート ID (未設定時はバインド先スプレッドシートを参照)
 *   - THUMB_BASE_URL : サムネイル画像の基準 URL (任意。例: https://idolmaster-thumbs.<subdomain>.workers.dev/thumbs)
 *                      「サムネイル（ファイル名）」列はブランド別フォルダ込みの相対パス (例: sidem/1.webp) を書く
 *
 * 【デプロイ手順】
 *   1. GAS プロジェクトへこのファイルを配置し、スクリプトプロパティを設定する。
 *   2. 「デプロイ → 新しいデプロイ → ウェブアプリ」:
 *      - 次のユーザーとして実行: 自分
 *      - アクセスできるユーザー: 全員 (読み取り専用 API のため)
 *   3. 発行された URL をリポジトリ Variables の PUBLIC_GAS_CALLTABLE_API_URL に登録する。
 */

const CALLTABLE_SHEET_NAMES = {
  CHARACTERS: 'キャラクター',
  BRANDS: 'ブランド',
  UNITS: 'ユニット',
  ADDRESSING: '呼称',
};

// 列名は定数で管理し、見出し名で参照する (列順に依存しない。「（参考）」列・変換メモ列は読まない)
const CALLTABLE_CHAR_COLS = {
  ID: 'ID',
  NAME: '名前',
  NO: 'No',
  AGE: '年齢',
  AGE_LABEL: '年齢（特殊表記）',
  TYPE: 'キャラクタータイプ',
  READING: '読み',
  NOTE: '備考',
  ROMAJI: 'ローマ字表記',
  ATTRIBUTE: '属性',
  BLOOD_TYPE: '血液型',
  HANDEDNESS: '利き手',
  BIRTH_MONTH: '誕生日（月）',
  BIRTH_DAY: '誕生日（日）',
  HEIGHT: '身長',
  WEIGHT: '体重',
  BUST: 'スリーサイズ(B)',
  HIP: 'スリーサイズ(H)',
  WAIST: 'スリーサイズ(W)',
  BIRTHPLACE: '出身地',
  HOBBY: '趣味',
  BRAND_IDS: 'ブランドID',
  UNIT_IDS: 'ユニットID',
  THUMB_FILE: 'サムネイル（ファイル名）',
};

const CALLTABLE_BRAND_COLS = {
  ID: 'ブランドID',
  NAME: '名前',
  SHORT_NAME: '略称（タグ）',
  COLOR: 'カラーコード',
  NO: 'No',
};

const CALLTABLE_UNIT_COLS = {
  ID: 'ユニットID',
  NAME: '名前',
  BRAND_ID: 'ブランドID',
  COLOR: 'カラーコード',
  NO: 'No',
};

const CALLTABLE_ADDR_COLS = {
  ID: 'ID',
  MAIN_CHAR_ID: 'メインキャラID',
  TARGET_CHAR_ID: '対象キャラID',
  TARGET_GROUP: '対象グループ名',
  CALL_NAME: '呼び方',
  PRIORITY: '優先度',
  NOTE: '備考・ソース',
  PUBLIC: '公開',
  CALL_PATTERN: '呼称パターン', // 任意列 (無ければ出力しない)
  HONORIFIC_PATTERN: '敬称パターン', // 任意列 (無ければ出力しない)
  FIRST_PERSON_PATTERN: '一人称パターン', // 任意列 (複数選択。無ければ出力しない。一人称の呼称のホバー表示に使う)
  // 以下は既定の並び順 (Notion ビュー「メイン閲覧用」) 用の任意列。メイン/対象キャラクターNo はキャラクター列「No」を使う
  CALLER_IS_GROUP: 'メイン：グループ単位', // 任意列 (チェックボックス)
  RELATED_NO: '関連キャラクターNo', // 任意列 (数値。複数はカンマ区切り)
  SUB_NO: 'サブキャラクターNo', // 任意列 (数値。複数はカンマ区切り)
};

const CALLTABLE_CACHE_PREFIX = 'calltable_public_v2_';
const CALLTABLE_CACHE_TTL_SEC = 21600; // 6 時間 (CacheService 上限)
const CALLTABLE_CACHE_CHUNK_SIZE = 90000; // 1 キー 100KB 上限に対する安全マージン

/** 公開 JSON API エントリポイント (?refresh=1 でキャッシュ再構築) */
function doGet(e) {
  const forceRefresh = !!(e && e.parameter && (e.parameter.refresh === '1' || e.parameter.refresh === 'true'));
  let jsonText = forceRefresh ? null : readCallTableCache_(CALLTABLE_CACHE_PREFIX);

  if (!jsonText) {
    const payload = buildCallTablePayload_();
    jsonText = JSON.stringify(payload);
    writeCallTableCache_(CALLTABLE_CACHE_PREFIX, jsonText, CALLTABLE_CACHE_TTL_SEC);
  }

  return ContentService.createTextOutput(jsonText).setMimeType(ContentService.MimeType.JSON);
}

/** スプレッドシートにバインドしている場合、手動キャッシュ更新メニューを追加する */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('呼称表 API')
      .addItem('公開キャッシュを更新する', 'refreshCallTablePublicCache')
      .addToUi();
  } catch (_) {}
}

/** 対象シート編集時にキャッシュを自動破棄する (簡易トリガー) */
function onEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (!sheet) return;
  const name = sheet.getName();
  const targets = [
    CALLTABLE_SHEET_NAMES.CHARACTERS,
    CALLTABLE_SHEET_NAMES.BRANDS,
    CALLTABLE_SHEET_NAMES.UNITS,
    CALLTABLE_SHEET_NAMES.ADDRESSING,
  ];
  if (targets.indexOf(name) !== -1) {
    clearCallTableCache_(CALLTABLE_CACHE_PREFIX);
  }
}

/** メニュー・手動実行で公開キャッシュを即時再構築する */
function refreshCallTablePublicCache() {
  clearCallTableCache_(CALLTABLE_CACHE_PREFIX);
  const payload = buildCallTablePayload_();
  writeCallTableCache_(CALLTABLE_CACHE_PREFIX, JSON.stringify(payload), CALLTABLE_CACHE_TTL_SEC);
  try {
    SpreadsheetApp.getActiveSpreadsheet().toast('呼称表公開キャッシュを更新しました (' + payload.count + ' 件)');
  } catch (_) {}
  return payload.count;
}

function getCallTableSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = String(props.getProperty('SPREADSHEET_ID') || '').trim();
  if (id) return SpreadsheetApp.openById(id);
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) throw new Error('SPREADSHEET_ID がスクリプトプロパティに設定されていません');
  return active;
}

function getThumbBaseUrl_() {
  const raw = String(PropertiesService.getScriptProperties().getProperty('THUMB_BASE_URL') || '').trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  return raw.replace(/\/+$/, '');
}

/**
 * サムネイルの相対パス (例: "sidem/1.webp") を正規化する。
 * 先頭スラッシュは除去し、".." セグメント・絶対 URL・// 始まり・バックスラッシュ・クエリ/フラグメントを含む値は空文字にする。
 */
function ctNormalizeThumbPath_(value) {
  const raw = ctStr_(value);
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

/** シートを「見出し名 → 値」のオブジェクト配列で読み込む (「（参考）」「変換メモ」列は無視) */
function readSheetObjects_(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('シートが見つかりません: ' + sheetName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(function (h) {
    return String(h === null || h === undefined ? '' : h).trim();
  });
  const colIndices = [];
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i];
    if (!h || h.indexOf('（参考）') === 0 || h === '変換メモ') continue;
    colIndices.push({ idx: i, name: h });
  }

  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const line = values[r];
    const obj = {};
    let hasAny = false;
    for (let k = 0; k < colIndices.length; k++) {
      const col = colIndices[k];
      const val = line[col.idx];
      if (val !== '' && val !== null && val !== undefined) hasAny = true;
      obj[col.name] = val;
    }
    if (hasAny) rows.push(obj);
  }
  return rows;
}

function buildCallTablePayload_() {
  const ss = getCallTableSpreadsheet_();
  const thumbBase = getThumbBaseUrl_();

  // 1) ブランド (No 順)
  const brands = readSheetObjects_(ss, CALLTABLE_SHEET_NAMES.BRANDS)
    .map(function (r) {
      return {
        id: ctStr_(r[CALLTABLE_BRAND_COLS.ID]),
        name: ctStr_(r[CALLTABLE_BRAND_COLS.NAME]),
        shortName: ctStr_(r[CALLTABLE_BRAND_COLS.SHORT_NAME]),
        color: ctStr_(r[CALLTABLE_BRAND_COLS.COLOR]),
        no: ctNum_(r[CALLTABLE_BRAND_COLS.NO]),
      };
    })
    .filter(function (b) {
      return b.id && b.name;
    })
    .sort(function (a, b) {
      const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
      const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
      return na - nb || a.name.localeCompare(b.name, 'ja');
    });

  const brandNoMap = {};
  for (let i = 0; i < brands.length; i++) {
    brandNoMap[brands[i].id] = brands[i].no === null ? 1000 + i : brands[i].no;
  }

  // 2) ユニット (ブランドの順 → ユニットの No 順)
  const units = readSheetObjects_(ss, CALLTABLE_SHEET_NAMES.UNITS)
    .map(function (r) {
      const bid = ctStr_(r[CALLTABLE_UNIT_COLS.BRAND_ID]);
      return {
        id: ctStr_(r[CALLTABLE_UNIT_COLS.ID]),
        name: ctStr_(r[CALLTABLE_UNIT_COLS.NAME]),
        color: ctStr_(r[CALLTABLE_UNIT_COLS.COLOR]),
        no: ctNum_(r[CALLTABLE_UNIT_COLS.NO]),
        brandIds: ctSplitIds_(bid),
      };
    })
    .filter(function (u) {
      return u.id && u.name;
    })
    .sort(function (a, b) {
      const ba = a.brandIds.length && brandNoMap[a.brandIds[0]] !== undefined ? brandNoMap[a.brandIds[0]] : Number.POSITIVE_INFINITY;
      const bb = b.brandIds.length && brandNoMap[b.brandIds[0]] !== undefined ? brandNoMap[b.brandIds[0]] : Number.POSITIVE_INFINITY;
      if (ba !== bb) return ba - bb;
      const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
      const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
      return na - nb || a.name.localeCompare(b.name, 'ja');
    });

  // 3) キャラクター (No 順。No が空は最後、同じなら名前順)
  const characters = readSheetObjects_(ss, CALLTABLE_SHEET_NAMES.CHARACTERS)
    .map(function (r) {
      const thumbFile = ctNormalizeThumbPath_(r[CALLTABLE_CHAR_COLS.THUMB_FILE]);
      const thumb = thumbBase && thumbFile ? thumbBase + '/' + thumbFile : '';
      const ageLabel = ctStr_(r[CALLTABLE_CHAR_COLS.AGE_LABEL]);
      const type = ctStr_(r[CALLTABLE_CHAR_COLS.TYPE]);
      const reading = ctStr_(r[CALLTABLE_CHAR_COLS.READING]);
      const note = ctStr_(r[CALLTABLE_CHAR_COLS.NOTE]);
      const romaji = ctStr_(r[CALLTABLE_CHAR_COLS.ROMAJI]);
      const attribute = ctStr_(r[CALLTABLE_CHAR_COLS.ATTRIBUTE]);
      const bloodType = ctStr_(r[CALLTABLE_CHAR_COLS.BLOOD_TYPE]);
      const handedness = ctStr_(r[CALLTABLE_CHAR_COLS.HANDEDNESS]);
      const birthplace = ctStr_(r[CALLTABLE_CHAR_COLS.BIRTHPLACE]);
      const hobby = ctStr_(r[CALLTABLE_CHAR_COLS.HOBBY]);
      const birthMonth = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.BIRTH_MONTH]));
      const birthDay = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.BIRTH_DAY]));
      const height = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.HEIGHT]));
      const weight = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.WEIGHT]));
      const bust = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.BUST]));
      const hip = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.HIP]));
      const waist = ctPositive_(ctNum_(r[CALLTABLE_CHAR_COLS.WAIST]));
      const rawAge = ctNum_(r[CALLTABLE_CHAR_COLS.AGE]);
      const item = {
        id: ctStr_(r[CALLTABLE_CHAR_COLS.ID]),
        name: ctStr_(r[CALLTABLE_CHAR_COLS.NAME]),
        no: ctNum_(r[CALLTABLE_CHAR_COLS.NO]),
        age: rawAge !== null && rawAge > 0 ? rawAge : null,
        thumb: thumb,
        brandIds: ctSplitIds_(r[CALLTABLE_CHAR_COLS.BRAND_IDS]),
        unitIds: ctSplitIds_(r[CALLTABLE_CHAR_COLS.UNIT_IDS]),
      };
      if (ageLabel) item.ageLabel = ageLabel;
      if (type) item.type = type;
      if (reading) item.reading = reading;
      if (note) item.note = note;
      if (romaji) item.romaji = romaji;
      if (attribute) item.attribute = attribute;
      if (bloodType) item.bloodType = bloodType;
      if (handedness) item.handedness = handedness;
      if (birthplace) item.birthplace = birthplace;
      if (hobby) item.hobby = hobby;
      if (birthMonth) item.birthMonth = birthMonth;
      if (birthDay) item.birthDay = birthDay;
      if (height) item.height = height;
      if (weight) item.weight = weight;
      if (bust) item.bust = bust;
      if (hip) item.hip = hip;
      if (waist) item.waist = waist;
      return item;
    })
    .filter(function (c) {
      return c.id && c.name;
    })
    .sort(function (a, b) {
      const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
      const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
      return na - nb || a.name.localeCompare(b.name, 'ja');
    });

  const charMap = {};
  for (let i = 0; i < characters.length; i++) {
    charMap[characters[i].id] = characters[i];
  }

  // 4) 呼称 (「呼び方」が空の入力枠は対象外。グループ呼称は独立行で対象メンバーを保持)
  const addrRows = readSheetObjects_(ss, CALLTABLE_SHEET_NAMES.ADDRESSING);
  const firstPersons = {};
  const rawItems = [];

  for (let i = 0; i < addrRows.length; i++) {
    const r = addrRows[i];
    if (ctIsHidden_(r[CALLTABLE_ADDR_COLS.PUBLIC] !== undefined ? r[CALLTABLE_ADDR_COLS.PUBLIC] : r.public)) continue;

    const callName = ctStr_(r[CALLTABLE_ADDR_COLS.CALL_NAME]);
    if (!callName) continue;

    const callerId = ctStr_(r[CALLTABLE_ADDR_COLS.MAIN_CHAR_ID]);
    const targetGroup = ctStr_(r[CALLTABLE_ADDR_COLS.TARGET_GROUP]);
    const targetIds = ctSplitIds_(r[CALLTABLE_ADDR_COLS.TARGET_CHAR_ID]);
    if (!callerId || (!targetGroup && targetIds.length === 0)) continue;

    const callerChar = charMap[callerId];
    if (!callerChar) continue;

    const priority = ctNum_(r[CALLTABLE_ADDR_COLS.PRIORITY]);
    const note = ctStr_(r[CALLTABLE_ADDR_COLS.NOTE]);
    const rowId = ctStr_(r[CALLTABLE_ADDR_COLS.ID]);
    const callPattern = ctStr_(r[CALLTABLE_ADDR_COLS.CALL_PATTERN]);
    const honorificPattern = ctStr_(r[CALLTABLE_ADDR_COLS.HONORIFIC_PATTERN]);
    const firstPersonPattern = ctStr_(r[CALLTABLE_ADDR_COLS.FIRST_PERSON_PATTERN]);
    const sortFields = {};
    if (ctFlag_(r[CALLTABLE_ADDR_COLS.CALLER_IS_GROUP])) sortFields.callerIsGroup = true;
    const relatedNos = ctNumList_(r[CALLTABLE_ADDR_COLS.RELATED_NO]);
    const subNos = ctNumList_(r[CALLTABLE_ADDR_COLS.SUB_NO]);
    if (relatedNos.length) sortFields.relatedNos = relatedNos;
    if (subNos.length) sortFields.subNos = subNos;

    if (targetGroup) {
      const targetMembers = targetIds
        .map(function (cid) {
          return charMap[cid] ? charMap[cid].name : '';
        })
        .filter(Boolean);
      const entry = {
        id: rowId,
        callerId: callerId,
        caller: callerChar.name,
        target: '',
        targetGroup: targetGroup,
        targetIds: targetIds,
        targetMembers: targetMembers,
        callName: callName,
      };
      if (priority !== null) entry.priority = priority;
      if (note) entry.note = note;
      if (callPattern) entry.callPattern = callPattern;
      if (honorificPattern) entry.honorificPattern = honorificPattern;
      if (firstPersonPattern) entry.firstPersonPattern = firstPersonPattern;
      Object.assign(entry, sortFields);
      rawItems.push({ entry: entry, order: i });
    } else {
      for (let t = 0; t < targetIds.length; t++) {
        const tid = targetIds[t];
        const targetChar = charMap[tid];
        if (!targetChar) continue;
        const isSelf = callerId === tid;
        if (isSelf) {
          if (!firstPersons[callerId]) firstPersons[callerId] = [];
          if (firstPersons[callerId].indexOf(callName) === -1) firstPersons[callerId].push(callName);
        }
        const entry = {
          id: rowId,
          callerId: callerId,
          caller: callerChar.name,
          targetId: tid,
          target: targetChar.name,
          callName: callName,
        };
        if (isSelf) entry.isSelf = true;
        if (priority !== null) entry.priority = priority;
        if (note) entry.note = note;
        if (callPattern) entry.callPattern = callPattern;
        if (honorificPattern) entry.honorificPattern = honorificPattern;
        if (firstPersonPattern) entry.firstPersonPattern = firstPersonPattern;
        Object.assign(entry, sortFields);
        rawItems.push({ entry: entry, order: i });
      }
    }
  }

  // 優先度昇順 (未設定は末尾) → 出現順
  rawItems.sort(function (a, b) {
    const pa = a.entry.priority !== undefined ? a.entry.priority : Number.POSITIVE_INFINITY;
    const pb = b.entry.priority !== undefined ? b.entry.priority : Number.POSITIVE_INFINITY;
    if (pa !== pb) return pa - pb;
    return a.order - b.order;
  });

  // 同一 (callerId, targetId/targetGroup, callName) の重複を統合し、一人称を補完
  const items = [];
  const seen = {};
  for (let i = 0; i < rawItems.length; i++) {
    const e = rawItems[i].entry;
    const fpList = firstPersons[e.callerId];
    if (fpList && fpList.length && !e.isSelf) {
      e.firstPerson = fpList.join(' / ');
    }
    const targetKey = e.targetGroup ? 'group:' + e.targetGroup : e.targetId;
    const key = e.callerId + '|' + targetKey + '|' + e.callName;
    if (seen[key]) {
      const prev = seen[key];
      if (e.note && (!prev.note || prev.note.indexOf(e.note) === -1)) {
        prev.note = prev.note ? prev.note + ' / ' + e.note : e.note;
      }
      continue;
    }
    seen[key] = e;
    items.push(e);
  }

  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    count: items.length,
    brands: brands,
    units: units,
    characters: characters,
    items: items,
  };
}

function ctStr_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function ctPositive_(n) {
  return n !== null && n > 0 ? n : null;
}

function ctNum_(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  const s = ctStr_(v);
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

function ctNumList_(v) {
  if (typeof v === 'number') return isFinite(v) ? [v] : [];
  return ctStr_(v)
    .split(/[,、，\s]+/)
    .map(ctNum_)
    .filter(function (n) {
      return n !== null;
    });
}

function ctFlag_(v) {
  if (v === true) return true;
  const s = ctStr_(v).toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === '○' || s === '✓';
}

function ctSplitIds_(v) {
  const s = ctStr_(v);
  if (!s) return [];
  const parts = s.split(/[,、，\n]/);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const id = parts[i].trim();
    if (id && out.indexOf(id) === -1) out.push(id);
  }
  return out;
}

function ctIsHidden_(v) {
  if (v === false) return true;
  const s = ctStr_(v).toLowerCase();
  return s === 'false' || s === '0' || s === 'no' || s === '非公開' || s === '×';
}

function readCallTableCache_(prefix) {
  const cache = CacheService.getScriptCache();
  const countStr = cache.get(prefix + 'chunks');
  if (!countStr) return null;
  const count = Number(countStr);
  if (!isFinite(count) || count <= 0) return null;
  const keys = [];
  for (let i = 0; i < count; i++) keys.push(prefix + 'part_' + i);
  const parts = cache.getAll(keys);
  let text = '';
  for (let i = 0; i < count; i++) {
    const chunk = parts[keys[i]];
    if (chunk === undefined || chunk === null) return null;
    text += chunk;
  }
  return text;
}

function writeCallTableCache_(prefix, text, ttlSec) {
  const cache = CacheService.getScriptCache();
  const count = Math.ceil(text.length / CALLTABLE_CACHE_CHUNK_SIZE) || 1;
  const entries = {};
  entries[prefix + 'chunks'] = String(count);
  for (let i = 0; i < count; i++) {
    entries[prefix + 'part_' + i] = text.slice(i * CALLTABLE_CACHE_CHUNK_SIZE, (i + 1) * CALLTABLE_CACHE_CHUNK_SIZE);
  }
  cache.putAll(entries, ttlSec);
}

function clearCallTableCache_(prefix) {
  const cache = CacheService.getScriptCache();
  const countStr = cache.get(prefix + 'chunks');
  const keys = [prefix + 'chunks'];
  const count = Number(countStr);
  if (isFinite(count) && count > 0) {
    for (let i = 0; i < count; i++) keys.push(prefix + 'part_' + i);
  }
  cache.removeAll(keys);
}
