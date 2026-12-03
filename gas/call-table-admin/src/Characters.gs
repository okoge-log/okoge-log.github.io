/**
 * キャラクター一覧の取得 (スプレッドシート「キャラクター」シート)
 * 画面契約 (HANDOFF.md 4.2):
 *   getCharacters(force) -> [{ id, name, no, age, thumb, brandIds, unitIds, ageLabel?, type? }]
 *   並び順: No 昇順 (空は最後)、同じなら名前順
 */

function extractAge_(rawAge) {
  const n = toNullableNumber_(rawAge);
  if (n === null || n <= 0) return null;
  return n;
}

function getCharacters(force) {
  if (!force) {
    const cached = readChunkedCache_(CT_ADMIN_CACHE_KEYS.CHARACTERS);
    if (Array.isArray(cached)) return cached;
  }

  const rows = getSheetRows_(CT_ADMIN_SHEETS.CHARACTERS);
  const list = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const id = cleanText_(r[CT_ADMIN_CHAR_COLS.ID]);
    const name = cleanText_(r[CT_ADMIN_CHAR_COLS.NAME]);
    if (!id || !name) continue;

    const item = {
      id: id,
      name: name,
      no: toNullableNumber_(r[CT_ADMIN_CHAR_COLS.NO]),
      age: extractAge_(r[CT_ADMIN_CHAR_COLS.AGE]),
      thumb: buildThumbUrl_(r[CT_ADMIN_CHAR_COLS.THUMB_FILE]),
      brandIds: splitIdList_(r[CT_ADMIN_CHAR_COLS.BRAND_IDS]),
      unitIds: splitIdList_(r[CT_ADMIN_CHAR_COLS.UNIT_IDS]),
    };

    const ageLabel = cleanText_(r[CT_ADMIN_CHAR_COLS.AGE_LABEL]);
    const type = cleanText_(r[CT_ADMIN_CHAR_COLS.TYPE]);
    if (ageLabel) item.ageLabel = ageLabel;
    if (type) item.type = type;

    list.push(item);
  }

  list.sort(function (a, b) {
    const na = a.no === null ? Number.POSITIVE_INFINITY : a.no;
    const nb = b.no === null ? Number.POSITIVE_INFINITY : b.no;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'ja');
  });

  writeChunkedCache_(CT_ADMIN_CACHE_KEYS.CHARACTERS, list, CT_ADMIN_CACHE_TTL_SEC);
  return list;
}
