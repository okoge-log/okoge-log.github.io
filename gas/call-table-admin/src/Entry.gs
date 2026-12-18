/**
 * 呼称表データ追加 (キャラクター / ユニット / 呼称)
 *
 * 画面契約:
 *   getEntryOptions() -> フォームの選択肢と次IDの目安
 *   previewEntry(payload) -> { kind, sheet, count, lines, warnings }
 *   commitEntry(payload) -> preview と同じ形 + created
 *
 * 追記は LockService 内でシートを読み直してから採番する。
 * 同じ呼び方 (呼ぶ側 + 対象 + 呼び方) は既存行を変えずに拒否する。
 */

var CT_ENTRY_MAX_CALL_LINES = 20;
var CT_ENTRY_MAX_CALL_BATCH = 100;

function getEntryOptions() {
  const ctx = buildEntryContext_();
  const typeSet = {};
  const characters = ctx.characters.map(function (c) {
    if (c.type) typeSet[c.type] = true;
    return {
      id: c.id,
      name: c.name,
      brandIds: c.brandIds || [],
      unitIds: c.unitIds || [],
      type: c.type || '',
      reading: c.reading || '',
      no: c.no || '',
      age: c.age || '',
      ageLabel: c.ageLabel || '',
      relatedIds: c.relatedIds || [],
      thumb: c.thumb || '',
      note: c.note || '',
      romaji: c.romaji || '',
      attribute: c.attribute || '',
      bloodType: c.bloodType || '',
      handedness: c.handedness || '',
      birthMonth: c.birthMonth || '',
      birthDay: c.birthDay || '',
      height: c.height || '',
      weight: c.weight || '',
      bust: c.bust || '',
      hip: c.hip || '',
      waist: c.waist || '',
      birthplace: c.birthplace || '',
      hobby: c.hobby || '',
    };
  });
  const types = Object.keys(typeSet).sort(function (a, b) {
    return a.localeCompare(b, 'ja');
  });

  return {
    characters: characters,
    brands: ctx.brands,
    units: ctx.units,
    types: types,
    patterns: ctx.patterns,
    groupNames: ctx.groupNames,
    columns: {
      reading: hasHeader_(ctx.characterHeaders, CT_ADMIN_CHAR_COLS.READING),
      yomi: hasHeader_(ctx.unitHeaders, CT_ADMIN_UNIT_COLS.YOMI),
      callPattern: hasHeader_(ctx.callHeaders, CT_ADMIN_ADDR_COLS.CALL_PATTERN),
      honorificPattern: hasHeader_(ctx.callHeaders, CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN),
      firstPersonPattern: hasHeader_(ctx.callHeaders, CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN),
      publicFlag: hasHeader_(ctx.callHeaders, CT_ADMIN_ADDR_COLS.PUBLIC),
    },
    nextIds: {
      character: nextSerialId_(
        ctx.characters.map(function (c) {
          return c.id;
        }),
        'C',
        4
      ),
      unit: nextSerialId_(
        ctx.units.map(function (u) {
          return u.id;
        }),
        'U',
        2
      ),
      call: nextSerialId_(ctx.callIds, 'R', 5),
    },
  };
}

function previewEntry(payload) {
  return planEntry_(payload, buildEntryContext_()).view;
}

function commitEntry(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const planned = planEntry_(payload, buildEntryContext_());
    if (planned.notePatch) {
      ensureHeaders_(planned.sheetName, planned.ensureHeaders || []);
      updateRowFields_(
        planned.sheetName,
        planned.notePatch.idColumn,
        planned.notePatch.id,
        planned.notePatch.fields
      );
      applyCharacterPatches_(planned.characterPatches || []);
      if (planned.sheetName === CT_ADMIN_SHEETS.CHARACTERS || (planned.characterPatches || []).length) {
        clearChunkedCache_(CT_ADMIN_CACHE_KEYS.CHARACTERS);
      } else if (planned.sheetName === CT_ADMIN_SHEETS.UNITS) {
        clearChunkedCache_(CT_ADMIN_CACHE_KEYS.MASTERS);
      }
      const noteView = planned.view;
      noteView.created = 0;
      return attachRefreshWarning_(noteView);
    }
    if (!planned.rows.length) throw new Error('追記する行がありません');
    ensureHeaders_(planned.sheetName, planned.ensureHeaders || []);
    const created = appendRows_(planned.sheetName, planned.rows);
    const patches = planned.characterPatches || [];
    applyCharacterPatches_(patches);
    if (planned.sheetName === CT_ADMIN_SHEETS.CHARACTERS || patches.length) {
      clearChunkedCache_(CT_ADMIN_CACHE_KEYS.CHARACTERS);
    }
    if (planned.sheetName === CT_ADMIN_SHEETS.UNITS) {
      clearChunkedCache_(CT_ADMIN_CACHE_KEYS.MASTERS);
    } else if (planned.sheetName === CT_ADMIN_SHEETS.ADDRESSING) {
      clearChunkedCache_(CT_ADMIN_CACHE_KEYS.ADDRESSING);
    }
    const view = planned.view;
    view.created = created;
    return attachRefreshWarning_(view);
  } finally {
    lock.releaseLock();
  }
}

function buildEntryContext_() {
  const characterHeaders = listSheetHeaders_(CT_ADMIN_SHEETS.CHARACTERS);
  const unitHeaders = listSheetHeaders_(CT_ADMIN_SHEETS.UNITS);
  const callHeaders = listSheetHeaders_(CT_ADMIN_SHEETS.ADDRESSING);
  const brandRows = getSheetRows_(CT_ADMIN_SHEETS.BRANDS);
  const charRows = getSheetRows_(CT_ADMIN_SHEETS.CHARACTERS);
  const unitRows = getSheetRows_(CT_ADMIN_SHEETS.UNITS);
  const callRows = getSheetRows_(CT_ADMIN_SHEETS.ADDRESSING);

  const brands = [];
  const brandIds = [];
  for (let i = 0; i < brandRows.length; i++) {
    const id = cleanText_(brandRows[i][CT_ADMIN_BRAND_COLS.ID]);
    const name = cleanText_(brandRows[i][CT_ADMIN_BRAND_COLS.NAME]);
    if (!id || !name) continue;
    brands.push({ id: id, name: name });
    brandIds.push(id);
  }

  const characters = [];
  for (let i = 0; i < charRows.length; i++) {
    const id = cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.ID]);
    const name = cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.NAME]);
    if (!id || !name) continue;
    characters.push({
      id: id,
      name: name,
      type: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.TYPE]),
      brandIds: splitIdList_(charRows[i][CT_ADMIN_CHAR_COLS.BRAND_IDS]),
      unitIds: splitIdList_(charRows[i][CT_ADMIN_CHAR_COLS.UNIT_IDS]),
      reading: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.READING]),
      no: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.NO]),
      age: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.AGE]),
      ageLabel: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.AGE_LABEL]),
      relatedIds: splitIdList_(charRows[i][CT_ADMIN_CHAR_COLS.RELATED]),
      thumb: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.THUMB_FILE]),
      note: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.NOTE]),
      romaji: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.ROMAJI]),
      attribute: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.ATTRIBUTE]),
      bloodType: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.BLOOD_TYPE]),
      handedness: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.HANDEDNESS]),
      birthMonth: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.BIRTH_MONTH]),
      birthDay: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.BIRTH_DAY]),
      height: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.HEIGHT]),
      weight: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.WEIGHT]),
      bust: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.BUST]),
      hip: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.HIP]),
      waist: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.WAIST]),
      birthplace: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.BIRTHPLACE]),
      hobby: cleanText_(charRows[i][CT_ADMIN_CHAR_COLS.HOBBY]),
    });
  }

  const units = [];
  const unitIds = [];
  for (let i = 0; i < unitRows.length; i++) {
    const id = cleanText_(unitRows[i][CT_ADMIN_UNIT_COLS.ID]);
    const name = cleanText_(unitRows[i][CT_ADMIN_UNIT_COLS.NAME]);
    if (!id || !name) continue;
    units.push({
      id: id,
      name: name,
      brandIds: splitIdList_(unitRows[i][CT_ADMIN_UNIT_COLS.BRAND_ID]),
      yomi: cleanText_(unitRows[i][CT_ADMIN_UNIT_COLS.YOMI]),
      note: cleanText_(unitRows[i][CT_ADMIN_UNIT_COLS.NOTE]),
    });
    unitIds.push(id);
  }

  const callIds = [];
  const callKeys = {};
  const patternSets = { call: {}, honorific: {}, firstPerson: {} };
  const groupSet = {};
  for (let i = 0; i < callRows.length; i++) {
    const row = callRows[i];
    const id = cleanText_(row[CT_ADMIN_ADDR_COLS.ID]);
    if (id) callIds.push(id);
    const mainId = cleanText_(row[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID]);
    const callName = cleanText_(row[CT_ADMIN_ADDR_COLS.CALL_NAME]);
    const groupName = cleanText_(row[CT_ADMIN_ADDR_COLS.TARGET_GROUP]);
    if (groupName) groupSet[groupName] = true;
    if (mainId && callName) {
      const targetIds = splitIdList_(row[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID]);
      const key = callDedupeKey_(mainId, groupName, targetIds, callName);
      if (!callKeys[key]) callKeys[key] = id || '既存行';
    }
    collectPatternTokens_(patternSets.call, row[CT_ADMIN_ADDR_COLS.CALL_PATTERN]);
    collectPatternTokens_(patternSets.honorific, row[CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN]);
    collectPatternTokens_(patternSets.firstPerson, row[CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN]);
  }

  return {
    characterHeaders: characterHeaders,
    unitHeaders: unitHeaders,
    callHeaders: callHeaders,
    characters: characters,
    brands: brands,
    brandIds: brandIds,
    units: units,
    unitIds: unitIds,
    callIds: callIds,
    callKeys: callKeys,
    patterns: {
      call: sortedKeys_(patternSets.call),
      honorific: sortedKeys_(patternSets.honorific),
      firstPerson: sortedKeys_(patternSets.firstPerson),
    },
    groupNames: sortedKeys_(groupSet),
  };
}

function planEntry_(payload, ctx) {
  if (!payload || typeof payload !== 'object') throw new Error('入力がありません');
  const kind = cleanText_(payload.kind);
  if (kind === 'character') return planCharacterEntry_(payload, ctx);
  if (kind === 'characterUpdate') return planCharacterUpdate_(payload, ctx);
  if (kind === 'unit') return planUnitEntry_(payload, ctx);
  if (kind === 'characterNote' || kind === 'unitNote') return planNoteUpdate_(payload, ctx);
  if (kind === 'call') return planCallEntry_(payload, ctx);
  throw new Error('追加する種別を選んでください');
}

function characterDraft_(payload, ctx, selfId) {
  const headers = ctx.characterHeaders || [];
  assertHeaders_(headers, [CT_ADMIN_CHAR_COLS.ID, CT_ADMIN_CHAR_COLS.NAME], 'キャラクター');
  const name = requireText_(payload.name, 'キャラクター名', 80);
  const characters = ctx.characters || [];
  for (let i = 0; i < characters.length; i++) {
    if (characters[i].name === name && characters[i].id !== selfId) {
      throw new Error('同じ名前のキャラクターが既にあります: ' + name + ' (' + characters[i].id + ')');
    }
  }
  const reading = cleanText_(payload.reading);
  const ageLabel = cleanText_(payload.ageLabel);
  const type = cleanText_(payload.type);
  const no = optionalInt_(payload.no, 'No', 0);
  const age = optionalInt_(payload.age, '年齢', 1);
  const brandIds = uniqueKnownIds_(payload.brandIds, ctx.brandIds, 'ブランド');
  const unitIds = uniqueKnownIds_(payload.unitIds, ctx.unitIds, 'ユニット');
  const relatedIds = uniqueKnownIds_(payload.relatedIds, characterIdList_(ctx.characters), '関連アイドル').filter(function (id) {
    return id !== selfId;
  });
  const note = cleanNote_(payload.note);
  const profile = characterProfileDraft_(payload);
  const thumbInput = cleanText_(payload.thumb);
  const thumb = thumbInput ? normalizeThumbPath_(thumbInput) : '';
  if (thumbInput && !thumb) {
    throw new Error('サムネイルはフォルダ付きの相対パスで入力してください（例: sidem/55.webp）');
  }
  return {
    name: name,
    reading: reading,
    ageLabel: ageLabel,
    type: type,
    no: no,
    age: age,
    brandIds: brandIds,
    unitIds: unitIds,
    relatedIds: relatedIds,
    note: note,
    profile: profile,
    thumb: thumb,
    headers: headers,
  };
}

function characterLines_(id, draft, ctx) {
  return [
    id + ' ' + draft.name,
    'No ' + displayValue_(draft.no) + ' / 年齢 ' + displayValue_(draft.age) + (draft.ageLabel ? '（' + draft.ageLabel + '）' : ''),
    'タイプ ' + displayValue_(draft.type) + ' / 読み ' + displayValue_(draft.reading),
    'ブランド ' + displayValue_(draft.brandIds.join(', ')) + ' / ユニット ' + displayValue_(draft.unitIds.join(', ')),
    '関連アイドル ' + displayValue_(relatedNames_(draft.relatedIds, ctx).join(' → ')),
    '備考 ' + displayValue_(draft.note),
    'ローマ字 ' + displayValue_(draft.profile.romaji) + ' / 属性 ' + displayValue_(draft.profile.attribute) + ' / 血液型 ' + displayValue_(draft.profile.bloodType) + ' / 利き手 ' + displayValue_(draft.profile.handedness),
    '誕生日 ' + displayValue_(profileBirthText_(draft.profile)) + ' / 身長 ' + displayValue_(draft.profile.height) + ' / 体重 ' + displayValue_(draft.profile.weight),
    'スリーサイズ B' + displayValue_(draft.profile.bust) + ' H' + displayValue_(draft.profile.hip) + ' W' + displayValue_(draft.profile.waist) + ' / 出身地 ' + displayValue_(draft.profile.birthplace) + ' / 趣味 ' + displayValue_(draft.profile.hobby),
    'サムネイル ' + displayValue_(draft.thumb),
  ];
}

function planCharacterEntry_(payload, ctx) {
  const draft = characterDraft_(payload, ctx, '');
  const id = nextSerialId_(
    (ctx.characters || []).map(function (c) {
      return c.id;
    }),
    'C',
    4
  );
  const warnings = [];
  const ensureHeaders = [];
  const row = {};
  row[CT_ADMIN_CHAR_COLS.ID] = id;
  row[CT_ADMIN_CHAR_COLS.NAME] = draft.name;
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.NO, draft.no, warnings);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.AGE, draft.age, warnings);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.AGE_LABEL, draft.ageLabel, warnings);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.TYPE, draft.type, warnings);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.READING, draft.reading);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.RELATED, draft.relatedIds.join(','));
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.NOTE, draft.note);
  assignCharacterProfile_(row, ensureHeaders, draft.profile);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.BRAND_IDS, draft.brandIds.join(','), warnings);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.UNIT_IDS, draft.unitIds.join(','), warnings);
  putOptional_(row, draft.headers, CT_ADMIN_CHAR_COLS.THUMB_FILE, draft.thumb, warnings);
  return {
    sheetName: CT_ADMIN_SHEETS.CHARACTERS,
    rows: [row],
    ensureHeaders: ensureHeaders,
    characterPatches: planRelatedSync_(id, draft.relatedIds, ctx),
    view: { kind: 'character', sheet: 'キャラクター', count: 1, lines: characterLines_(id, draft, ctx), warnings: warnings },
  };
}

function planCharacterUpdate_(payload, ctx) {
  const id = requireText_(payload.id, 'キャラクター', 40);
  if (!findCharacter_(ctx.characters, id)) throw new Error('キャラクターが見つかりません: ' + id);
  const draft = characterDraft_(payload, ctx, id);
  const ensureHeaders = [];
  const fields = {};
  fields[CT_ADMIN_CHAR_COLS.NAME] = draft.name;
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.NO, draft.no);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.AGE, draft.age);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.AGE_LABEL, draft.ageLabel);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.TYPE, draft.type);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.READING, draft.reading);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.BRAND_IDS, draft.brandIds.join(','));
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.UNIT_IDS, draft.unitIds.join(','));
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.RELATED, draft.relatedIds.join(','));
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.NOTE, draft.note);
  assignCharacterProfile_(fields, ensureHeaders, draft.profile);
  assignEnsured_(fields, ensureHeaders, CT_ADMIN_CHAR_COLS.THUMB_FILE, draft.thumb);
  return {
    sheetName: CT_ADMIN_SHEETS.CHARACTERS,
    rows: [],
    ensureHeaders: ensureHeaders,
    notePatch: { idColumn: CT_ADMIN_CHAR_COLS.ID, id: id, fields: fields },
    characterPatches: planRelatedSync_(id, draft.relatedIds, ctx),
    view: { kind: 'characterUpdate', sheet: 'キャラクター', count: 1, lines: characterLines_(id, draft, ctx), warnings: [] },
  };
}

function planUnitEntry_(payload, ctx) {
  const headers = ctx.unitHeaders || [];
  assertHeaders_(headers, [CT_ADMIN_UNIT_COLS.ID, CT_ADMIN_UNIT_COLS.NAME, CT_ADMIN_UNIT_COLS.BRAND_ID], 'ユニット');
  const name = requireText_(payload.name, 'ユニット名', 80);
  const units = ctx.units || [];
  for (let i = 0; i < units.length; i++) {
    if (units[i].name === name) {
      throw new Error('同じ名前のユニットが既にあります: ' + name + ' (' + units[i].id + ')');
    }
  }
  const brandIds = uniqueKnownIds_(payload.brandId ? [payload.brandId] : payload.brandIds, ctx.brandIds, 'ブランド');
  if (!brandIds.length) throw new Error('所属ブランドを選んでください');

  const id = nextSerialId_(
    units.map(function (u) {
      return u.id;
    }),
    'U',
    2
  );
  const yomi = cleanText_(payload.yomi);
  const color = normalizeColor_(payload.color);
  const no = optionalInt_(payload.no, 'No', 0);
  const note = cleanNote_(payload.note);
  const memberIds = uniqueKnownIds_(payload.memberIds, characterIdList_(ctx.characters), '関連アイドル');
  const warnings = [];
  const ensureHeaders = [];
  const row = {};
  row[CT_ADMIN_UNIT_COLS.ID] = id;
  row[CT_ADMIN_UNIT_COLS.NAME] = name;
  row[CT_ADMIN_UNIT_COLS.BRAND_ID] = brandIds[0];
  assignEnsured_(row, ensureHeaders, CT_ADMIN_UNIT_COLS.YOMI, yomi);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_UNIT_COLS.MEMBERS, memberIds.join(','));
  assignEnsured_(row, ensureHeaders, CT_ADMIN_UNIT_COLS.NOTE, note);
  putOptional_(row, headers, CT_ADMIN_UNIT_COLS.COLOR, color, warnings);
  putOptional_(row, headers, CT_ADMIN_UNIT_COLS.NO, no, warnings);

  const brandName = findName_(ctx.brands, brandIds[0]);
  const memberNames = [];
  for (let i = 0; i < memberIds.length; i++) {
    const member = findCharacter_(ctx.characters, memberIds[i]);
    memberNames.push(member ? member.name : memberIds[i]);
  }
  const lines = [
    id + ' ' + name + (yomi ? '（' + yomi + '）' : ''),
    'ブランド ' + (brandName || brandIds[0]),
    'カラー ' + displayValue_(color) + ' / No ' + displayValue_(no),
    '関連アイドル ' + (memberNames.length ? memberNames.join(' → ') : '—'),
    '備考 ' + displayValue_(note),
  ];
  return {
    sheetName: CT_ADMIN_SHEETS.UNITS,
    rows: [row],
    ensureHeaders: ensureHeaders,
    characterPatches: planMemberLinks_(id, memberIds, ctx),
    view: { kind: 'unit', sheet: 'ユニット', count: 1, lines: lines, warnings: warnings },
  };
}

function planNoteUpdate_(payload, ctx) {
  const kind = cleanText_(payload.kind);
  const isCharacter = kind === 'characterNote';
  const column = isCharacter ? CT_ADMIN_CHAR_COLS.NOTE : CT_ADMIN_UNIT_COLS.NOTE;
  const idColumn = isCharacter ? CT_ADMIN_CHAR_COLS.ID : CT_ADMIN_UNIT_COLS.ID;
  const list = isCharacter ? ctx.characters || [] : ctx.units || [];
  const id = requireText_(payload.id, isCharacter ? 'キャラクター' : 'ユニット', 40);
  const note = cleanNote_(payload.note);
  let found = null;
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) {
      found = list[i];
      break;
    }
  }
  if (!found) throw new Error((isCharacter ? 'キャラクター' : 'ユニット') + 'が見つかりません: ' + id);
  const fields = {};
  fields[column] = note;
  return {
    sheetName: isCharacter ? CT_ADMIN_SHEETS.CHARACTERS : CT_ADMIN_SHEETS.UNITS,
    rows: [],
    ensureHeaders: [column],
    notePatch: { idColumn: idColumn, id: id, fields: fields },
    view: {
      kind: kind,
      sheet: isCharacter ? 'キャラクター' : 'ユニット',
      count: 1,
      lines: [id + ' ' + found.name, '備考 ' + displayValue_(note)],
      warnings: [],
    },
  };
}

function cleanNote_(value) {
  const note = cleanText_(value);
  if (note.length > 2000) throw new Error('備考が長すぎます');
  return note;
}

function planCallEntry_(payload, ctx) {
  const headers = ctx.callHeaders || [];
  assertHeaders_(
    headers,
    [CT_ADMIN_ADDR_COLS.ID, CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID, CT_ADMIN_ADDR_COLS.CALL_NAME],
    '呼称'
  );
  if (Array.isArray(payload.entries)) return planCallBatch_(payload, ctx, headers);
  const mode = cleanText_(payload.mode);
  if (mode !== 'self' && mode !== 'person' && mode !== 'group') {
    throw new Error('呼称の種類（一人称・個人・グループ）を選んでください');
  }

  const speaker = findCharacter_(ctx.characters, payload.mainId);
  if (!speaker) throw new Error('呼ぶ側のキャラクターを選んでください');

  let target = null;
  let groupName = '';
  let memberIds = [];
  if (mode === 'self') {
    target = speaker;
    assertHeaders_(headers, [CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID], '呼称');
  } else if (mode === 'person') {
    assertHeaders_(headers, [CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID], '呼称');
    target = findCharacter_(ctx.characters, payload.targetId);
    if (!target) throw new Error('呼ばれる側のキャラクターを選んでください');
    if (target.id === speaker.id) throw new Error('本人への呼び方は「一人称」で追加してください');
  } else {
    assertHeaders_(headers, [CT_ADMIN_ADDR_COLS.TARGET_GROUP], '呼称');
    groupName = requireText_(payload.groupName, '対象グループ名', 80);
    memberIds = uniqueKnownIds_(payload.targetIds, characterIdList_(ctx.characters), '対象メンバー');
  }

  const sourceLines = Array.isArray(payload.lines) ? payload.lines : [];
  if (sourceLines.length > CT_ENTRY_MAX_CALL_LINES) {
    throw new Error('一度に追加できる呼び方は' + CT_ENTRY_MAX_CALL_LINES + '件までです');
  }

  const drafts = [];
  for (let i = 0; i < sourceLines.length; i++) {
    if (isBlankCallLine_(sourceLines[i])) continue;
    drafts.push(normalizeCallLine_(sourceLines[i], i + 1));
  }
  if (!drafts.length) throw new Error('呼び方を1件以上入力してください');
  if (payload.includeReverse) {
    if (mode !== 'person' || !target) throw new Error('逆方向は個人への呼び方だけで追加できます');
    const reverse = normalizeCallLine_(
      {
        callName: payload.reverseCallName,
        priority: payload.reversePriority,
        note: payload.reverseNote,
        callPattern: payload.reverseCallPattern,
        honorificPattern: payload.reverseHonorificPattern,
        firstPersonPattern: payload.reverseFirstPersonPattern,
      },
      drafts.length + 1
    );
    drafts.push({
      line: reverse,
      speaker: target,
      target: speaker,
      groupName: '',
      memberIds: [],
      reverse: true,
    });
  }
  if (drafts.length > CT_ENTRY_MAX_CALL_LINES) {
    throw new Error('一度に追加できる呼び方は' + CT_ENTRY_MAX_CALL_LINES + '件までです');
  }

  const hidden = Boolean(payload.hidden);
  if (hidden && !hasHeader_(headers, CT_ADMIN_ADDR_COLS.PUBLIC)) {
    throw new Error('「公開」列が無いため、非公開では追加できません');
  }

  const warnings = [];
  if (mode === 'group' && !memberIds.length) {
    warnings.push('対象メンバーが空です。グループ名だけの行として追加します。');
  }
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.CALL_PATTERN, 'callPattern', '呼称パターン', warnings);
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN, 'honorificPattern', '敬称パターン', warnings);
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN, 'firstPersonPattern', '一人称パターン', warnings);

  const wrapped = [];
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i].line
      ? drafts[i]
      : { line: drafts[i], speaker: speaker, target: target, groupName: groupName, memberIds: memberIds };
    draft.hidden = hidden;
    wrapped.push(draft);
  }
  return finishCallDrafts_(wrapped, headers, ctx, warnings);
}

function planCallBatch_(payload, ctx, headers) {
  const specs = payload.entries;
  if (specs.length > CT_ENTRY_MAX_CALL_BATCH) {
    throw new Error('一度に追加できる呼称は' + CT_ENTRY_MAX_CALL_BATCH + '件までです');
  }
  const drafts = [];
  let blankMembers = 0;
  for (let i = 0; i < specs.length; i++) {
    if (isBlankCallEntry_(specs[i])) continue;
    const draft = resolveCallSpec_(specs[i], ctx, i + 1);
    if (payload.hidden) draft.hidden = true;
    if (draft.groupName && !draft.memberIds.length) blankMembers += 1;
    drafts.push(draft);
  }
  if (!drafts.length) throw new Error('登録する呼称を1件以上入力してください');
  const warnings = [];
  if (blankMembers) {
    warnings.push('対象メンバーが空のグループ呼称が' + blankMembers + '件あります。グループ名だけを保存します。');
  }
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.CALL_PATTERN, 'callPattern', '呼称パターン', warnings);
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN, 'honorificPattern', '敬称パターン', warnings);
  warnMissingPatternColumn_(headers, drafts, CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN, 'firstPersonPattern', '一人称パターン', warnings);
  const pairCount = {};
  for (let i = 0; i < drafts.length; i++) {
    const key = callPairKey_(drafts[i]);
    if (pairCount[key] === undefined) pairCount[key] = 0;
    drafts[i].line.priority = pairCount[key];
    pairCount[key] += 1;
  }
  return finishCallDrafts_(drafts, headers, ctx, warnings);
}

function callPairKey_(draft) {
  const from = draft.speaker ? draft.speaker.id : '';
  if (draft.groupName) {
    const members = (draft.memberIds || []).slice().sort();
    return from + '\nG:' + draft.groupName + '\n' + members.join(',');
  }
  const target = draft.target ? draft.target.id : '';
  return from + '\nP:' + target;
}

function resolveCallSpec_(spec, ctx, index) {
  const src = spec || {};
  const mode = cleanText_(src.mode) || 'person';
  const where = index + '行目';
  const speaker = findCharacter_(ctx.characters, src.mainId);
  if (!speaker) throw new Error(where + ': 呼ぶ側を選んでください');
  let target = null;
  let groupName = '';
  let memberIds = [];
  if (mode === 'self') {
    target = speaker;
  } else if (mode === 'group') {
    groupName = cleanText_(src.groupName);
    if (!groupName) throw new Error(where + ': 対象グループ名を入力してください');
    if (groupName.length > 80) throw new Error(where + ': 対象グループ名が長すぎます');
    memberIds = uniqueKnownIds_(src.targetIds, characterIdList_(ctx.characters), where + 'の対象メンバー');
  } else if (mode === 'person') {
    target = findCharacter_(ctx.characters, src.targetId);
    if (!target) throw new Error(where + ': 呼ばれる側を選んでください');
    if (target.id === speaker.id) throw new Error(where + ': 本人への呼び方は種類を「一人称」にしてください');
  } else {
    throw new Error(where + ': 種類が不明です');
  }
  return {
    line: normalizeCallLine_(src, index),
    speaker: speaker,
    target: target,
    groupName: groupName,
    memberIds: memberIds,
    hidden: Boolean(src.hidden),
  };
}

function isBlankCallEntry_(raw) {
  const src = raw || {};
  const ids = Array.isArray(src.targetIds) ? src.targetIds : [];
  return isBlankCallLine_(src) && !cleanText_(src.mainId) && !cleanText_(src.targetId) && !cleanText_(src.groupName) && !ids.length;
}

function finishCallDrafts_(drafts, headers, ctx, warnings) {
  let anyHidden = false;
  for (let i = 0; i < drafts.length; i++) {
    if (drafts[i].hidden) anyHidden = true;
  }
  if (anyHidden && !hasHeader_(headers, CT_ADMIN_ADDR_COLS.PUBLIC)) {
    throw new Error('「公開」列が無いため、非公開では追加できません');
  }

  let seq = maxSerial_(ctx.callIds, 'R');
  const width = serialWidth_(ctx.callIds, 'R', 5);
  const seen = {};
  const rows = [];
  const lines = [];
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const line = draft.line;
    const from = draft.speaker;
    const to = draft.target;
    const gName = draft.groupName || '';
    const members = draft.memberIds || [];
    const targetKeyIds = gName ? members : [to.id];
    const key = callDedupeKey_(from.id, gName, targetKeyIds, line.callName);
    if (seen[key] || ctx.callKeys[key]) {
      throw new Error(
        '同じ呼び方が既にあります' +
          (ctx.callKeys[key] ? ' (' + ctx.callKeys[key] + ')' : '') +
          ': ' +
          from.name +
          ' → ' +
          (gName || to.name) +
          '「' +
          line.callName +
          '」'
      );
    }
    seen[key] = true;
    seq += 1;
    const newId = formatSerialId_('R', seq, width);
    const targetLabel = gName || to.name;
    const row = {};
    row[CT_ADMIN_ADDR_COLS.ID] = newId;
    if (hasHeader_(headers, CT_ADMIN_ADDR_COLS.NAME)) {
      row[CT_ADMIN_ADDR_COLS.NAME] = from.name + ' → ' + targetLabel;
    }
    row[CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID] = from.id;
    if (hasHeader_(headers, CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID)) {
      row[CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID] = gName ? members.join(',') : to.id;
    }
    if (hasHeader_(headers, CT_ADMIN_ADDR_COLS.TARGET_GROUP)) {
      row[CT_ADMIN_ADDR_COLS.TARGET_GROUP] = gName;
    }
    row[CT_ADMIN_ADDR_COLS.CALL_NAME] = line.callName;
    if (hasHeader_(headers, CT_ADMIN_ADDR_COLS.PRIORITY)) row[CT_ADMIN_ADDR_COLS.PRIORITY] = line.priority;
    if (hasHeader_(headers, CT_ADMIN_ADDR_COLS.NOTE)) row[CT_ADMIN_ADDR_COLS.NOTE] = line.note;
    putPattern_(row, headers, CT_ADMIN_ADDR_COLS.CALL_PATTERN, line.callPattern);
    putPattern_(row, headers, CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN, line.honorificPattern);
    putPattern_(row, headers, CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN, line.firstPersonPattern);
    if (draft.hidden) row[CT_ADMIN_ADDR_COLS.PUBLIC] = 'FALSE';
    rows.push(row);
    lines.push(
      newId +
        ' ' +
        from.name +
        ' → ' +
        targetLabel +
        '「' +
        line.callName +
        '」' +
        (line.priority === '' ? '' : ' 優先度' + line.priority) +
        (draft.hidden ? ' 非公開' : '')
    );
  }

  return {
    sheetName: CT_ADMIN_SHEETS.ADDRESSING,
    rows: rows,
    view: { kind: 'call', sheet: '呼称', count: rows.length, lines: lines, warnings: warnings },
  };
}

function isBlankCallLine_(raw) {
  const src = raw || {};
  return (
    !cleanText_(src.callName) &&
    !cleanText_(src.priority) &&
    !cleanText_(src.note) &&
    !cleanText_(src.callPattern) &&
    !cleanText_(src.honorificPattern) &&
    !cleanText_(src.firstPersonPattern)
  );
}

function normalizeCallLine_(raw, index) {
  const src = raw || {};
  const callName = cleanText_(src.callName);
  if (!callName) throw new Error('呼び方を入力してください（' + index + '件目）');
  if (callName.length > 200) throw new Error('呼び方が長すぎます（' + index + '件目）');
  return {
    callName: callName,
    priority: optionalInt_(src.priority, index + '件目の優先度', null),
    note: cleanText_(src.note),
    callPattern: joinTags_(src.callPattern),
    honorificPattern: joinTags_(src.honorificPattern),
    firstPersonPattern: joinTags_(src.firstPersonPattern),
  };
}

function nextSerialId_(ids, prefix, minWidth) {
  const width = serialWidth_(ids, prefix, minWidth);
  return formatSerialId_(prefix, maxSerial_(ids, prefix) + 1, width);
}

function maxSerial_(ids, prefix) {
  const re = new RegExp('^' + prefix + '(\\d+)$');
  let max = 0;
  const list = ids || [];
  for (let i = 0; i < list.length; i++) {
    const m = re.exec(cleanText_(list[i]));
    if (!m) continue;
    const n = Number(m[1]);
    if (n > max) max = n;
  }
  return max;
}

function serialWidth_(ids, prefix, minWidth) {
  const re = new RegExp('^' + prefix + '(\\d+)$');
  let width = minWidth;
  const list = ids || [];
  for (let i = 0; i < list.length; i++) {
    const m = re.exec(cleanText_(list[i]));
    if (m && m[1].length > width) width = m[1].length;
  }
  return width;
}

function formatSerialId_(prefix, seq, width) {
  return prefix + String(seq).padStart(width, '0');
}

function callDedupeKey_(mainId, groupName, targetIds, callName) {
  if (groupName) return mainId + '\nG:' + groupName + '\n' + callName;
  const ids = (targetIds || []).slice().sort();
  return mainId + '\nP:' + ids.join(',') + '\n' + callName;
}

function listSheetHeaders_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('シートが見つかりません: ' + sheetName);
  const lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return [];
  return sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return cleanText_(h);
    })
    .filter(Boolean);
}

function hasHeader_(headers, name) {
  return (headers || []).indexOf(name) !== -1;
}

function assertHeaders_(headers, names, sheetLabel) {
  const missing = [];
  for (let i = 0; i < names.length; i++) {
    if (!hasHeader_(headers, names[i])) missing.push(names[i]);
  }
  if (missing.length) {
    throw new Error(sheetLabel + 'シートに必要な列がありません: ' + missing.join(', '));
  }
}

function requireText_(value, label, maxLen) {
  const text = cleanText_(value);
  if (!text) throw new Error(label + 'を入力してください');
  if (maxLen && text.length > maxLen) throw new Error(label + 'が長すぎます');
  return text;
}

function characterProfileDraft_(payload) {
  const birthMonth = optionalBoundedInt_(payload.birthMonth, '誕生日（月）', 1, 12);
  const birthDay = optionalBoundedInt_(payload.birthDay, '誕生日（日）', 1, 31);
  return {
    romaji: cleanText_(payload.romaji),
    attribute: cleanText_(payload.attribute),
    bloodType: cleanText_(payload.bloodType),
    handedness: cleanText_(payload.handedness),
    birthMonth: birthMonth,
    birthDay: birthDay,
    height: optionalPositiveNumber_(payload.height, '身長'),
    weight: optionalPositiveNumber_(payload.weight, '体重'),
    bust: optionalPositiveNumber_(payload.bust, 'スリーサイズ(B)'),
    hip: optionalPositiveNumber_(payload.hip, 'スリーサイズ(H)'),
    waist: optionalPositiveNumber_(payload.waist, 'スリーサイズ(W)'),
    birthplace: cleanText_(payload.birthplace),
    hobby: cleanText_(payload.hobby),
  };
}

function profileBirthText_(profile) {
  if (profile.birthMonth && profile.birthDay) return profile.birthMonth + '月' + profile.birthDay + '日';
  if (profile.birthMonth) return profile.birthMonth + '月';
  if (profile.birthDay) return profile.birthDay + '日';
  return '';
}

function assignCharacterProfile_(row, ensureHeaders, profile) {
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.ROMAJI, profile.romaji);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.ATTRIBUTE, profile.attribute);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.BLOOD_TYPE, profile.bloodType);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.HANDEDNESS, profile.handedness);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.BIRTH_MONTH, profile.birthMonth);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.BIRTH_DAY, profile.birthDay);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.HEIGHT, profile.height);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.WEIGHT, profile.weight);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.BUST, profile.bust);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.HIP, profile.hip);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.WAIST, profile.waist);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.BIRTHPLACE, profile.birthplace);
  assignEnsured_(row, ensureHeaders, CT_ADMIN_CHAR_COLS.HOBBY, profile.hobby);
}

function optionalInt_(value, label, min) {
  const text = cleanText_(value);
  if (!text) return '';
  if (!/^-?\d+$/.test(text)) throw new Error(label + 'は整数で入力してください');
  const n = Number(text);
  if (min !== null && min !== undefined && n < min) throw new Error(label + 'は' + min + '以上で入力してください');
  return n;
}

function optionalBoundedInt_(value, label, min, max) {
  const n = optionalInt_(value, label, min);
  if (n !== '' && n > max) throw new Error(label + 'は' + max + '以下で入力してください');
  return n;
}

function optionalPositiveNumber_(value, label) {
  const text = cleanText_(value);
  if (!text) return '';
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(label + 'は数値で入力してください');
  const n = Number(text);
  if (!(n > 0)) throw new Error(label + 'は0より大きい数値で入力してください');
  return n;
}

function uniqueKnownIds_(values, known, label) {
  const list = Array.isArray(values) ? values : splitIdList_(values);
  const knownSet = {};
  for (let i = 0; i < (known || []).length; i++) knownSet[known[i]] = true;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const id = cleanText_(list[i]);
    if (!id || out.indexOf(id) !== -1) continue;
    if (!knownSet[id]) throw new Error(label + 'が見つかりません: ' + id);
    out.push(id);
  }
  return out;
}

function normalizeColor_(value) {
  const text = cleanText_(value);
  if (!text) return '';
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(text);
  if (!m) throw new Error('カラーコードは #rgb または #rrggbb で入力してください');
  return '#' + m[1].toLowerCase();
}

function joinTags_(value) {
  return splitIdList_(value).join(',');
}

function assignEnsured_(row, ensureHeaders, column, value) {
  row[column] = value === undefined || value === null ? '' : value;
  if (ensureHeaders.indexOf(column) === -1) ensureHeaders.push(column);
}

function relatedNames_(ids, ctx) {
  const names = [];
  for (let i = 0; i < ids.length; i++) {
    const character = findCharacter_(ctx.characters, ids[i]);
    names.push(character ? character.name : ids[i]);
  }
  return names;
}

function applyCharacterPatches_(patches) {
  for (let i = 0; i < patches.length; i++) {
    const fields = {};
    if (patches[i].unitIds !== undefined) fields[CT_ADMIN_CHAR_COLS.UNIT_IDS] = patches[i].unitIds;
    if (patches[i].relatedIds !== undefined) fields[CT_ADMIN_CHAR_COLS.RELATED] = patches[i].relatedIds;
    if (!Object.keys(fields).length) continue;
    updateRowFields_(CT_ADMIN_SHEETS.CHARACTERS, CT_ADMIN_CHAR_COLS.ID, patches[i].id, fields);
  }
}

function planRelatedSync_(selfId, relatedIds, ctx) {
  const wanted = {};
  for (let i = 0; i < relatedIds.length; i++) wanted[relatedIds[i]] = true;
  const patches = [];
  const seen = {};
  const characters = ctx.characters || [];
  const ordered = [];
  for (let i = 0; i < relatedIds.length; i++) ordered.push(relatedIds[i]);
  for (let i = 0; i < characters.length; i++) ordered.push(characters[i].id);
  for (let i = 0; i < ordered.length; i++) {
    const other = findCharacter_(characters, ordered[i]);
    if (!other || other.id === selfId || seen[other.id]) continue;
    seen[other.id] = true;
    const owned = other.relatedIds || [];
    const has = owned.indexOf(selfId) !== -1;
    const want = Boolean(wanted[other.id]);
    if (has === want) continue;
    const next = [];
    for (let k = 0; k < owned.length; k++) {
      if (owned[k] !== selfId) next.push(owned[k]);
    }
    if (want) next.push(selfId);
    patches.push({ id: other.id, relatedIds: next.join(',') });
  }
  return patches;
}

function planMemberLinks_(unitId, memberIds, ctx) {
  const desired = {};
  for (let i = 0; i < memberIds.length; i++) desired[memberIds[i]] = true;
  const patches = [];
  const characters = ctx.characters || [];
  for (let i = 0; i < characters.length; i++) {
    const character = characters[i];
    const owned = character.unitIds || [];
    const has = owned.indexOf(unitId) !== -1;
    const want = Boolean(desired[character.id]);
    if (has === want) continue;
    const next = [];
    for (let k = 0; k < owned.length; k++) {
      if (owned[k] !== unitId) next.push(owned[k]);
    }
    if (want) next.push(unitId);
    patches.push({ id: character.id, unitIds: next.join(',') });
  }
  return patches;
}

function putOptional_(row, headers, column, value, warnings) {
  if (value === '' || value === null || value === undefined) return;
  if (!hasHeader_(headers, column)) {
    warnings.push('「' + column + '」列が無いため、この値は保存しません');
    return;
  }
  row[column] = value;
}

function putPattern_(row, headers, column, value) {
  if (!value || !hasHeader_(headers, column)) return;
  row[column] = value;
}

function warnMissingPatternColumn_(headers, drafts, column, field, label, warnings) {
  if (hasHeader_(headers, column)) return;
  for (let i = 0; i < drafts.length; i++) {
    const line = drafts[i].line || drafts[i];
    if (line[field]) {
      warnings.push('「' + label + '」列が無いため、パターンは保存しません');
      return;
    }
  }
}

function findCharacter_(characters, id) {
  const cid = cleanText_(id);
  if (!cid) return null;
  for (let i = 0; i < characters.length; i++) {
    if (characters[i].id === cid) return characters[i];
  }
  return null;
}

function findName_(list, id) {
  for (let i = 0; i < (list || []).length; i++) {
    if (list[i].id === id) return list[i].name;
  }
  return '';
}

function characterIdList_(characters) {
  return (characters || []).map(function (c) {
    return c.id;
  });
}

function collectPatternTokens_(bucket, value) {
  const parts = splitIdList_(value);
  for (let i = 0; i < parts.length; i++) bucket[parts[i]] = true;
}

function sortedKeys_(bucket) {
  return Object.keys(bucket).sort(function (a, b) {
    return a.localeCompare(b, 'ja');
  });
}

function displayValue_(value) {
  return value === '' || value === null || value === undefined ? '—' : String(value);
}
