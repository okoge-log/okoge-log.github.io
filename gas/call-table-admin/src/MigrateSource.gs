/**
 * データ移行の手作業。管理画面からは呼ばない。
 *
 * applySourceMigrationFixes
 * - キャラクターシートに残った改行トークン «NL» を本物の改行に戻す
 * - スペース無し「馬場このみ」(C0512) の呼称を、スペースあり C0459 へ付け替える
 *
 * applyCallUpdateSheet
 * - 「データ移行用」の呼称追加更新を、本体の呼称シートへ反映する
 * - 同じ呼ぶ側・呼ばれる側・呼び方は、入力されている項目だけ上書きする
 * - 空欄は既存の値を消さない。同じ呼び方でも優先度や敬称が違う行は別レコード
 */

const CALL_UPDATE_SOURCE_ID_ = '1FSSwZxzKEat74LBpexTgTgTiQvAR94Vq1_mNFlrU5iE';
const CALL_UPDATE_SOURCE_SHEET_ = '呼称追加更新';
const CALL_UPDATE_ALIASES_ = {
  星南: '十王星南',
  十王社長: '十王龍正',
};
function applySourceMigrationFixes() {
  const ss = getSpreadsheet_();
  const summary = {
    newlineCells: restoreNewlineTokens_(ss.getSheetByName(CT_ADMIN_SHEETS.CHARACTERS)),
    calls: retargetDeletedBabaCalls_(ss.getSheetByName(CT_ADMIN_SHEETS.ADDRESSING)),
  };
  Logger.log(JSON.stringify(summary));
  return summary;
}

function restoreNewlineTokens_(sheet) {
  if (!sheet) throw new Error('キャラクターシートがありません');
  const range = sheet.getDataRange();
  const values = range.getValues();
  let changed = 0;
  for (let r = 0; r < values.length; r++) {
    for (let c = 0; c < values[r].length; c++) {
      const value = values[r][c];
      if (typeof value !== 'string' || value.indexOf('«NL»') === -1) continue;
      values[r][c] = value.split('«NL»').join('\n');
      changed++;
    }
  }
  if (changed) range.setValues(values);
  return changed;
}

function retargetDeletedBabaCalls_(sheet) {
  if (!sheet) throw new Error('呼称シートがありません');
  const range = sheet.getDataRange();
  const values = range.getValues();
  if (!values.length) return { retargeted: 0, deleted: 0 };
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  const col = function (name) {
    const index = headers.indexOf(name);
    if (index < 0) throw new Error('呼称シートに列がありません: ' + name);
    return index;
  };
  const mainCol = col(CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID);
  const targetCol = col(CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID);
  const nameCol = col(CT_ADMIN_ADDR_COLS.NAME);
  const mainNameCol = headers.indexOf('（参考）メインキャラ名');
  const targetNameCol = headers.indexOf('（参考）対象キャラ名');
  const removedId = 'C0512';
  const keptId = 'C0459';
  const removedName = '馬場このみ';
  const keptName = '馬場 このみ';
  const deleteRows = [];
  let retargeted = 0;

  for (let r = 1; r < values.length; r++) {
    const mainId = String(values[r][mainCol] || '').trim();
    const targetId = String(values[r][targetCol] || '').trim();
    if (mainId === removedId) {
      deleteRows.push(r + 1);
      continue;
    }
    if (targetId !== removedId) continue;
    values[r][targetCol] = keptId;
    values[r][nameCol] = replaceRemovedBabaName_(values[r][nameCol], removedName, keptName);
    if (targetNameCol >= 0) {
      values[r][targetNameCol] = replaceRemovedBabaName_(values[r][targetNameCol], removedName, keptName);
    }
    if (mainNameCol >= 0) {
      values[r][mainNameCol] = replaceRemovedBabaName_(values[r][mainNameCol], removedName, keptName);
    }
    retargeted++;
  }

  if (retargeted) range.setValues(values);
  deleteRows.sort(function (a, b) { return b - a; });
  deleteRows.forEach(function (row) { sheet.deleteRow(row); });
  return { retargeted: retargeted, deleted: deleteRows.length };
}

function replaceRemovedBabaName_(value, removedName, keptName) {
  return String(value || '').split(removedName).join(keptName);
}

function applyCallUpdateSheet() {
  const master = getSpreadsheet_();
  const sourceTable = loadCallUpdateTable_();

  const charSheet = master.getSheetByName(CT_ADMIN_SHEETS.CHARACTERS);
  const callSheet = master.getSheetByName(CT_ADMIN_SHEETS.ADDRESSING);
  if (!charSheet || !callSheet) throw new Error('本体のキャラクターまたは呼称シートがありません');

  const characters = readSheetTable_(charSheet);
  const created = ensureGakuenProducer_(charSheet, characters, brandNameOf_(master, 'B06'));
  if (created) characters.rows.push(created.row);

  const byName = indexCharactersByName_(characters.headers, characters.rows);
  const source = readCallUpdateRecords_(sourceTable, byName);
  const calls = readSheetTable_(callSheet);
  const summary = writeCallUpdates_(callSheet, calls, source.records);
  summary.createdCharacter = created ? created.id : '';
  summary.skipped = source.skipped;
  summary.sourceRows = source.sourceRows;
  Logger.log(JSON.stringify(summary));
  return summary;
}

function readSheetTable_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const lastRow = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  return {
    headers: values[0].map(function (h) { return cleanText_(h); }),
    rows: values.slice(1),
    width: lastCol,
  };
}

function indexCharactersByName_(headers, rows) {
  const idCol = headers.indexOf(CT_ADMIN_CHAR_COLS.ID);
  const nameCol = headers.indexOf(CT_ADMIN_CHAR_COLS.NAME);
  if (idCol < 0 || nameCol < 0) throw new Error('キャラクターシートに ID または 名前 がありません');
  const byName = {};
  rows.forEach(function (row) {
    const id = cleanText_(row[idCol]);
    const name = cleanText_(row[nameCol]);
    const key = normMigrationName_(name);
    if (!id || !key) return;
    if (!byName[key]) byName[key] = [];
    byName[key].push({ id: id, name: name });
  });
  return byName;
}

function ensureGakuenProducer_(sheet, table, brandName) {
  const name = 'プロデューサー（学マス）';
  const headers = table.headers;
  const nameCol = headers.indexOf(CT_ADMIN_CHAR_COLS.NAME);
  const idCol = headers.indexOf(CT_ADMIN_CHAR_COLS.ID);
  const key = normMigrationName_(name);
  for (let i = 0; i < table.rows.length; i++) {
    if (normMigrationName_(table.rows[i][nameCol]) === key) return null;
  }
  const ids = table.rows.map(function (row) { return cleanText_(row[idCol]); });
  const id = nextSerialId_(ids, 'C', 4);
  const row = new Array(table.width).fill('');
  putCell_(row, headers, CT_ADMIN_CHAR_COLS.ID, id);
  putCell_(row, headers, CT_ADMIN_CHAR_COLS.NAME, name);
  putCell_(row, headers, CT_ADMIN_CHAR_COLS.TYPE, 'プロデューサー');
  putCell_(row, headers, CT_ADMIN_CHAR_COLS.BRAND_IDS, 'B06');
  putCell_(row, headers, '（参考）ブランド名', brandName);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, table.width).setValues([row]);
  return { id: id, row: row };
}

function brandNameOf_(ss, brandId) {
  const sheet = ss.getSheetByName(CT_ADMIN_SHEETS.BRANDS);
  if (!sheet) return '';
  const table = readSheetTable_(sheet);
  const idCol = table.headers.indexOf(CT_ADMIN_BRAND_COLS.ID);
  const nameCol = table.headers.indexOf(CT_ADMIN_BRAND_COLS.NAME);
  if (idCol < 0 || nameCol < 0) return '';
  for (let i = 0; i < table.rows.length; i++) {
    if (cleanText_(table.rows[i][idCol]) === brandId) return cleanText_(table.rows[i][nameCol]);
  }
  return '';
}

function loadCallUpdateTable_() {
  const url = 'https://docs.google.com/spreadsheets/d/' + CALL_UPDATE_SOURCE_ID_ + '/export?format=csv&gid=538525180';
  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  const code = response.getResponseCode();
  if (code !== 200) throw new Error('呼称追加更新を読み取れませんでした (' + code + ')');
  const values = Utilities.parseCsv(response.getContentText('UTF-8'));
  if (!values.length || cleanText_(values[0][0]) !== 'メインキャラ名') {
    throw new Error('呼称追加更新の見出しを読み取れませんでした');
  }
  const width = values.reduce(function (max, row) { return Math.max(max, row.length); }, 0);
  const rows = values.map(function (row) {
    const copy = row.slice();
    while (copy.length < width) copy.push('');
    return copy;
  });
  return {
    headers: rows[0].map(function (header) { return cleanText_(header); }),
    rows: rows.slice(1),
    width: width,
  };
}

function readCallUpdateRecords_(table, byName) {
  const headers = table.headers;
  const col = {
    main: headers.indexOf('メインキャラ名'),
    target: headers.indexOf('対象キャラ名'),
    call: headers.indexOf('呼び方'),
    pattern: headers.indexOf('呼称パターン'),
    honorific: headers.indexOf('敬称パターン'),
    first: headers.indexOf('一人称パターン'),
    priority: headers.indexOf('優先度'),
    note: headers.indexOf('備考・ソース'),
  };
  ['main', 'target', 'call', 'pattern', 'honorific', 'first', 'priority', 'note'].forEach(function (key) {
    if (col[key] < 0) throw new Error('呼称追加更新に列がありません: ' + key);
  });
  const extraCols = [];
  headers.forEach(function (header, index) {
    if (index > col.note && !header) extraCols.push(index);
  });

  const skipped = [];
  const groups = {};
  const order = [];
  table.rows.forEach(function (row, index) {
    if (row.join('') === '') return;
    const main = resolveMigrationChar_(byName, row[col.main]);
    const target = resolveMigrationChar_(byName, row[col.target]);
    const callName = cleanText_(row[col.call]);
    if (!main || !target || main.ambiguous || target.ambiguous || !callName) {
      skipped.push({
        row: index + 2,
        main: cleanText_(row[col.main]),
        target: cleanText_(row[col.target]),
        reason: !callName ? '呼び方が空' : 'キャラクター名を一意に決められない',
      });
      return;
    }
    const variant = {
      callName: callName,
      callPattern: cleanText_(row[col.pattern]),
      honorific: cleanText_(row[col.honorific]),
      firstPerson: cleanText_(row[col.first]),
      priority: toNullableNumber_(row[col.priority]),
      note: cleanText_(row[col.note]),
    };
    extraCols.forEach(function (extra) {
      variant.note = mergeMigrationNote_(variant.note, row[extra]);
    });
    const key = [main.id, target.id, normMigrationName_(callName)].join('\n');
    if (!groups[key]) {
      groups[key] = {
        key: key,
        mainId: main.id,
        targetId: target.id,
        mainName: main.name,
        targetName: target.name,
        variants: [],
      };
      order.push(key);
    }
    pushCallVariant_(groups[key], variant);
  });
  return {
    sourceRows: table.rows.length,
    skipped: skipped,
    records: order.map(function (key) { return groups[key]; }),
  };
}

function pushCallVariant_(group, variant) {
  for (let i = 0; i < group.variants.length; i++) {
    const current = group.variants[i];
    if (callVariantConflicts_(current, variant)) continue;
    current.callPattern = current.callPattern || variant.callPattern;
    current.honorific = current.honorific || variant.honorific;
    current.firstPerson = current.firstPerson || variant.firstPerson;
    if (current.priority === null) current.priority = variant.priority;
    current.note = mergeMigrationNote_(current.note, variant.note);
    if (!current.callName) current.callName = variant.callName;
    return;
  }
  group.variants.push(variant);
}

function callVariantConflicts_(a, b) {
  return filledDiffers_(a.callPattern, b.callPattern)
    || filledDiffers_(a.honorific, b.honorific)
    || filledDiffers_(a.firstPerson, b.firstPerson)
    || (a.priority !== null && b.priority !== null && Number(a.priority) !== Number(b.priority));
}

function resolveMigrationChar_(byName, raw) {
  const key = normMigrationName_(raw);
  if (!key) return null;
  const exact = byName[key] || [];
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return { ambiguous: exact.map(function (c) { return c.id; }) };
  const alias = CALL_UPDATE_ALIASES_[key];
  const aliased = alias ? byName[alias] || [] : [];
  if (aliased.length === 1) return aliased[0];
  return null;
}

function writeCallUpdates_(sheet, table, records) {
  const headers = table.headers;
  const col = {
    id: mustHeader_(headers, CT_ADMIN_ADDR_COLS.ID),
    name: mustHeader_(headers, CT_ADMIN_ADDR_COLS.NAME),
    main: mustHeader_(headers, CT_ADMIN_ADDR_COLS.MAIN_CHAR_ID),
    target: mustHeader_(headers, CT_ADMIN_ADDR_COLS.TARGET_CHAR_ID),
    call: mustHeader_(headers, CT_ADMIN_ADDR_COLS.CALL_NAME),
    priority: mustHeader_(headers, CT_ADMIN_ADDR_COLS.PRIORITY),
    note: mustHeader_(headers, CT_ADMIN_ADDR_COLS.NOTE),
    pattern: mustHeader_(headers, CT_ADMIN_ADDR_COLS.CALL_PATTERN),
    honorific: mustHeader_(headers, CT_ADMIN_ADDR_COLS.HONORIFIC_PATTERN),
    first: mustHeader_(headers, CT_ADMIN_ADDR_COLS.FIRST_PERSON_PATTERN),
    mainName: headers.indexOf('（参考）メインキャラ名'),
    targetName: headers.indexOf('（参考）対象キャラ名'),
  };
  const existing = {};
  const ids = [];
  table.rows.forEach(function (row, index) {
    const id = cleanText_(row[col.id]);
    if (id) ids.push(id);
    const mainId = cleanText_(row[col.main]);
    const targetId = cleanText_(row[col.target]);
    const callName = cleanText_(row[col.call]);
    if (!mainId || !targetId || !callName) return;
    const key = [mainId, targetId, normMigrationName_(callName)].join('\n');
    if (!existing[key]) existing[key] = [];
    existing[key].push({
      index: index,
      priority: toNullableNumber_(row[col.priority]),
      honorific: cleanText_(row[col.honorific]),
    });
  });

  const pending = [];
  let updated = 0;
  let unchanged = 0;
  records.forEach(function (record) {
    const masters = (existing[record.key] || []).slice();
    const used = {};
    record.variants.forEach(function (variant) {
      let master = null;
      for (let i = 0; i < masters.length; i++) {
        if (used[i]) continue;
        if (masters[i].priority !== null && variant.priority !== null && Number(masters[i].priority) === Number(variant.priority)) {
          master = masters[i];
          used[i] = true;
          break;
        }
      }
      if (!master && record.variants.length === 1) {
        for (let i = 0; i < masters.length; i++) {
          if (!used[i]) {
            master = masters[i];
            used[i] = true;
            break;
          }
        }
      }
      if (master) {
        if (applyCallVariant_(table.rows[master.index], col, record, variant)) updated++;
        else unchanged++;
      } else {
        pending.push({ record: record, variant: variant });
      }
    });
  });

  table.rows.forEach(function (row, index) {
    if (!row.__dirty) return;
    delete row.__dirty;
    sheet.getRange(index + 2, 1, 1, table.width).setValues([row]);
  });

  let next = maxSerial_(ids, 'R');
  const appended = pending.map(function (item) {
    next.seq += 1;
    const row = new Array(table.width).fill('');
    const id = 'R' + String(next.seq).padStart(next.width, '0');
    row[col.id] = id;
    applyCallVariant_(row, col, item.record, item.variant);
    delete row.__dirty;
    return row;
  });
  if (appended.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, appended.length, table.width).setValues(appended);
  }
  return { updated: updated, inserted: appended.length, unchanged: unchanged };
}

function applyCallVariant_(row, col, record, variant) {
  let changed = false;
  changed = assignCell_(row, col.name, record.mainName + ' → ' + record.targetName) || changed;
  changed = assignCell_(row, col.main, record.mainId) || changed;
  changed = assignCell_(row, col.target, record.targetId) || changed;
  changed = assignCell_(row, col.call, variant.callName) || changed;
  changed = assignFilled_(row, col.pattern, variant.callPattern) || changed;
  changed = assignFilled_(row, col.honorific, variant.honorific) || changed;
  changed = assignFilled_(row, col.first, variant.firstPerson) || changed;
  changed = assignFilled_(row, col.note, variant.note) || changed;
  if (variant.priority !== null) changed = assignCell_(row, col.priority, variant.priority) || changed;
  if (col.mainName >= 0) changed = assignCell_(row, col.mainName, record.mainName) || changed;
  if (col.targetName >= 0) changed = assignCell_(row, col.targetName, record.targetName) || changed;
  if (changed) row.__dirty = true;
  return changed;
}

function assignFilled_(row, index, value) {
  if (index < 0 || cleanText_(value) === '') return false;
  return assignCell_(row, index, value);
}

function assignCell_(row, index, value) {
  if (index < 0) return false;
  const current = row[index];
  if (current === value) return false;
  if (typeof current === 'number' && typeof value === 'number' && current === value) return false;
  if (cleanText_(current) === cleanText_(value) && typeof value !== 'number') return false;
  row[index] = value;
  return true;
}

function mustHeader_(headers, name) {
  const index = headers.indexOf(name);
  if (index < 0) throw new Error('呼称シートに列がありません: ' + name);
  return index;
}

function putCell_(row, headers, name, value) {
  const index = headers.indexOf(name);
  if (index >= 0) row[index] = value;
}

function nextSerialId_(ids, prefix, minWidth) {
  const current = maxSerial_(ids, prefix);
  return prefix + String(current.seq + 1).padStart(Math.max(current.width, minWidth), '0');
}

function maxSerial_(ids, prefix) {
  let seq = 0;
  let width = 1;
  ids.forEach(function (id) {
    const matched = new RegExp('^' + prefix + '(\\d+)$').exec(cleanText_(id));
    if (!matched) return;
    seq = Math.max(seq, Number(matched[1]));
    width = Math.max(width, matched[1].length);
  });
  return { seq: seq, width: width };
}

function normMigrationName_(value) {
  return cleanText_(value).normalize('NFKC').replace(/[\s\u3000]+/g, '');
}

function filledDiffers_(a, b) {
  a = cleanText_(a);
  b = cleanText_(b);
  return Boolean(a && b && a !== b);
}

function mergeMigrationNote_(a, b) {
  a = cleanText_(a);
  b = cleanText_(b);
  if (!a) return b;
  if (!b || a === b || a.indexOf(b) !== -1) return a;
  if (b.indexOf(a) !== -1) return b;
  return a + '\n' + b;
}
