/**
 * ライトの関連イベント名をシリーズ DB へ結びつける。
 * 個別ライトの seriesId は親ライト id なので、大種別側は seriesIds を使う。
 */

const REAL_EVENT = 'リアルイベント';

export function lightEventKey(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u00a0\u3000]+/g, '')
    .replace(/[＠@]/g, '@')
    .replace(/sidempm/g, 'sidemproducermeeting')
    .replace(/^15production/, '315production')
    .replace(/[～〜~＆&！!？?。、・･「」『』（）()【】\[\]ー―‐‑‒–—－\-]/g, '');
}

function isRealEvent(series) {
  return Array.isArray(series?.categories) && series.categories.includes(REAL_EVENT);
}

function seriesKeys(series) {
  return [series?.name, ...(Array.isArray(series?.altNames) ? series.altNames : [])]
    .map(lightEventKey)
    .filter(Boolean);
}

function uniqueIds(rows) {
  return [...new Set(rows.map((row) => row.id).filter(Boolean))];
}

function preferReal(rows) {
  const real = rows.filter(isRealEvent);
  return real.length ? real : rows;
}

/** 関連イベント名から、結びつけるシリーズ id を返す。決まらないときは空配列。 */
export function matchLightSeries(light, seriesList) {
  const rows = Array.isArray(seriesList) ? seriesList : [];
  const key = lightEventKey(light?.event);
  const real = rows.filter(isRealEvent);

  if (key) {
    const exact = preferReal(rows.filter((series) => seriesKeys(series).includes(key)));
    if (exact.length) return uniqueIds(exact);

    if (key.length >= 12) {
      const prefix = real.filter((series) =>
        seriesKeys(series).some((name) => name.startsWith(key) || (name.length >= 16 && key.startsWith(name))),
      );
      if (prefix.length) return uniqueIds(prefix);

      const contained = real.filter((series) => seriesKeys(series).some((name) => name.includes(key)));
      if (contained.length) return uniqueIds(contained);
    }
  }

  const date = String(light?.date || '').trim();
  if (!date) return [];
  const sameDay = real.filter((series) => String(series.date || '').trim() === date);
  return sameDay.length === 1 ? [sameDay[0].id] : [];
}

function sameIds(a, b) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * seriesIds が空のライトだけ結びつける。
 * force のときは既存の seriesIds も付け直す。
 */
export function attachLightSeries(lights, seriesList, { force = false } = {}) {
  let changed = 0;
  for (const light of Array.isArray(lights) ? lights : []) {
    const current = Array.isArray(light.seriesIds) ? light.seriesIds.map(String).filter(Boolean) : [];
    if (current.length && !force) continue;
    const next = matchLightSeries(light, seriesList);
    if (sameIds(current, next)) continue;
    if (next.length) light.seriesIds = next;
    else delete light.seriesIds;
    changed += 1;
  }
  return changed;
}
