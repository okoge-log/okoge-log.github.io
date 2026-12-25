/**
 * 呼称と好き＆嫌いの一覧編集。
 * 追加は末尾。並び替えは一覧の順を priority / order に書く。
 */
import { createHash } from 'node:crypto';

export const PREFERENCE_CATEGORIES = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'];

export const PREFERENCE_FIELDS = {
  好きな食べ物: 'likesFood',
  好きなもの・こと: 'likes',
  苦手な食べ物: 'dislikesFood',
  苦手なもの・こと: 'dislikes',
};

const text = (value) => (value === null || value === undefined ? '' : String(value).trim());

export function splitPreferenceText(value) {
  return text(value)
    .split(/[、,，､\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function joinPreferenceText(items) {
  return items.map((item) => text(item.name)).filter(Boolean).join('、');
}

export function preferenceId(character, category, name, used = new Set()) {
  const base = createHash('sha1').update(`${character}\0${category}\0${name}`).digest('hex').slice(0, 12);
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = `${base}${n}`;
    n += 1;
  }
  used.add(id);
  return id;
}

/** 既存の文字列項目から好き＆嫌い一覧を作る。既にある一覧は残す */
export function migratePreferences({ preferences = [], characters = [], callCharacters = [], notes = [] } = {}) {
  const out = preferences.map((row) => ({ ...row }));
  const used = new Set(out.map((row) => row.id));
  const has = (character, category, name) =>
    out.some((row) => row.character === character && row.category === category && row.name === name);
  const noteOf = (character, name) => {
    const hit = notes.find((row) => row.character === character && row.name === name && row.note);
    return hit ? text(hit.note) : '';
  };
  const append = (row) => {
    const sameCat = out.filter((item) => item.character === row.character && item.category === row.category);
    const order = sameCat.length ? Math.max(...sameCat.map((item) => Number(item.order) || 0)) + 1 : 0;
    out.push({ ...row, order });
  };
  const byName = new Map();
  for (const c of characters) if (c?.name) byName.set(c.name, c);
  for (const c of characters) {
    if (!c?.name) continue;
    for (const category of PREFERENCE_CATEGORIES) {
      for (const name of splitPreferenceText(c[PREFERENCE_FIELDS[category]])) {
        if (has(c.name, category, name)) continue;
        const note = noteOf(c.name, name);
        append({
          id: preferenceId(c.name, category, name, used),
          characterId: String(c.id ?? ''),
          character: c.name,
          category,
          name,
          note,
        });
      }
    }
  }
  for (const c of callCharacters) {
    if (!c?.name || !text(c.likes)) continue;
    const character = byName.get(c.name);
    const already = out.some((row) => row.character === c.name && (row.category === '好きなもの・こと' || row.category === '好きな食べ物'));
    if (already) continue;
    for (const name of splitPreferenceText(c.likes)) {
      if (has(c.name, '好きなもの・こと', name)) continue;
      append({
        id: preferenceId(c.name, '好きなもの・こと', name, used),
        characterId: character ? String(character.id ?? '') : String(c.id ?? ''),
        character: c.name,
        category: '好きなもの・こと',
        name,
        note: noteOf(c.name, name),
      });
    }
  }
  return out;
}

export function preferenceCategoryRank(category) {
  const index = PREFERENCE_CATEGORIES.indexOf(category);
  return index >= 0 ? index : PREFERENCE_CATEGORIES.length;
}

export function comparePreferenceRows(a, b) {
  const cat = preferenceCategoryRank(a.category) - preferenceCategoryRank(b.category);
  if (cat) return cat;
  const order = (Number(a.order) || 0) - (Number(b.order) || 0);
  if (order) return order;
  return String(a.id || '').localeCompare(String(b.id || ''));
}

export function preferencesOf(preferences, character) {
  return preferences
    .filter((row) => row.character === character)
    .sort(comparePreferenceRows);
}

function orderInCategory(item) {
  const raw = item?.order;
  if (raw !== undefined && raw !== null && raw !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** 並び順は各カテゴリ内の 0 始まり。items はカテゴリごとにまとめた順を想定 */
export function ordersForPreferenceItems(items) {
  const counters = {};
  return items.map((item) => {
    const category = PREFERENCE_CATEGORIES.includes(item.category) ? item.category : '好きなもの・こと';
    const explicit = orderInCategory(item);
    if (explicit !== null) {
      counters[category] = Math.max(counters[category] ?? 0, explicit + 1);
      return explicit;
    }
    const order = counters[category] ?? 0;
    counters[category] = order + 1;
    return order;
  });
}

/** 1キャラの好き＆嫌い一覧を、渡された順で置き換える。他キャラの行はそのまま */
export function replacePreferences(preferences, character, items, { characterId = '' } = {}) {
  const others = preferences.filter((row) => row.character !== character);
  const used = new Set(others.map((row) => row.id));
  const next = [];
  const cleaned = items.filter((item) => text(item.name));
  const orders = ordersForPreferenceItems(cleaned);
  cleaned.forEach((item, index) => {
    const name = text(item.name);
    const category = PREFERENCE_CATEGORIES.includes(item.category) ? item.category : '好きなもの・こと';
    let id = text(item.id);
    if (!id || used.has(id)) id = preferenceId(character, category, name, used);
    else used.add(id);
    const previous = preferences.find((row) => row.id === id && row.character === character) || {};
    const note = text(item.note);
    const status = text(item.status);
    const row = {
      ...previous,
      id,
      characterId: text(characterId || previous.characterId),
      character,
      category,
      name,
      note,
      ...(status ? { status } : {}),
      order: orders[index],
    };
    if (!status) delete row.status;
    next.push(row);
  });
  return [...others, ...next];
}

/** 好き＆嫌い一覧を、キャラクターDBの文字列項目へ戻す */
export function preferenceStrings(items) {
  const fields = { likes: '', likesFood: '', dislikes: '', dislikesFood: '' };
  for (const category of PREFERENCE_CATEGORIES) {
    fields[PREFERENCE_FIELDS[category]] = joinPreferenceText(items.filter((item) => item.category === category && item.status !== '保留'));
  }
  return fields;
}

export function callPairKey(entry) {
  const caller = text(entry.callerId || entry.caller);
  const target = entry.targetGroup ? `group:${text(entry.targetGroup)}` : entry.isSelf ? 'self' : text(entry.targetId || entry.target);
  return `${caller}|${target}`;
}

function priorityOf(entry) {
  const n = entry.priority;
  return typeof n === 'number' && Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

export function callsOfPair(items, key) {
  return items
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => callPairKey(entry) === key)
    .sort((a, b) => priorityOf(a.entry) - priorityOf(b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

export function nextCallId(items) {
  let max = 0;
  for (const item of items) {
    const matched = /^R(\d+)$/.exec(text(item.id));
    if (matched) max = Math.max(max, Number(matched[1]));
  }
  return `R${String(max + 1).padStart(5, '0')}`;
}

/**
 * 1組の呼称一覧を、渡された順で置き換える。他の組の呼称はそのまま残す。
 * 新しい呼称は一覧の末尾に置く想定で、priority は一覧順。
 */
export function replaceCallPair(items, pair, rows) {
  const key = callPairKey(pair);
  const others = items.filter((item) => callPairKey(item) !== key);
  const previous = callsOfPair(items, key);
  const used = new Set(others.map((item) => item.id).filter(Boolean));
  const next = [];
  for (const row of rows) {
    const callName = text(row.callName);
    if (!callName) continue;
    let id = text(row.id);
    if (!id || used.has(id) || next.some((item) => item.id === id)) {
      id = nextCallId([...others, ...next]);
    }
    used.add(id);
    const before = previous.find((item) => item.id === id) || {};
    const item = {
      ...before,
      id,
      callerId: text(pair.callerId),
      caller: text(pair.caller),
      targetId: text(pair.targetId),
      target: text(pair.target),
      callName,
      priority: next.length,
    };
    if (pair.targetGroup) {
      item.targetGroup = text(pair.targetGroup);
      item.targetIds = Array.isArray(pair.targetIds) ? pair.targetIds : before.targetIds || [];
      item.targetMembers = Array.isArray(pair.targetMembers) ? pair.targetMembers : before.targetMembers || [];
    } else {
      delete item.targetGroup;
      delete item.targetIds;
      delete item.targetMembers;
    }
    if (pair.isSelf) item.isSelf = true;
    else delete item.isSelf;
    for (const field of ['firstPerson', 'callPattern', 'honorificPattern', 'firstPersonPattern', 'note']) {
      const value = text(row[field]);
      if (value) item[field] = value;
      else delete item[field];
    }
    if (!item.targetId) delete item.targetId;
    next.push(item);
  }
  const insertAt = items.findIndex((item) => callPairKey(item) === key);
  if (insertAt < 0) return [...others, ...next];
  const before = items.slice(0, insertAt).filter((item) => callPairKey(item) !== key);
  const after = items.slice(insertAt).filter((item) => callPairKey(item) !== key);
  return [...before, ...next, ...after];
}
