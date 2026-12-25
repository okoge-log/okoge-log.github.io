/**
 * 呼称表 JSON（src/data/call-table.json）の形を揃える。
 * シート列と GAS の version 2 応答の両方を、同じ { brands, units, characters, items } にする。
 */

export const cleanText = (value) => (value === null || value === undefined ? '' : String(value).trim());

export function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = cleanText(value);
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function positiveNumber(value) {
  const n = toNumber(value);
  return n !== null && n > 0 ? n : null;
}

export function splitIds(value) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      const id = cleanText(item);
      if (id && !out.includes(id)) out.push(id);
    }
    return out;
  }
  const out = [];
  for (const part of cleanText(value).split(/[,、，\n]/)) {
    const id = part.trim();
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** サムネイルは `sidem/1.webp` のような相対パスだけ残す。絶対 URL は /thumbs/ 以降を使う。 */
export function thumbPath(value) {
  const raw = cleanText(value);
  if (!raw) return '';
  let file = raw;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    try {
      const url = new URL(raw);
      const marker = '/thumbs/';
      const at = url.pathname.indexOf(marker);
      if (at < 0) return '';
      file = decodeURIComponent(url.pathname.slice(at + marker.length));
    } catch {
      return '';
    }
  }
  file = file.replace(/^\/+/, '');
  if (!file || /[\\?#]/.test(file)) return '';
  const parts = file.split('/');
  if (parts.length < 2 || parts.some((part) => !part || part === '.' || part === '..')) return '';
  return callThumbFromWeb(parts.join('/')) || parts.join('/');
}

/** サイトの共通アイコン `/images/icons/...` を、呼称表 thumb (`sidem/1.webp`) に戻す */
export function callThumbFromWeb(value) {
  const file = cleanText(value).replace(/^\/+/, '');
  const sidem = /^images\/icons\/(\d+)\.webp$/i.exec(file);
  if (sidem) return `sidem/${Number(sidem[1])}.webp`;
  const brand = /^images\/icons\/([a-z0-9][a-z0-9-]*)\/(\d+)\.webp$/i.exec(file);
  if (brand) return `${brand[1].toLowerCase()}/${Number(brand[2])}.webp`;
  return '';
}

const THUMB_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const THUMB_REL_RE = /(?:^|\/)([a-z0-9][a-z0-9-]*)\/([1-9]\d*)\.webp$/i;

/** 相対パスか、末尾が slug/No.webp の URL を sidem/1.webp に揃える。それ以外は空 */
export function callThumbRel(value) {
  const text = String(value ?? '')
    .trim()
    .split(/[?#]/)[0];
  if (text.includes('..') || text.includes('\\')) return '';
  const fromWeb = callThumbFromWeb(text);
  if (fromWeb) return fromWeb;
  const m = text.match(THUMB_REL_RE);
  if (!m || !THUMB_SLUG_RE.test(m[1].toLowerCase())) return '';
  return `${m[1].toLowerCase()}/${m[2]}.webp`;
}

/** 呼称表 thumb を、サイトの共通アイコン `/images/icons/...` にする */
export function webFromCallThumb(value) {
  const file = cleanText(value).replace(/^\/+/, '');
  const matched = /^([a-z0-9][a-z0-9-]*)\/(\d+)\.webp$/i.exec(file);
  if (!matched) return '';
  const slug = matched[1].toLowerCase();
  const name = `${String(Number(matched[2])).padStart(2, '0')}.webp`;
  return slug === 'sidem' ? `/images/icons/${name}` : `/images/icons/${slug}/${name}`;
}

function byNoThenName(a, b) {
  const na = a.no === null || a.no === undefined ? Number.POSITIVE_INFINITY : a.no;
  const nb = b.no === null || b.no === undefined ? Number.POSITIVE_INFINITY : b.no;
  if (na !== nb) return na - nb;
  return String(a.name || '').localeCompare(String(b.name || ''), 'ja');
}

function brandOf(row) {
  const id = cleanText(row.id || row['ブランドID']);
  const name = cleanText(row.name || row['名前']);
  if (!id || !name) return null;
  const shortName = cleanText(row.shortName || row['略称（タグ）']);
  return {
    id,
    name,
    ...(shortName ? { shortName } : {}),
    color: cleanText(row.color || row['カラーコード']),
    no: toNumber(row.no ?? row['No']),
  };
}

function unitOf(row) {
  const id = cleanText(row.id || row['ユニットID']);
  const name = cleanText(row.name || row['名前']);
  if (!id || !name) return null;
  return {
    id,
    name,
    color: cleanText(row.color || row['カラーコード']),
    no: toNumber(row.no ?? row['No']),
    brandIds: splitIds(row.brandIds || row.brandId || row['ブランドID']),
  };
}

function characterOf(row) {
  const id = cleanText(row.id || row.ID || row['ID']);
  const name = cleanText(row.name || row['名前']);
  if (!id || !name) return null;
  const age = toNumber(row.age ?? row['年齢']);
  const ageLabel = cleanText(row.ageLabel || row['年齢（特殊表記）']);
  const type = cleanText(row.type || row['キャラクタータイプ']);
  const reading = cleanText(row.reading || row['読み']);
  const note = cleanText(row.note || row['備考']);
  const romaji = cleanText(row.romaji || row['ローマ字表記']);
  const attribute = cleanText(row.attribute || row['属性']);
  const bloodType = cleanText(row.bloodType || row['血液型']);
  const handedness = cleanText(row.handedness || row['利き手']);
  const birthplace = cleanText(row.birthplace || row['出身地']);
  const hobby = cleanText(row.hobby || row['趣味']);
  const cv = cleanText(row.cv || row['CV']);
  const skill = cleanText(row.skill || row['特技']);
  const likes = cleanText(row.likes || row['好きなもの']);
  const affiliation = cleanText(row.affiliation || row['所属']);
  const otherAffiliation = cleanText(row.otherAffiliation || row['所属（その他）']);
  const color = cleanText(row.color || row['個人カラーコード']);
  const officialUrl = cleanText(row.officialUrl || row['公式紹介ページ']);
  const weightLabel = cleanText(row.weightLabel || row['体重（特殊表記）'] || row['体重(特殊表記）']);
  const bustLabel = cleanText(row.bustLabel || row['スリーサイズ(B)(特殊表記）']);
  const waistLabel = cleanText(row.waistLabel || row['スリーサイズ(W)(特殊表記）']);
  const hipLabel = cleanText(row.hipLabel || row['スリーサイズ(H)(特殊表記）']);
  const zodiacLabel = cleanText(row.zodiacLabel || row['星座(特殊表記）']);
  const relatedIds = splitIds(row.relatedIds);
  const birthMonth = positiveNumber(row.birthMonth ?? row['誕生日（月）']);
  const birthDay = positiveNumber(row.birthDay ?? row['誕生日（日）']);
  const height = positiveNumber(row.height ?? row['身長']);
  const weight = positiveNumber(row.weight ?? row['体重']);
  const bust = positiveNumber(row.bust ?? row['スリーサイズ(B)']);
  const hip = positiveNumber(row.hip ?? row['スリーサイズ(H)']);
  const waist = positiveNumber(row.waist ?? row['スリーサイズ(W)']);
  const grade = positiveNumber(row.grade ?? row['学年']);
  const thumb = thumbPath(row.thumbFile || row.thumb || row['サムネイル（ファイル名）']);
  return {
    id,
    name,
    no: toNumber(row.no ?? row['No']),
    age: age !== null && age > 0 ? age : null,
    ...(ageLabel ? { ageLabel } : {}),
    ...(type ? { type } : {}),
    ...(reading ? { reading } : {}),
    ...(note ? { note } : {}),
    ...(romaji ? { romaji } : {}),
    ...(cv ? { cv } : {}),
    ...(relatedIds.length ? { relatedIds } : {}),
    ...(attribute ? { attribute } : {}),
    ...(bloodType ? { bloodType } : {}),
    ...(handedness ? { handedness } : {}),
    ...(birthplace ? { birthplace } : {}),
    ...(hobby ? { hobby } : {}),
    ...(skill ? { skill } : {}),
    ...(likes ? { likes } : {}),
    ...(affiliation ? { affiliation } : {}),
    ...(otherAffiliation ? { otherAffiliation } : {}),
    ...(color ? { color } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    ...(weightLabel ? { weightLabel } : {}),
    ...(bustLabel ? { bustLabel } : {}),
    ...(waistLabel ? { waistLabel } : {}),
    ...(hipLabel ? { hipLabel } : {}),
    ...(zodiacLabel ? { zodiacLabel } : {}),
    ...(birthMonth !== null ? { birthMonth } : {}),
    ...(birthDay !== null ? { birthDay } : {}),
    ...(height !== null ? { height } : {}),
    ...(weight !== null ? { weight } : {}),
    ...(bust !== null ? { bust } : {}),
    ...(hip !== null ? { hip } : {}),
    ...(waist !== null ? { waist } : {}),
    ...(grade !== null ? { grade } : {}),
    ...(thumb ? { thumb } : {}),
    brandIds: splitIds(row.brandIds || row.brandId || row['ブランドID']),
    unitIds: splitIds(row.unitIds || row.unitId || row['ユニットID']),
  };
}

function hidden(value) {
  if (value === false) return true;
  const text = cleanText(value).toLowerCase();
  return text === 'false' || text === '0' || text === '非公開';
}

function itemFromApi(row) {
  const callName = cleanText(row.callName || row['呼び方']);
  const caller = cleanText(row.caller || row['呼ぶ側']);
  const callerId = cleanText(row.callerId || row['メインキャラID']);
  const targetGroup = cleanText(row.targetGroup || row['対象グループ名']);
  const target = cleanText(row.target || row['呼ばれる側']);
  if (!callName || !(caller || callerId) || !(target || targetGroup || splitIds(row.targetId || row.targetIds || row['対象キャラID']).length)) {
    return null;
  }
  const id = cleanText(row.id || row.ID || row['ID']);
  const targetId = cleanText(row.targetId);
  const targetIds = splitIds(row.targetIds || (!targetGroup ? row['対象キャラID'] : row.targetIds));
  const priority = toNumber(row.priority ?? row['優先度']);
  const note = cleanText(row.note || row['備考・ソース']);
  const entry = {
    ...(id ? { id } : {}),
    ...(callerId ? { callerId } : {}),
    ...(caller ? { caller } : {}),
    ...(targetId ? { targetId } : {}),
    ...(target ? { target } : {}),
    ...(targetGroup ? { targetGroup } : {}),
    ...(targetIds.length ? { targetIds } : {}),
    callName,
  };
  if (Array.isArray(row.targetMembers) && row.targetMembers.length) entry.targetMembers = row.targetMembers.map(cleanText).filter(Boolean);
  if (cleanText(row.firstPerson)) entry.firstPerson = cleanText(row.firstPerson);
  if (priority !== null) entry.priority = priority;
  if (note) entry.note = note;
  for (const key of ['callPattern', 'honorificPattern', 'firstPersonPattern']) {
    const text = cleanText(row[key]);
    if (text) entry[key] = text;
  }
  if (row.isSelf === true) entry.isSelf = true;
  if (row.callerIsGroup === true) entry.callerIsGroup = true;
  if (Array.isArray(row.relatedNos) && row.relatedNos.length) entry.relatedNos = row.relatedNos;
  if (Array.isArray(row.subNos) && row.subNos.length) entry.subNos = row.subNos;
  return entry;
}

function itemsFromSheetRows(rows, characters) {
  const byId = new Map(characters.map((c) => [c.id, c]));
  const firstPersons = new Map();
  const raw = [];
  for (const row of rows) {
    if (hidden(row['公開'] ?? row.public)) continue;
    const callName = cleanText(row['呼び方'] ?? row.callName);
    const callerId = cleanText(row['メインキャラID'] ?? row.callerId);
    const targetGroup = cleanText(row['対象グループ名'] ?? row.targetGroup);
    const targetIds = splitIds(row['対象キャラID'] ?? row.targetIds ?? row.targetId);
    if (!callName || !callerId || (!targetGroup && targetIds.length === 0)) continue;
    const caller = byId.get(callerId);
    if (!caller) continue;
    const id = cleanText(row.ID || row.id || row['ID']);
    const priority = toNumber(row['優先度'] ?? row.priority);
    const note = cleanText(row['備考・ソース'] ?? row.note);
    const extra = {};
    if (priority !== null) extra.priority = priority;
    if (note) extra.note = note;
    const callPattern = cleanText(row['呼称パターン'] ?? row.callPattern);
    const honorificPattern = cleanText(row['敬称パターン'] ?? row.honorificPattern);
    const firstPersonPattern = cleanText(row['一人称パターン'] ?? row.firstPersonPattern);
    if (callPattern) extra.callPattern = callPattern;
    if (honorificPattern) extra.honorificPattern = honorificPattern;
    if (firstPersonPattern) extra.firstPersonPattern = firstPersonPattern;

    if (targetGroup) {
      raw.push({
        ...(id ? { id } : {}),
        callerId,
        caller: caller.name,
        target: '',
        targetGroup,
        targetIds,
        targetMembers: targetIds.map((cid) => byId.get(cid)?.name).filter(Boolean),
        callName,
        ...extra,
      });
      continue;
    }
    for (const targetId of targetIds) {
      const target = byId.get(targetId);
      if (!target) continue;
      const isSelf = callerId === targetId;
      if (isSelf) {
        const list = firstPersons.get(callerId) || [];
        if (!list.includes(callName)) list.push(callName);
        firstPersons.set(callerId, list);
      }
      raw.push({
        ...(id ? { id } : {}),
        callerId,
        caller: caller.name,
        targetId,
        target: target.name,
        callName,
        ...(isSelf ? { isSelf: true } : {}),
        ...extra,
      });
    }
  }
  return raw.map((entry) => {
    const names = firstPersons.get(entry.callerId);
    if (names && names.length && !entry.isSelf) entry.firstPerson = names.join(' / ');
    return entry;
  });
}

export function canonicalCallTable(raw, { updatedAt = new Date().toISOString() } = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const brandRows = Array.isArray(source.brands) ? source.brands : [];
  const brands = brandRows.map(brandOf).filter(Boolean).sort(byNoThenName);
  const brandOrder = new Map(brands.map((b, i) => [b.id, b.no ?? 1000 + i]));
  const unitRows = Array.isArray(source.units) ? source.units : [];
  const units = unitRows
    .map(unitOf)
    .filter(Boolean)
    .sort((a, b) => {
      const ba = a.brandIds.length ? (brandOrder.get(a.brandIds[0]) ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
      const bb = b.brandIds.length ? (brandOrder.get(b.brandIds[0]) ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
      if (ba !== bb) return ba - bb;
      return byNoThenName(a, b);
    });
  const characterRows = Array.isArray(source.characters) ? source.characters : [];
  const characters = characterRows.map(characterOf).filter(Boolean).sort(byNoThenName);
  const itemRows = Array.isArray(source.items) ? source.items : Array.isArray(source.entries) ? source.entries : [];
  const sheetItems = itemRows.some((row) => row && (row['呼び方'] || row['メインキャラID'])) && !itemRows.some((row) => row && row.callName);
  const items = sheetItems ? itemsFromSheetRows(itemRows, characters) : itemRows.map(itemFromApi).filter(Boolean);
  return { version: 2, updatedAt, brands, units, characters, items };
}

export function canonicalFromSheets({ brands = [], units = [], characters = [], items = [] } = {}, options) {
  return canonicalCallTable({ brands, units, characters, items }, options);
}

export function nextCharacterId(characters) {
  let max = 0;
  for (const character of characters) {
    const matched = /^C(\d+)$/.exec(cleanText(character.id));
    if (matched) max = Math.max(max, Number(matched[1]));
  }
  return `C${String(max + 1).padStart(4, '0')}`;
}

export function prepareCharacterWrite(input, dataset) {
  const src = input || {};
  const data = dataset || { brands: [], units: [], characters: [] };
  const characters = Array.isArray(data.characters) ? data.characters : [];
  const name = cleanText(src.name);
  if (!name) return { ok: false, message: '名前は必須です。' };

  const requestedId = cleanText(src.id);
  let mode = 'create';
  let id = requestedId;
  if (requestedId) {
    if (!/^C\d+$/.test(requestedId)) return { ok: false, message: `ID は C と数字です: ${requestedId}` };
    if (!characters.some((row) => row.id === requestedId)) {
      return { ok: false, message: `指定した ID のキャラクターがありません: ${requestedId}` };
    }
    mode = 'update';
  } else {
    id = nextCharacterId(characters);
  }
  if (characters.some((row) => row.id !== id && row.name === name)) {
    return { ok: false, message: `同じ名前のキャラクターが既にあります: ${name}` };
  }

  const no = src.no === null || src.no === undefined || cleanText(src.no) === '' ? null : toNumber(src.no);
  if (src.no !== null && src.no !== undefined && cleanText(src.no) !== '' && no === null) {
    return { ok: false, message: 'No は数値にしてください。' };
  }
  const ageEmpty = src.age === null || src.age === undefined || cleanText(src.age) === '';
  const age = ageEmpty ? null : toNumber(src.age);
  if (!ageEmpty && age === null) return { ok: false, message: '年齢は数値にしてください。' };
  if (age !== null && age <= 0) return { ok: false, message: '年齢は 1 以上の数値にしてください。' };

  const brandIds = splitIds(src.brandIds);
  const unitIds = splitIds(src.unitIds);
  const brandSet = new Set((data.brands || []).map((b) => b.id));
  const unitSet = new Set((data.units || []).map((u) => u.id));
  for (const brandId of brandIds) {
    if (!brandSet.has(brandId)) return { ok: false, message: `不明なブランドIDです: ${brandId}` };
  }
  for (const unitId of unitIds) {
    if (!unitSet.has(unitId)) return { ok: false, message: `不明なユニットIDです: ${unitId}` };
  }
  const thumbRaw = cleanText(src.thumb);
  const thumb = thumbRaw ? thumbPath(thumbRaw) : '';
  if (thumbRaw && !thumb) return { ok: false, message: 'サムネイルはフォルダを含む相対パスにしてください（例: sidem/1.webp）。' };

  const optionalText = (key) => cleanText(src[key]);
  const optionalNumber = (key, label) => {
    if (src[key] === null || src[key] === undefined || cleanText(src[key]) === '') return { ok: true, value: null };
    const n = toNumber(src[key]);
    if (n === null) return { ok: false, message: `${label} は数値にしてください。` };
    return { ok: true, value: n };
  };
  const numbers = [
    ['birthMonth', '誕生日（月）'],
    ['birthDay', '誕生日（日）'],
    ['height', '身長'],
    ['weight', '体重'],
    ['bust', 'スリーサイズ(B)'],
    ['waist', 'スリーサイズ(W)'],
    ['hip', 'スリーサイズ(H)'],
    ['grade', '学年'],
  ];
  const parsedNumbers = {};
  for (const [key, label] of numbers) {
    const parsed = optionalNumber(key, label);
    if (!parsed.ok) return parsed;
    parsedNumbers[key] = parsed.value;
  }
  const relatedIds = [];
  for (const related of splitIds(src.relatedIds)) {
    let relatedId = related;
    if (!characters.some((row) => row.id === relatedId)) {
      const named = characters.filter((row) => row.name === related);
      if (named.length === 1) relatedId = named[0].id;
      else if (named.length > 1) return { ok: false, message: `同じ名前の関連キャラクターが複数あります: ${related}` };
      else return { ok: false, message: `不明な関連キャラクターです: ${related}` };
    }
    if (relatedId !== id && !relatedIds.includes(relatedId)) relatedIds.push(relatedId);
  }
  const colorRaw = optionalText('color').replace(/^#/, '');
  if (colorRaw && !/^[0-9a-fA-F]{6}$/.test(colorRaw)) {
    return { ok: false, message: '個人カラーコードは #rrggbb にしてください。' };
  }
  const officialUrl = optionalText('officialUrl');
  if (officialUrl && !/^https?:\/\//i.test(officialUrl)) {
    return { ok: false, message: '公式紹介ページは http(s) の URL にしてください。' };
  }

  const ageLabel = cleanText(src.ageLabel);
  const type = cleanText(src.type);
  const reading = cleanText(src.reading);
  const note = cleanText(src.note);
  const textFields = [
    'romaji',
    'cv',
    'attribute',
    'bloodType',
    'handedness',
    'birthplace',
    'hobby',
    'skill',
    'likes',
    'affiliation',
    'otherAffiliation',
    'weightLabel',
    'bustLabel',
    'waistLabel',
    'hipLabel',
    'zodiacLabel',
  ];
  const character = {
    id,
    name,
    no,
    age,
    ...(ageLabel ? { ageLabel } : {}),
    ...(type ? { type } : {}),
    ...(reading ? { reading } : {}),
    ...(note ? { note } : {}),
    ...(thumb ? { thumb } : {}),
    ...(relatedIds.length ? { relatedIds } : {}),
    ...(colorRaw ? { color: `#${colorRaw.toLowerCase()}` } : {}),
    ...(officialUrl ? { officialUrl } : {}),
    brandIds,
    unitIds,
  };
  for (const key of textFields) {
    const value = optionalText(key);
    if (value) character[key] = value;
  }
  for (const [key] of numbers) {
    if (parsedNumbers[key] !== null) character[key] = parsedNumbers[key];
  }
  return { ok: true, mode, id, character };
}

const ROMAN = { 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III', 'Ⅳ': 'IV', 'Ⅴ': 'V' };
const compactCallKey = (value) =>
  String(value ?? '')
    .replace(/[ⅠⅡⅢⅣⅤ]/g, (ch) => ROMAN[ch])
    .replace(/[\s\u3000]/g, '');

function splitCallNames(text) {
  return String(text ?? '')
    .split(/[、,，\n]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

export function callPatternKey(caller, target, callName) {
  return [caller, target, callName].map(compactCallKey).join('\0');
}

function notionText(prop) {
  if (!Array.isArray(prop)) return '';
  return prop
    .map((part) => (Array.isArray(part) ? part[0] : part))
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim())
    .join(',');
}

/** 公開 Notion の呼称表行から、呼称パターン・敬称パターン・一人称パターンを取り出す */
export function notionPatternRows(schema, rows) {
  const titleKey = Object.entries(schema).find(([, def]) => def.type === 'title')?.[0];
  const keyOf = (name) => Object.entries(schema).find(([, def]) => def.name === name)?.[0];
  const callKey = keyOf('呼び方');
  const patternKey = keyOf('呼称パターン');
  const honorKey = keyOf('敬称パターン');
  const firstKey = keyOf('一人称パターン');
  const out = [];
  for (const row of rows) {
    const props = row.properties || {};
    const title = notionText(props[titleKey]);
    const parts = title.split(/\s*→\s*/);
    if (parts.length < 2) continue;
    const caller = parts[0].trim();
    const target = parts.slice(1).join('→').trim();
    const callPattern = notionText(props[patternKey]);
    const honorificPattern = notionText(props[honorKey]);
    const firstPersonPattern = notionText(props[firstKey]);
    for (const callName of splitCallNames(notionText(props[callKey]))) {
      out.push({ caller, target, callName, callPattern, honorificPattern, firstPersonPattern });
    }
  }
  return out;
}

const CALL_DETAIL_FIELDS = [
  ['callPattern', '呼称パターン'],
  ['honorificPattern', '敬称パターン'],
  ['firstPersonPattern', '一人称パターン'],
  ['note', '備考・ソース'],
];

/**
 * 1呼称1行の CSV を ID で割り当てる。
 * Notion は同じキャラの組の呼称を1セルにまとめているため、組で写すとパターンが混ざる。
 * CSV が空の項目は、以前写した値を消す。
 */
export function applyCsvCallDetails(dataset, rows) {
  const map = new Map();
  for (const row of rows) {
    const id = cleanText(row.ID ?? row.id);
    if (!id) continue;
    const detail = {};
    for (const [key, header] of CALL_DETAIL_FIELDS) detail[key] = cleanText(row[header] ?? row[key]);
    map.set(id, detail);
  }
  let linked = 0;
  const items = (dataset.items || []).map((item) => {
    const detail = item.id ? map.get(item.id) : undefined;
    if (!detail) return item;
    linked += 1;
    const next = { ...item };
    for (const [key] of CALL_DETAIL_FIELDS) {
      if (detail[key]) next[key] = detail[key];
      else delete next[key];
    }
    return next;
  });
  return { dataset: { ...dataset, items }, linked };
}

/** 呼ぶ側・対象・呼び方が一致する行へ、Notion のパターンを写す */
export function applyNotionCallPatterns(dataset, rows) {
  const map = new Map();
  for (const row of rows) {
    if (!row.callPattern && !row.honorificPattern && !row.firstPersonPattern) continue;
    map.set(callPatternKey(row.caller, row.target, row.callName), row);
  }
  let linked = 0;
  const items = (dataset.items || []).map((item) => {
    const row = map.get(callPatternKey(item.caller, item.targetGroup || item.target, item.callName));
    if (!row) return item;
    linked += 1;
    return {
      ...item,
      ...(row.callPattern ? { callPattern: row.callPattern } : {}),
      ...(row.honorificPattern ? { honorificPattern: row.honorificPattern } : {}),
      ...(row.firstPersonPattern ? { firstPersonPattern: row.firstPersonPattern } : {}),
    };
  });
  return { dataset: { ...dataset, items }, linked };
}

export function applyCharacter(dataset, character, mode) {
  const next = {
    ...dataset,
    sample: undefined,
    updatedAt: new Date().toISOString(),
    characters: [...(dataset.characters || [])],
    items: (dataset.items || []).map((item) => ({ ...item })),
  };
  delete next.sample;
  const previous = next.characters.find((row) => row.id === character.id);
  if (mode === 'create') next.characters.push(character);
  else next.characters = next.characters.map((row) => (row.id === character.id ? character : row));
  next.characters.sort(byNoThenName);
  const names = new Map(next.characters.map((row) => [row.id, row.name]));
  if (previous && previous.name !== character.name) {
    for (const item of next.items) {
      if (item.callerId === character.id) item.caller = character.name;
      if (item.targetId === character.id) item.target = character.name;
      if (Array.isArray(item.targetIds) && item.targetIds.includes(character.id)) {
        item.targetMembers = item.targetIds.map((cid) => names.get(cid)).filter(Boolean);
      }
    }
  }
  return next;
}
