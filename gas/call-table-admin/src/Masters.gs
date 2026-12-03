/**
 * ブランド・ユニットマスタの取得 (スプレッドシート「ブランド」「ユニット」シート)
 * 画面契約 (HANDOFF.md 4.2):
 *   getMasters(force) -> { brands: [{ id, name, color, no }], units: [{ id, name, color, no, brandIds }] }
 *   並び順: ブランドは No 順、ユニットは「ブランドの順 → ユニット No 順」
 */

function getMasters(force) {
  if (!force) {
    const cached = readChunkedCache_(CT_ADMIN_CACHE_KEYS.MASTERS);
    if (cached && Array.isArray(cached.brands) && Array.isArray(cached.units)) return cached;
  }

  const brandRows = getSheetRows_(CT_ADMIN_SHEETS.BRANDS);
  const brands = [];
  for (let i = 0; i < brandRows.length; i++) {
    const r = brandRows[i];
    const id = cleanText_(r[CT_ADMIN_BRAND_COLS.ID]);
    const name = cleanText_(r[CT_ADMIN_BRAND_COLS.NAME]);
    if (!id || !name) continue;
    brands.push({
      id: id,
      name: name,
      color: cleanText_(r[CT_ADMIN_BRAND_COLS.COLOR]),
      no: toNullableNumber_(r[CT_ADMIN_BRAND_COLS.NO]),
    });
  }

  brands.sort(function (a, b) {
    const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
    const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'ja');
  });

  const brandOrder = {};
  for (let i = 0; i < brands.length; i++) {
    brandOrder[brands[i].id] = i;
  }

  const unitRows = getSheetRows_(CT_ADMIN_SHEETS.UNITS);
  const units = [];
  for (let i = 0; i < unitRows.length; i++) {
    const r = unitRows[i];
    const id = cleanText_(r[CT_ADMIN_UNIT_COLS.ID]);
    const name = cleanText_(r[CT_ADMIN_UNIT_COLS.NAME]);
    if (!id || !name) continue;
    const brandIds = splitIdList_(r[CT_ADMIN_UNIT_COLS.BRAND_ID]);
    units.push({
      id: id,
      name: name,
      color: cleanText_(r[CT_ADMIN_UNIT_COLS.COLOR]),
      no: toNullableNumber_(r[CT_ADMIN_UNIT_COLS.NO]),
      brandIds: brandIds,
    });
  }

  units.sort(function (a, b) {
    const ba = a.brandIds.length && brandOrder[a.brandIds[0]] !== undefined ? brandOrder[a.brandIds[0]] : Number.POSITIVE_INFINITY;
    const bb = b.brandIds.length && brandOrder[b.brandIds[0]] !== undefined ? brandOrder[b.brandIds[0]] : Number.POSITIVE_INFINITY;
    if (ba !== bb) return ba - bb;
    const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
    const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'ja');
  });

  const result = { brands: brands, units: units };
  writeChunkedCache_(CT_ADMIN_CACHE_KEYS.MASTERS, result, CT_ADMIN_CACHE_TTL_SEC);
  return result;
}
