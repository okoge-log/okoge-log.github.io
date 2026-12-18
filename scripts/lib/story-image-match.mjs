/**
 * 個人用ストーリーDBの行を、公開ストーリー (stories.json) の短いIDへ対応づける。
 * 個人用DBは公開DBの複製でページIDが違うため、名前と初出日をキーにする。
 * 同名同日が複数あるときだけ、エピソード番号 → order の順で絞り込む。
 */

export function normStoryName(name) {
  return String(name || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

export function storyMatchKey(name, date) {
  return `${normStoryName(name)}\t${date || ''}`;
}

const same = (a, b) => a === b;

/** 公開側のタイトルが、個人用の名前の先頭か末尾で欠けている */
export function isCutOffTitle(publicName, personalName) {
  const pub = normStoryName(publicName);
  const personal = normStoryName(personalName);
  if (!pub || personal.length <= pub.length) return false;
  return personal.startsWith(pub) || personal.endsWith(pub);
}

/**
 * 名前が一致しないとき、初出日・話数・order・識別IDが揃い、公開タイトルが個人用名の先頭か末尾の欠落ならその1件を返す。
 * @param {Array<{ id: string, name: string, date?: string, episodeNo?: number | null, order?: number | null, sourceId?: string }>} stories
 */
export function findCutOffStory(stories, row) {
  const personal = normStoryName(row.name);
  if (!personal || !row.date) return null;
  const hits = stories.filter((story) => {
    if (story.date !== row.date || !isCutOffTitle(story.name, personal)) return false;
    if (row.episodeNo !== null && row.episodeNo !== undefined && (story.episodeNo ?? null) !== row.episodeNo) return false;
    if (row.order !== null && row.order !== undefined && (story.order ?? null) !== row.order) return false;
    if (row.sourceId && story.sourceId && story.sourceId !== row.sourceId) return false;
    return true;
  });
  return hits.length === 1 ? hits[0] : null;
}

/** 再取り込みで公開側の短いタイトルに戻さない。保存済みの名前が、新しい公開名を先頭か末尾に含んで長いときだけ残す */
export function keepCutOffTitles(prevRows, nextRows) {
  const prev = new Map(prevRows.map((row) => [row.id, row.name]));
  let kept = 0;
  for (const row of nextRows) {
    const old = prev.get(row.id);
    if (old && isCutOffTitle(row.name, old)) {
      row.name = old;
      kept++;
    }
  }
  return kept;
}

/**
 * @param {Array<{ id: string, name: string, date?: string, episodeNo?: number | null, order?: number | null }>} stories
 * @param {{ requireDate?: boolean }} [options] requireDate が false のとき、初出日が空でも名前が一致すれば結ぶ (シリーズ用)
 * @returns {(row: { name: string, date?: string, episodeNo?: number | null, order?: number | null }) => { status: 'ok', id: string } | { status: 'miss' | 'ambiguous' | 'duplicate', id?: string, ids?: string[] }}
 */
export function createStoryMatcher(stories, { requireDate = true } = {}) {
  const byKey = new Map();
  for (const story of stories) {
    if (!normStoryName(story.name) || !story.id) continue;
    if (requireDate && !story.date) continue;
    const key = storyMatchKey(story.name, story.date);
    const list = byKey.get(key) ?? [];
    list.push(story);
    byKey.set(key, list);
  }
  const used = new Set();

  return function match(row) {
    const hits = byKey.get(storyMatchKey(row.name, row.date));
    if (!hits?.length) return { status: 'miss' };
    let pool = hits;
    const narrow = (pred) => {
      const next = pool.filter(pred);
      if (next.length >= 1 && next.length < pool.length) pool = next;
    };
    if (pool.length > 1 && row.episodeNo !== null && row.episodeNo !== undefined) {
      narrow((story) => same(story.episodeNo ?? null, row.episodeNo));
    }
    if (pool.length > 1 && row.order !== null && row.order !== undefined) {
      narrow((story) => same(story.order ?? null, row.order));
    }
    if (pool.length !== 1) return { status: 'ambiguous', ids: pool.map((story) => story.id) };
    const id = pool[0].id;
    if (used.has(id)) return { status: 'duplicate', id };
    used.add(id);
    return { status: 'ok', id };
  };
}
