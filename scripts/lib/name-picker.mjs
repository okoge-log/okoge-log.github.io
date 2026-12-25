/** 編集画面のキャラクター・ユニット候補。既定は No 順。 */

const CALL_BRAND_RANK = {
  B04: 0,
  B01: 1,
  B02: 2,
  B03: 3,
  B06: 4,
  B07: 5,
  B05: 6,
  B08: 7,
};

const noOf = (row) => (row?.no == null || row.no === '' || Number.isNaN(Number(row.no)) ? 9999 : Number(row.no));

const brandRankOf = (ids) => {
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) return Number.POSITIVE_INFINITY;
  return Math.min(...list.map((id) => (id in CALL_BRAND_RANK ? CALL_BRAND_RANK[id] : Number.POSITIVE_INFINITY)));
};

export function peopleByNo(rows) {
  return [...(rows || [])]
    .filter((row) => row?.name)
    .sort((a, b) => noOf(a) - noOf(b) || String(a.name).localeCompare(String(b.name), 'ja'));
}

export function namesByNo(rows) {
  return peopleByNo(rows).map((row) => row.name);
}

export function peopleOptions(rows) {
  return peopleByNo(rows).map((row) => ({
    value: row.name,
    label: row.name,
    no: row.no == null || row.no === '' ? null : Number(row.no),
    reading: row.reading || '',
  }));
}

function readingOf(name, archive) {
  return (archive || []).find((row) => row?.name === name)?.reading || '';
}

export function callPeopleOptions(rows, table, archive = []) {
  const byId = new Map((rows || []).map((row) => [row.id, row]));
  const hintOf = (row) => {
    const names = new Map((table?.brands || []).map((brand) => [brand.id, brand.name]));
    return (row.brandIds || []).map((id) => names.get(id) || id).filter(Boolean).join('・');
  };
  const allBrandProducer = (row) => row?.name === 'プロデューサー';
  return [...(rows || [])]
    .filter((row) => row?.id)
    .sort((a, b) => {
      const producer = allBrandProducer;
      if (producer(a) !== producer(b)) return producer(a) ? -1 : 1;
      const rank = brandRankOf(a.brandIds) - brandRankOf(b.brandIds);
      if (rank) return rank;
      const no = noOf(a) - noOf(b);
      if (no) return no;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ja');
    })
    .map((row) => {
      const brandHint = hintOf(row);
      const producer = allBrandProducer(row);
      return {
        id: row.id,
        name: row.name || row.id,
        hint: producer ? '全ブランド版' : brandHint,
        search: producer ? ['全ブランド版', brandHint].filter(Boolean).join(' ') : brandHint,
        no: row.no == null || row.no === '' ? null : Number(row.no),
        rank: producer ? -1 : brandRankOf(row.brandIds),
        reading: row.reading || readingOf(row.name, archive) || '',
      };
    });
}

export function callUnitOptions(rows, table, archive = []) {
  const names = new Map((table?.brands || []).map((brand) => [brand.id, brand.name]));
  return [...(rows || [])]
    .filter((row) => row?.id)
    .sort((a, b) => {
      const rank = brandRankOf(a.brandIds) - brandRankOf(b.brandIds);
      if (rank) return rank;
      const no = noOf(a) - noOf(b);
      if (no) return no;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ja');
    })
    .map((row) => ({
      id: row.id,
      name: row.name || row.id,
      hint: (row.brandIds || []).map((id) => names.get(id) || id).filter(Boolean).join('・'),
      no: row.no == null || row.no === '' ? null : Number(row.no),
      rank: brandRankOf(row.brandIds),
      reading: row.reading || readingOf(row.name, archive) || '',
    }));
}
