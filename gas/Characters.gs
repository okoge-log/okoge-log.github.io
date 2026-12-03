const CHAR_CACHE_KEY = 'characters_sheets_v1';

// キャラクター一覧を返す(列定義は Common.gs の COLUMN_MAP.CHARACTER を参照)
function getCharacters(forceRefresh) {
  const cached = getCacheJson_(CHAR_CACHE_KEY, forceRefresh);
  if (cached) return cached;

  const CHAR_COLS = COLUMN_MAP.CHARACTER;

  const masters = getMasters(!!forceRefresh);
  const brandLookup = buildLookupMap_(masters.brands);
  const unitLookup = buildLookupMap_(masters.units);

  const table = readSheetTable_(getSheetName_('CHARACTER'), true);
  if (!hasAnyColumn_(table, CHAR_COLS.NAME)) {
    throw new Error(
      'シート「' + getSheetName_('CHARACTER') + '」に「キャラクター名」列が見つかりません。1行目のヘッダ名を確認してください。'
    );
  }

  const characters = [];
  table.rows.forEach(row => {
    const name = pickFieldStr_(row, CHAR_COLS.NAME);
    if (!name) return;
    const id = pickFieldStr_(row, CHAR_COLS.ID) || name;
    const rawBrands = splitMulti_(pickFieldStr_(row, CHAR_COLS.BRAND));
    const rawUnits = splitMulti_(pickFieldStr_(row, CHAR_COLS.UNIT));
    characters.push({
      id: id,
      name: name,
      no: cellNum_(pickFieldRaw_(row, CHAR_COLS.NO)),
      age: cellNum_(pickFieldRaw_(row, CHAR_COLS.AGE)),
      type: pickFieldStr_(row, CHAR_COLS.TYPE),
      thumb: pickFieldStr_(row, CHAR_COLS.THUMB),
      firstPerson: pickFieldStr_(row, CHAR_COLS.FIRST_PERSON),
      brandIds: resolveMasterIds_(rawBrands, brandLookup),
      unitIds: resolveMasterIds_(rawUnits, unitLookup)
    });
  });

  // No の昇順。未入力(null)は末尾、同じ No なら名前順
  characters.sort((a, b) => {
    if (a.no === null && b.no === null) return a.name.localeCompare(b.name, 'ja');
    if (a.no === null) return 1;
    if (b.no === null) return -1;
    return (a.no - b.no) || a.name.localeCompare(b.name, 'ja');
  });

  putCacheJson_(CHAR_CACHE_KEY, characters, CACHE_SEC);
  return characters;
}

function debugCharacterProps() {
  const table = readSheetTable_(getSheetName_('CHARACTER'), true);
  Logger.log('キャラクターシート列: ' + table.headers.join(', '));
  Logger.log('レコード数: ' + table.rows.length);
}
