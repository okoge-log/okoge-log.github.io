/**
 * 呼称レコード作成ツール (スプレッドシート「呼称」シートへの一括追加)
 * 画面契約 (HANDOFF.md 4.2 / 4.3 / 11章):
 *   - getSeedOptions() -> { chars: [{ id, name, brandIds, type }], brands: [{ id, name }], types: [] }
 *   - previewSeed(cfg) / runSeed(cfg) -> { label, total, existing, newCount, names[], created, remaining, selfSkipped? }
 *   - 重複判定は「呼ぶ側ID|呼ばれる側ID」(既存レコードは変更しない)
 *   - runSeed は LockService で排他制御し、R+5桁連番を採番して setValues で一括書き込みする
 */

function getSeedOptions() {
  const chars = getCharacters(false);
  const masters = getMasters(false);
  const typeSet = {};

  const outChars = chars.map(function (c) {
    if (c.type) typeSet[c.type] = true;
    return {
      id: c.id,
      name: c.name,
      brandIds: c.brandIds || [],
      type: c.type || '',
    };
  });

  const types = Object.keys(typeSet).sort(function (a, b) {
    return a.localeCompare(b, 'ja');
  });

  const brands = masters.brands.map(function (b) {
    return { id: b.id, name: b.name };
  });

  return { chars: outChars, brands: brands, types: types };
}

function resolveSeedCharacter_(chars, id, name) {
  const cid = cleanText_(id);
  if (cid) {
    for (let i = 0; i < chars.length; i++) {
      if (chars[i].id === cid) return chars[i];
    }
  }
  const cname = cleanText_(name);
  if (cname) {
    for (let i = 0; i < chars.length; i++) {
      if (chars[i].name === cname) return chars[i];
    }
  }
  return null;
}

function matchesSeedBulkCondition_(charObj, brandIds, brandMatch, targetTypes) {
  if (brandIds.length > 0) {
    const owned = charObj.brandIds || [];
    if (brandMatch === 'all') {
      for (let i = 0; i < brandIds.length; i++) {
        if (owned.indexOf(brandIds[i]) === -1) return false;
      }
    } else {
      let any = false;
      for (let i = 0; i < brandIds.length; i++) {
        if (owned.indexOf(brandIds[i]) !== -1) {
          any = true;
          break;
        }
      }
      if (!any) return false;
    }
  }

  if (targetTypes.length > 0) {
    if (!charObj.type || targetTypes.indexOf(charObj.type) === -1) return false;
  }

  return true;
}

function readExistingPairIndex_() {
  const rows = getSheetRows_(CT_ADMIN_SHEETS.ADDRESSING);
  const pairSet = {};
  let maxSeq = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const id = cleanText_(r[CT_ADMIN_ADDR_COLS.ID]);
    const m = /^R(\d+)$/.exec(id);
    if (m) {
      const seq = Number(m[1]);
      if (isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }

    const groupName = cleanText_(r[CT_ADMIN_ADDR_COLS.TARGET_GROUP]);
    if (groupName) continue; // グループ呼称行は個別ペア重複判定から除外

    const mainId = cleanText_(r[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID]);
    const targetIds = splitIdList_(r[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID]);
    if (!mainId || targetIds.length !== 1) continue;
    pairSet[mainId + '|' + targetIds[0]] = true;
  }

  return { pairSet: pairSet, maxSeq: maxSeq };
}

function planSeed_(cfg) {
  if (!cfg || typeof cfg !== 'object') throw new Error('条件が指定されていません');
  const mode = cleanText_(cfg.mode);
  const chars = getCharacters(false);
  const idx = readExistingPairIndex_();
  const candidates = []; // { mainChar, targetChar, text }
  let label = '';
  let selfSkipped = false;

  if (mode === 'bulk') {
    const speaker = resolveSeedCharacter_(chars, cfg.speakerId, cfg.speaker);
    if (!speaker) throw new Error('呼ぶ側のキャラクターが見つかりません: ' + cleanText_(cfg.speaker || cfg.speakerId));

    const brands = Array.isArray(cfg.brands) ? cfg.brands.map(cleanText_).filter(Boolean) : [];
    const brandMatch = cfg.brandMatch === 'all' ? 'all' : 'any';
    const targetTypes = Array.isArray(cfg.targetType) ? cfg.targetType.map(cleanText_).filter(Boolean) : [];
    const includeSelf = Boolean(cfg.includeSelf);
    const text = cleanText_(cfg.text);
    const selfText = cleanText_(cfg.selfText);

    label = speaker.name + ' の一括作成';

    for (let i = 0; i < chars.length; i++) {
      const target = chars[i];
      const matched = matchesSeedBulkCondition_(target, brands, brandMatch, targetTypes);
      if (target.id === speaker.id) {
        if (includeSelf) {
          if (matched) {
            candidates.push({ mainChar: speaker, targetChar: speaker, text: selfText });
          } else {
            selfSkipped = true;
          }
        }
        continue;
      }
      if (!matched) continue;
      candidates.push({ mainChar: speaker, targetChar: target, text: text });
    }
  } else if (mode === 'pair') {
    const speaker = resolveSeedCharacter_(chars, cfg.speakerId, cfg.speaker);
    const target = resolveSeedCharacter_(chars, cfg.targetId, cfg.target);
    if (!speaker) throw new Error('呼ぶ側のキャラクターが見つかりません: ' + cleanText_(cfg.speaker || cfg.speakerId));
    if (!target) throw new Error('呼ばれる側のキャラクターが見つかりません: ' + cleanText_(cfg.target || cfg.targetId));

    const includeReverse = Boolean(cfg.includeReverse);
    const text = cleanText_(cfg.text);
    const reverseText = cleanText_(cfg.reverseText);

    label = speaker.name + ' → ' + target.name + (includeReverse && speaker.id !== target.id ? ' (双方向)' : '');
    candidates.push({ mainChar: speaker, targetChar: target, text: text });
    if (includeReverse && speaker.id !== target.id) {
      candidates.push({ mainChar: target, targetChar: speaker, text: reverseText });
    }
  } else {
    throw new Error('不明な作成モードです: ' + mode);
  }

  const toCreate = [];
  const seenPlanned = {};
  let existingCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const pairKey = c.mainChar.id + '|' + c.targetChar.id;
    if (seenPlanned[pairKey]) continue;
    seenPlanned[pairKey] = true;

    if (idx.pairSet[pairKey]) {
      existingCount++;
      continue;
    }
    toCreate.push(c);
  }

  return {
    label: label,
    total: toCreate.length + existingCount,
    existing: existingCount,
    newCount: toCreate.length,
    names: toCreate.map(function (c) {
      return c.mainChar.name + ' → ' + c.targetChar.name + (c.text ? '「' + c.text + '」' : '（未入力枠）');
    }),
    toCreate: toCreate,
    maxSeq: idx.maxSeq,
    selfSkipped: selfSkipped,
  };
}

function previewSeed(cfg) {
  const plan = planSeed_(cfg);
  const res = {
    label: plan.label,
    total: plan.total,
    existing: plan.existing,
    newCount: plan.newCount,
    names: plan.names,
    created: 0,
    remaining: plan.newCount,
  };
  if (plan.selfSkipped) res.selfSkipped = true;
  return res;
}

function runSeed(cfg) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const plan = planSeed_(cfg);
    if (plan.toCreate.length === 0) {
      const emptyRes = {
        label: plan.label,
        total: plan.total,
        existing: plan.existing,
        newCount: 0,
        names: [],
        created: 0,
        remaining: 0,
      };
      if (plan.selfSkipped) emptyRes.selfSkipped = true;
      return emptyRes;
    }

    let seq = plan.maxSeq;
    const rowObjects = plan.toCreate.map(function (c) {
      seq += 1;
      const newId = 'R' + String(seq).padStart(5, '0');
      const obj = {};
      obj[CT_ADMIN_ADDR_COLS.ID] = newId;
      obj[CT_ADMIN_ADDR_COLS.NAME] = c.mainChar.name + ' → ' + c.targetChar.name;
      obj[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID] = c.mainChar.id;
      obj[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID] = c.targetChar.id;
      obj[CT_ADMIN_ADDR_COLS.TARGET_GROUP] = '';
      obj[CT_ADMIN_ADDR_COLS.CALL_NAME] = c.text;
      obj[CT_ADMIN_ADDR_COLS.PRIORITY] = '';
      obj[CT_ADMIN_ADDR_COLS.NOTE] = '';
      return obj;
    });

    const created = appendRows_(CT_ADMIN_SHEETS.ADDRESSING, rowObjects);
    clearChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING);

    const res = {
      label: plan.label,
      total: plan.total,
      existing: plan.existing,
      newCount: plan.newCount,
      names: plan.names,
      created: created,
      remaining: Math.max(0, plan.newCount - created),
    };
    if (plan.selfSkipped) res.selfSkipped = true;
    const refreshWarning = refreshPublicCallTable_();
    if (refreshWarning) res.warnings = [refreshWarning];
    return res;
  } finally {
    lock.releaseLock();
  }
}
