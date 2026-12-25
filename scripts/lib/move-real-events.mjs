/**
 * カテゴリ「リアルイベント」のストーリーをシリーズへ移す。
 * 別ストーリーとの相互リンクは、シリーズの収録ストーリー (storyIds) と
 * ストーリーの seriesIds に両方向で残す。既存シリーズとのつながりは関連シリーズにする。
 */

export const REAL_EVENT_CATEGORY = 'リアルイベント';

const uniq = (ids) => [...new Set((ids || []).filter(Boolean))];

/** 移したあとに収録から外す組み合わせ。ストーリーID:シリーズID */
const OMIT_STORY_LINKS = new Set([
  'ef5718f84f8d:d76fded744eb', // クラスのヒーロー × Who goes first～ 幕張公演
]);
const omitted = (storyId, seriesId) => OMIT_STORY_LINKS.has(`${storyId}:${seriesId}`);

const isRealEvent = (story) => (story?.categories || []).includes(REAL_EVENT_CATEGORY);

/** @returns {number} 移した件数。prevSeries にある関連シリーズは、移し直し後も残す */
export function moveRealEventsToSeries(stories, series, prevSeries = []) {
  const moving = stories.filter(isRealEvent);
  if (moving.length === 0) return 0;

  const seriesById = new Map(series.map((s) => [s.id, s]));
  for (const ev of moving) {
    if (seriesById.has(ev.id)) throw new Error(`シリーズに同じIDがあるため移せません: ${ev.id} ${ev.name || ''}`);
  }

  const movingIds = new Set(moving.map((s) => s.id));
  const staying = stories.filter((s) => !movingIds.has(s.id));
  const storyById = new Map(staying.map((s) => [s.id, s]));

  for (const ser of series) {
    const listed = (ser.storyIds || []).filter((id) => movingIds.has(id));
    if (listed.length === 0) continue;
    ser.storyIds = (ser.storyIds || []).filter((id) => !movingIds.has(id));
    ser.relatedIds = uniq([...(ser.relatedIds || []), ...listed]);
  }

  const created = moving.map((ev) => {
    const storyIds = uniq(ev.relatedIds).filter((id) => storyById.has(id) && !omitted(id, ev.id));
    const relatedIds = uniq([
      ...(ev.seriesIds || []).filter((id) => seriesById.has(id)),
      ...series.filter((ser) => (ser.relatedIds || []).includes(ev.id)).map((ser) => ser.id),
    ]);
    const altNames = uniq([...(ev.altNames || []), ...(ev.tags || [])]);
    const note = [ev.note, (ev.paidTypes || []).length ? `有償タイプ: ${ev.paidTypes.join('、')}` : '']
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join('\n');
    const entry = {
      id: ev.id,
      name: ev.name,
      date: ev.date || '',
      categories: [...(ev.categories || [])],
      characters: (ev.characters || []).filter((name) => name && name !== 'Other'),
      units: [...(ev.units || [])],
      storyIds,
      relatedIds,
      altNames,
      officialUrl: ev.officialUrl || ev.archiveUrl || '',
      otherUrl: ev.otherUrl || '',
      note,
      order: ev.order ?? 0,
      hasStories: storyIds.length > 0,
    };
    if (ev.media) entry.media = [ev.media].flat().filter(Boolean);
    return entry;
  });

  const prevRelated = new Map(prevSeries.filter((row) => row?.id).map((row) => [row.id, row.relatedIds || []]));
  const alive = new Set([...seriesById.keys(), ...movingIds]);
  for (const ev of created) {
    const kept = (prevRelated.get(ev.id) || []).filter((id) => alive.has(id) && id !== ev.id);
    ev.relatedIds = uniq([...ev.relatedIds, ...kept]);
  }

  for (const st of staying) {
    if (st.relatedIds?.length) {
      const nextRel = st.relatedIds.filter((id) => !omitted(st.id, id));
      if (nextRel.length !== st.relatedIds.length) {
        if (nextRel.length === 0) delete st.relatedIds;
        else st.relatedIds = nextRel;
      }
    }
    if (!st.seriesIds?.length) continue;
    const next = st.seriesIds.filter((id) => !omitted(st.id, id));
    if (next.length === st.seriesIds.length) continue;
    if (next.length === 0) delete st.seriesIds;
    else st.seriesIds = next;
  }

  for (const ev of created) {
    for (const stId of ev.storyIds) {
      const st = storyById.get(stId);
      st.relatedIds = (st.relatedIds || []).filter((id) => id !== ev.id);
      if (st.relatedIds.length === 0) delete st.relatedIds;
      st.seriesIds = uniq([...(st.seriesIds || []), ev.id]);
    }
    for (const serId of ev.relatedIds) {
      const ser = seriesById.get(serId);
      if (ser) {
        ser.storyIds = (ser.storyIds || []).filter((id) => id !== ev.id);
        ser.relatedIds = uniq([...(ser.relatedIds || []), ev.id]);
      }
      const other = created.find((row) => row.id === serId);
      if (other) other.relatedIds = uniq([...other.relatedIds, ev.id]);
    }
  }

  stories.splice(0, stories.length, ...staying);
  series.push(...created);
  return created.length;
}
