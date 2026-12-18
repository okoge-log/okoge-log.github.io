/**
 * 呼称表検索 (スプレッドシート「呼称」シート)
 * 画面契約 (HANDOFF.md 4.2 / 4.3 / 8章):
 *   searchAddressing({ mainAll, mains, targetAll, targets })
 *   -> { rows: [{ main, target, group, call: [{ text, note }], called: [{ text, note }] }], warnings: [] }
 */

function loadAddressingRecords_(force) {
  if (!force) {
    const cached = readChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING);
    if (Array.isArray(cached)) return cached;
  }

  const rows = getSheetRows_(CT_ADMIN_SHEETS.ADDRESSING);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const callName = cleanText_(r[CT_ADMIN_ADDR_COLS.CALL_NAME]);
    if (!callName) continue; // 「呼び方」が空の入力枠は検索対象外

    const mainId = cleanText_(r[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID]);
    const targetIds = splitIdList_(r[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID]);
    const targetGroup = cleanText_(r[CT_ADMIN_ADDR_COLS.TARGET_GROUP]);
    if (!mainId || (!targetGroup && targetIds.length === 0)) continue;

    out.push({
      id: cleanText_(r[CT_ADMIN_ADDR_COLS.ID]),
      mainId: mainId,
      targetIds: targetIds,
      targetGroup: targetGroup,
      callName: callName,
      priority: toNullableNumber_(r[CT_ADMIN_ADDR_COLS.PRIORITY]),
      note: cleanText_(r[CT_ADMIN_ADDR_COLS.NOTE]),
      callPattern: cleanText_(r[CT_ADMIN_ADDR_COLS.CALL_PATTERN]),
      honorificPattern: cleanText_(r[CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN]),
      firstPersonPattern: cleanText_(r[CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN]),
      hidden: isHiddenAddressingFlag_(r[CT_ADMIN_ADDR_COLS.PUBLIC]),
      order: i,
    });
  }

  writeChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING, out, CT_ADMIN_CACHE_TTL_SEC);
  return out;
}

function mergeCallItems_(rawList) {
  if (!rawList || !rawList.length) return [];
  const sorted = rawList.slice().sort(function (a, b) {
    const pa = a.priority !== null ? a.priority : Number.POSITIVE_INFINITY;
    const pb = b.priority !== null ? b.priority : Number.POSITIVE_INFINITY;
    if (pa !== pb) return pa - pb;
    return a.order - b.order;
  });

  const merged = [];
  const byText = {};
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (byText[item.callName]) {
      const prev = byText[item.callName];
      if (item.note && (!prev.note || prev.note.indexOf(item.note) === -1)) {
        prev.note = prev.note ? prev.note + ' / ' + item.note : item.note;
      }
      if (!prev.sources) prev.sources = [];
      prev.sources.push(addressingSource_(item));
    } else {
      const entry = { text: item.callName, note: item.note || '', sources: [addressingSource_(item)] };
      byText[item.callName] = entry;
      merged.push(entry);
    }
  }
  return merged;
}

function calcPriorityBrand_(mainAll, mains, targetAll, targets, charMap) {
  const brandSet = {};
  const ids = [];
  if (!mainAll && Array.isArray(mains)) {
    for (let i = 0; i < mains.length; i++) ids.push(mains[i]);
  }
  if (!targetAll && Array.isArray(targets)) {
    for (let i = 0; i < targets.length; i++) ids.push(targets[i]);
  }
  for (let i = 0; i < ids.length; i++) {
    const c = charMap[ids[i]];
    if (!c || !c.brandIds) continue;
    for (let b = 0; b < c.brandIds.length; b++) {
      brandSet[c.brandIds[b]] = true;
    }
  }
  const keys = Object.keys(brandSet);
  return keys.length === 1 ? keys[0] : '';
}

function charBrandRank_(charObj, brandOrder, priorityBrandId) {
  if (!charObj || !charObj.brandIds || !charObj.brandIds.length) return Number.POSITIVE_INFINITY;
  if (priorityBrandId && charObj.brandIds.indexOf(priorityBrandId) !== -1) return -1;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < charObj.brandIds.length; i++) {
    const rank = brandOrder[charObj.brandIds[i]];
    if (rank !== undefined && rank < best) best = rank;
  }
  return best;
}

function compareChars_(aId, bId, charMap, brandOrder, priorityBrandId) {
  const ca = charMap[aId];
  const cb = charMap[bId];
  const ra = charBrandRank_(ca, brandOrder, priorityBrandId);
  const rb = charBrandRank_(cb, brandOrder, priorityBrandId);
  if (ra !== rb) return ra - rb;
  const na = ca && ca.no !== null ? ca.no : Number.POSITIVE_INFINITY;
  const nb = cb && cb.no !== null ? cb.no : Number.POSITIVE_INFINITY;
  if (na !== nb) return na - nb;
  const nameA = ca ? ca.name : aId;
  const nameB = cb ? cb.name : bId;
  return nameA.localeCompare(nameB, 'ja');
}

function searchAddressing(params) {
  const opt = params || {};
  const mainAll = Boolean(opt.mainAll);
  const targetAll = Boolean(opt.targetAll);
  const mains = Array.isArray(opt.mains) ? opt.mains.map(cleanText_).filter(Boolean) : [];
  const targets = Array.isArray(opt.targets) ? opt.targets.map(cleanText_).filter(Boolean) : [];

  const mainSet = {};
  for (let i = 0; i < mains.length; i++) mainSet[mains[i]] = true;
  const targetSet = {};
  for (let i = 0; i < targets.length; i++) targetSet[targets[i]] = true;

  if ((!mainAll && mains.length === 0) || (!targetAll && targets.length === 0)) {
    return { rows: [], warnings: [] };
  }

  const chars = getCharacters(false);
  const masters = getMasters(false);
  const records = loadAddressingRecords_(false);

  const charMap = {};
  for (let i = 0; i < chars.length; i++) charMap[chars[i].id] = chars[i];

  const brandOrder = {};
  for (let i = 0; i < masters.brands.length; i++) brandOrder[masters.brands[i].id] = i;

  const warnings = [];
  const dirMap = {}; // "callerId|targetId" -> rawRecord[]
  const candidatePairs = {}; // "callerId|targetId" -> [callerId, targetId]
  const groupBuckets = {}; // "callerId|groupName|sortedMembers" -> { main, name, members, items }

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (!charMap[rec.mainId]) continue;

    if (rec.targetGroup) {
      // グループ呼称: 呼ぶ側が条件に合い、呼ばれる側が「全員」またはメンバーの誰かが選択されているときに出す
      if (!mainAll && !mainSet[rec.mainId]) continue;
      const validMembers = rec.targetIds.filter(function (cid) {
        return Boolean(charMap[cid]);
      });
      if (!targetAll) {
        let hit = false;
        for (let m = 0; m < validMembers.length; m++) {
          if (targetSet[validMembers[m]]) {
            hit = true;
            break;
          }
        }
        if (!hit) continue;
      }
      const memberKey = validMembers.slice().sort().join(',');
      const gKey = rec.mainId + '|' + rec.targetGroup + '|' + memberKey;
      if (!groupBuckets[gKey]) {
        groupBuckets[gKey] = {
          main: rec.mainId,
          name: rec.targetGroup,
          members: validMembers,
          items: [],
        };
      }
      groupBuckets[gKey].items.push(rec);
    } else {
      for (let t = 0; t < rec.targetIds.length; t++) {
        const tid = rec.targetIds[t];
        if (!charMap[tid]) continue;
        const fwd = rec.mainId + '|' + tid;
        if (!dirMap[fwd]) dirMap[fwd] = [];
        dirMap[fwd].push(rec);

        if ((mainAll || mainSet[rec.mainId]) && (targetAll || targetSet[tid])) {
          candidatePairs[fwd] = [rec.mainId, tid];
        }
        if (rec.mainId !== tid && (mainAll || mainSet[tid]) && (targetAll || targetSet[rec.mainId])) {
          const rev = tid + '|' + rec.mainId;
          candidatePairs[rev] = [tid, rec.mainId];
        }
      }
    }
  }

  const individualRows = [];
  const pairKeys = Object.keys(candidatePairs);
  for (let i = 0; i < pairKeys.length; i++) {
    const pair = candidatePairs[pairKeys[i]];
    const a = pair[0];
    const b = pair[1];
    const call = mergeCallItems_(dirMap[a + '|' + b]);
    const called = a === b ? [] : mergeCallItems_(dirMap[b + '|' + a]);
    if (call.length === 0 && called.length === 0) continue;
    individualRows.push({
      main: a,
      target: b,
      group: null,
      call: call,
      called: called,
    });
  }

  const groupRows = [];
  const gKeys = Object.keys(groupBuckets);
  for (let i = 0; i < gKeys.length; i++) {
    const g = groupBuckets[gKeys[i]];
    const call = mergeCallItems_(g.items);
    if (!call.length) continue;
    groupRows.push({
      main: g.main,
      target: null,
      group: { name: g.name, members: g.members },
      call: call,
      called: [],
    });
  }

  const priorityBrandId = calcPriorityBrand_(mainAll, mains, targetAll, targets, charMap);

  individualRows.sort(function (a, b) {
    const c1 = compareChars_(a.main, b.main, charMap, brandOrder, priorityBrandId);
    if (c1 !== 0) return c1;
    return compareChars_(a.target, b.target, charMap, brandOrder, priorityBrandId);
  });

  groupRows.sort(function (a, b) {
    const c1 = compareChars_(a.main, b.main, charMap, brandOrder, priorityBrandId);
    if (c1 !== 0) return c1;
    return a.group.name.localeCompare(b.group.name, 'ja');
  });

  return {
    rows: individualRows.concat(groupRows),
    warnings: warnings,
  };
}

function addressingSource_(item) {
  const src = item || {};
  return {
    id: src.id || '',
    callName: src.callName || '',
    priority: src.priority === null || src.priority === undefined ? '' : src.priority,
    note: src.note || '',
    callPattern: src.callPattern || '',
    honorificPattern: src.honorificPattern || '',
    firstPersonPattern: src.firstPersonPattern || '',
    hidden: Boolean(src.hidden),
  };
}

function isHiddenAddressingFlag_(value) {
  if (value === false) return true;
  const s = cleanText_(value).toLowerCase();
  return s === 'false' || s === '0' || s === 'no' || s === '非公開' || s === '×';
}

/**
 * 検索結果の1行を更新する。
 * updateAddressingRecord({ id, callName, priority, note, callPattern, honorificPattern, firstPersonPattern, hidden })
 */
function updateAddressingRecord(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const headers = listSheetHeaders_(CT_ADMIN_SHEETS.ADDRESSING);
    const rows = getSheetRows_(CT_ADMIN_SHEETS.ADDRESSING);
    const planned = planAddressingUpdate_(payload, rows, headers);
    if (!hasHeader_(headers, CT_ADMIN_ADDR_COLS.CALL_NAME)) {
      throw new Error('「呼び方」列がありません');
    }
    const needed = [];
    const keys = Object.keys(planned.fields);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === CT_ADMIN_ADDR_COLS.CALL_NAME) continue;
      if (!hasHeader_(headers, keys[i])) needed.push(keys[i]);
    }
    ensureHeaders_(CT_ADMIN_SHEETS.ADDRESSING, needed);
    updateRowFields_(CT_ADMIN_SHEETS.ADDRESSING, CT_ADMIN_ADDR_COLS.ID, planned.id, planned.fields);
    clearChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING);
    return attachRefreshWarning_(planned.view);
  } finally {
    lock.releaseLock();
  }
}

function planAddressingUpdate_(payload, rows, headers) {
  const src = payload || {};
  const id = cleanText_(src.id);
  if (!id) throw new Error('編集する呼称IDがありません');
  const callName = requireText_(src.callName, '呼び方', 200);
  const priority = optionalInt_(src.priority, '優先度', null);
  const note = cleanText_(src.note);
  if (note.length > 2000) throw new Error('備考が長すぎます');
  const callPattern = joinTags_(src.callPattern);
  const honorificPattern = joinTags_(src.honorificPattern);
  const firstPersonPattern = joinTags_(src.firstPersonPattern);
  const hidden = Boolean(src.hidden);

  const list = rows || [];
  let found = -1;
  for (let i = 0; i < list.length; i++) {
    if (cleanText_(list[i][CT_ADMIN_ADDR_COLS.ID]) === id) {
      found = i;
      break;
    }
  }
  if (found < 0) throw new Error('呼称が見つかりません: ' + id);

  const current = list[found];
  const mainId = cleanText_(current[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID]);
  const groupName = cleanText_(current[CT_ADMIN_ADDR_COLS.TARGET_GROUP]);
  const targetIds = splitIdList_(current[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID]);
  const key = callDedupeKey_(mainId, groupName, targetIds, callName);
  for (let i = 0; i < list.length; i++) {
    if (i === found) continue;
    const otherMain = cleanText_(list[i][CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID]);
    const otherName = cleanText_(list[i][CT_ADMIN_ADDR_COLS.CALL_NAME]);
    if (!otherMain || !otherName) continue;
    const otherKey = callDedupeKey_(
      otherMain,
      cleanText_(list[i][CT_ADMIN_ADDR_COLS.TARGET_GROUP]),
      splitIdList_(list[i][CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID]),
      otherName
    );
    if (otherKey !== key) continue;
    const otherId = cleanText_(list[i][CT_ADMIN_ADDR_COLS.ID]);
    throw new Error('同じ呼び方が既にあります' + (otherId ? ' (' + otherId + ')' : '') + ': 「' + callName + '」');
  }

  const fields = {};
  fields[CT_ADMIN_ADDR_COLS.CALL_NAME] = callName;
  fields[CT_ADMIN_ADDR_COLS.PRIORITY] = priority;
  fields[CT_ADMIN_ADDR_COLS.NOTE] = note;
  fields[CT_ADMIN_ADDR_COLS.CALL_PATTERN] = callPattern;
  fields[CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN] = honorificPattern;
  fields[CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN] = firstPersonPattern;
  fields[CT_ADMIN_ADDR_COLS.PUBLIC] = hidden ? 'FALSE' : '';

  const warnings = [];
  if (!hasHeader_(headers, CT_ADMIN_ADDR_COLS.CALL_NAME)) warnings.push('「呼び方」列がありません');
  return {
    id: id,
    fields: fields,
    view: {
      id: id,
      callName: callName,
      priority: priority,
      note: note,
      callPattern: callPattern,
      honorificPattern: honorificPattern,
      firstPersonPattern: firstPersonPattern,
      hidden: hidden,
      warnings: warnings,
    },
  };
}
