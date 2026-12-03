const MASTER_CACHE_KEY = 'masters_sheets_v1';

// ブランド・ユニットの一覧を返す(列定義は Common.gs の COLUMN_MAP を参照)
// ブランドは No 順、ユニットは「ブランドの順 → ユニットの No 順」
function getMasters(forceRefresh) {
  const cached = getCacheJson_(MASTER_CACHE_KEY, forceRefresh);
  if (cached) return cached;

  const BRAND_COLS = COLUMN_MAP.BRAND;
  const UNIT_COLS = COLUMN_MAP.UNIT;

  const cmp = (a, b) =>
    ((a.no === null ? Number.MAX_VALUE : a.no) - (b.no === null ? Number.MAX_VALUE : b.no)) ||
    a.name.localeCompare(b.name, 'ja');

  // ブランドシートは任意（存在しない場合は空配列として扱う）
  const brandTable = readSheetTable_(getSheetName_('BRAND'), false);
  const brands = [];
  brandTable.rows.forEach(row => {
    const name = pickFieldStr_(row, BRAND_COLS.NAME);
    if (!name) return;
    const id = pickFieldStr_(row, BRAND_COLS.ID) || name;
    brands.push({
      id: id,
      name: name,
      color: pickFieldStr_(row, BRAND_COLS.COLOR),
      no: cellNum_(pickFieldRaw_(row, BRAND_COLS.NO))
    });
  });
  brands.sort(cmp);

  const brandLookup = buildLookupMap_(brands);
  const brandOrder = new Map(brands.map((b, i) => [b.id, i]));

  // ユニットシートも任意（存在しない場合は空配列として扱う）
  const unitTable = readSheetTable_(getSheetName_('UNIT'), false);
  const units = [];
  unitTable.rows.forEach(row => {
    const name = pickFieldStr_(row, UNIT_COLS.NAME);
    if (!name) return;
    const id = pickFieldStr_(row, UNIT_COLS.ID) || name;
    const rawBrands = splitMulti_(pickFieldStr_(row, UNIT_COLS.BRAND));
    units.push({
      id: id,
      name: name,
      color: pickFieldStr_(row, UNIT_COLS.COLOR),
      no: cellNum_(pickFieldRaw_(row, UNIT_COLS.NO)),
      brandIds: resolveMasterIds_(rawBrands, brandLookup)
    });
  });

  const brandRank = u =>
    u.brandIds.length && brandOrder.has(u.brandIds[0]) ? brandOrder.get(u.brandIds[0]) : 1e9;
  units.sort((a, b) => (brandRank(a) - brandRank(b)) || cmp(a, b));

  const result = { brands: brands, units: units };
  putCacheJson_(MASTER_CACHE_KEY, result, CACHE_SEC);
  return result;
}

function debugMasters() {
  const m = getMasters(true);
  Logger.log('ブランド: ' + m.brands.length + '件 / ユニット: ' + m.units.length + '件');
  m.units.forEach(u => Logger.log(u.name + ' : ブランド ' + u.brandIds.length + '件'));
}
