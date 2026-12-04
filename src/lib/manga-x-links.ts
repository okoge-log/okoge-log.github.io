/**
 * 漫画 ↔ 公式アカウントの X ポストの紐づけ (純粋関数。Node のテスト・取り込みスクリプトからも読み込める)。
 *
 * 対象は媒体が「ポプマス」「サイスタ」の漫画だけ。公式アカウントのポストのうち、本文に漫画投稿の目印
 * (ポプマス: 「ポプマスまんが更新」/ サイスタ: 「よんこまさいどえむ」) を含むものだけを候補にし、
 * 漫画の日付 (JST の暦日) と投稿日時 (JST 換算) を照らし合わせる。確信が持てないときは設定せず「要確認」にする。
 * 画像の転載はせず、ポストの URL だけを扱う。
 */
import { normalizeXPostUrl } from './x-post.ts';

export interface XAccountRule {
  /** 漫画の「メディア」の値 */
  media: string;
  /** 公式アカウントのユーザー名 (@ なし) */
  username: string;
  /** 漫画投稿の目印 (本文に含まれるもの) */
  marker: string;
}

export const MANGA_X_RULES: readonly XAccountRule[] = [
  { media: 'ポプマス', username: 'imas_poplinks', marker: 'ポプマスまんが更新' },
  { media: 'サイスタ', username: 'SideM_GS', marker: 'よんこまさいどえむ' },
];

export interface XPost {
  id: string;
  text: string;
  /** ISO 8601 (X API の created_at。UTC) */
  createdAt: string;
  username: string;
}

export interface MangaForLink {
  id: string;
  name: string;
  media: string[];
  /** YYYY-MM-DD または YYYY-MM。空は日付不明 */
  date?: string;
  archiveUrl?: string;
  xPostUrl?: string;
}

export type LinkMethod = 'episode+title' | 'episode' | 'title' | 'date-unique';

export interface LinkedPost {
  url: string;
  postedAt: string;
  account: string;
  method: LinkMethod;
}

export type ReviewReason = 'ambiguous' | 'conflict';
export type NotFoundReason = 'no-post' | 'out-of-coverage';
export type SkipReason = 'no-date' | 'month-only' | 'existing-x' | 'existing-link';

export interface MangaLinkOutcome {
  id: string;
  name: string;
  media: string[];
  date: string;
  reason: ReviewReason | NotFoundReason | SkipReason;
  /** 要確認のとき、候補になったポストの URL */
  candidates?: string[];
}

export interface MangaLinkResult {
  /** 新しく見つかった紐づけ (id → ポスト) */
  links: Record<string, LinkedPost>;
  /** 候補はあるが確信が持てず、設定しなかったもの */
  review: MangaLinkOutcome[];
  /** 該当するポストが見つからなかったもの */
  notFound: MangaLinkOutcome[];
  /** 最初から対象外 (日付なし・既にリンクあり など) */
  skipped: MangaLinkOutcome[];
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** ISO 日時を JST の暦日 (YYYY-MM-DD) にする。不正な値は空文字 */
export function jstDate(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t + JST_OFFSET_MS).toISOString().slice(0, 10);
}

const dayNumber = (ymd: string): number => Date.parse(`${ymd}T00:00:00Z`) / DAY_MS;

export const isFullDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));

/** 照合用の正規化: 全角半角・大文字小文字をそろえ、空白・記号を除く */
export function normalizeForMatch(s: string): string {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

/** 本文・タイトルに出てくる「第N話」の N (全角数字も可)。複数あれば全部 */
export function episodeNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of String(text ?? '').normalize('NFKC').matchAll(/第\s*(\d+)\s*話/g)) out.push(Number(m[1]));
  return out;
}

/** 漫画名から話タイトル (「」『』の中) を取り出す。無ければ空文字 */
export function mangaTitle(name: string): string {
  const m = String(name ?? '').match(/[「『]([^」』]+)[」』]/);
  return m ? m[1].trim() : '';
}

export const postUrl = (post: Pick<XPost, 'id' | 'username'>): string => `https://x.com/${post.username}/status/${post.id}`;

export const rulesForMedia = (media: readonly string[]): XAccountRule[] => MANGA_X_RULES.filter((r) => media.includes(r.media));

export const isTargetManga = (m: Pick<MangaForLink, 'media'>): boolean => rulesForMedia(m.media).length > 0;

/** 本文が漫画投稿の目印を含むか */
export const hasMarker = (text: string, rule: XAccountRule): boolean => normalizeForMatch(text).includes(normalizeForMatch(rule.marker));

/** 漫画に既に X のリンク (手動入力のポスト URL、またはアーカイブ URL が X のポスト) があるか */
export const hasExistingXLink = (m: Pick<MangaForLink, 'archiveUrl' | 'xPostUrl'>): boolean =>
  !!normalizeXPostUrl(m.xPostUrl) || !!normalizeXPostUrl(m.archiveUrl);

interface Evidence {
  post: XPost;
  episode: 'match' | 'mismatch' | 'unknown';
  title: boolean;
  /** 日付が当日と何日ずれているか (0 = 同じ暦日) */
  dayDiff: number;
}

const score = (e: Evidence): number => (e.episode === 'match' ? 1 : 0) + (e.title ? 2 : 0);

function evaluate(manga: MangaForLink, post: XPost, mangaDay: number): Evidence {
  const wantEp = episodeNumbers(manga.name);
  const postEps = episodeNumbers(post.text);
  let episode: Evidence['episode'] = 'unknown';
  if (wantEp.length > 0 && postEps.length > 0) episode = postEps.includes(wantEp[0]) ? 'match' : 'mismatch';
  const title = normalizeForMatch(mangaTitle(manga.name));
  return {
    post,
    episode,
    title: title.length >= 2 && normalizeForMatch(post.text).includes(title),
    dayDiff: Math.abs(dayNumber(jstDate(post.createdAt)) - mangaDay),
  };
}

const methodOf = (e: Evidence): LinkMethod => (e.episode === 'match' && e.title ? 'episode+title' : e.episode === 'match' ? 'episode' : 'title');

export interface LinkOptions {
  /** 日付が前後に何日ずれたポストまで、話数・タイトルの一致を条件に候補にするか (既定 1) */
  toleranceDays?: number;
  /** 公式アカウントごとの取得範囲の最古の暦日 (JST)。これより前の漫画は「範囲外」として扱う */
  coverageFrom?: Record<string, string>;
  /** 既に対応表にある漫画の ID (上書きしない) */
  existingLinkIds?: ReadonlySet<string>;
}

/**
 * 漫画とポストを照合し、確信が持てるものだけ紐づける。
 *  - 候補: 目印を含み、日付が同じ (JST) のポスト。±toleranceDays 日は話数かタイトルが一致するときだけ。
 *  - 話数が食い違う候補は外す。話数・タイトルの一致度 (タイトル 2 点 + 話数 1 点) が唯一の最高点なら採用。
 *  - 一致の手がかりが無い (点数 0) ときは、同じ日・同じ媒体の漫画も候補ポストもそれぞれ 1 件のときだけ採用 (date-unique)。
 *  - それ以外 (同点が複数・点数 0 で曖昧) は設定せず「要確認」。同じポストが date-unique で複数の漫画に当たったら全て「要確認」。
 */
export function linkMangaToPosts(manga: readonly MangaForLink[], posts: readonly XPost[], options: LinkOptions = {}): MangaLinkResult {
  const tolerance = options.toleranceDays ?? 1;
  const result: MangaLinkResult = { links: {}, review: [], notFound: [], skipped: [] };
  const targets = manga.filter(isTargetManga);
  const outcome = (m: MangaForLink, reason: MangaLinkOutcome['reason'], candidates?: string[]): MangaLinkOutcome => ({
    id: m.id,
    name: m.name,
    media: m.media,
    date: m.date ?? '',
    reason,
    ...(candidates ? { candidates } : {}),
  });

  const sameDayCount = new Map<string, number>();
  for (const m of targets) {
    for (const r of rulesForMedia(m.media)) {
      const key = `${r.media}|${m.date ?? ''}`;
      sameDayCount.set(key, (sameDayCount.get(key) ?? 0) + 1);
    }
  }

  const dateUnique: { manga: MangaForLink; evidence: Evidence }[] = [];

  for (const m of targets) {
    if (options.existingLinkIds?.has(m.id)) {
      result.skipped.push(outcome(m, 'existing-link'));
      continue;
    }
    if (hasExistingXLink(m)) {
      result.skipped.push(outcome(m, 'existing-x'));
      continue;
    }
    const date = m.date ?? '';
    if (!date) {
      result.skipped.push(outcome(m, 'no-date'));
      continue;
    }
    if (!isFullDate(date)) {
      result.skipped.push(outcome(m, 'month-only'));
      continue;
    }
    const rules = rulesForMedia(m.media);
    if (rules.every((r) => options.coverageFrom?.[r.username] && date < options.coverageFrom[r.username])) {
      result.notFound.push(outcome(m, 'out-of-coverage'));
      continue;
    }

    const mangaDay = dayNumber(date);
    const seen = new Set<string>();
    const evidences: Evidence[] = [];
    for (const rule of rules) {
      for (const post of posts) {
        if (post.username.toLowerCase() !== rule.username.toLowerCase() || !hasMarker(post.text, rule) || seen.has(post.id)) continue;
        const e = evaluate(m, post, mangaDay);
        if (e.dayDiff > tolerance || e.episode === 'mismatch') continue;
        if (e.dayDiff > 0 && score(e) === 0) continue;
        seen.add(post.id);
        evidences.push(e);
      }
    }
    if (evidences.length === 0) {
      result.notFound.push(outcome(m, 'no-post'));
      continue;
    }

    const best = Math.max(...evidences.map(score));
    if (best > 0) {
      let top = evidences.filter((e) => score(e) === best);
      if (top.length > 1 && top.filter((e) => e.dayDiff === 0).length === 1) top = top.filter((e) => e.dayDiff === 0);
      if (top.length === 1) {
        result.links[m.id] = { url: postUrl(top[0].post), postedAt: top[0].post.createdAt, account: top[0].post.username, method: methodOf(top[0]) };
      } else {
        result.review.push(outcome(m, 'ambiguous', top.map((e) => postUrl(e.post))));
      }
      continue;
    }

    const pool = evidences;
    const unique = pool.length === 1 && pool[0].dayDiff === 0 && rules.every((r) => (sameDayCount.get(`${r.media}|${date}`) ?? 0) === 1);
    if (unique) dateUnique.push({ manga: m, evidence: pool[0] });
    else result.review.push(outcome(m, 'ambiguous', pool.map((e) => postUrl(e.post))));
  }

  const byPost = new Map<string, number>();
  for (const { evidence } of dateUnique) byPost.set(evidence.post.id, (byPost.get(evidence.post.id) ?? 0) + 1);
  for (const { manga: m, evidence } of dateUnique) {
    const strongOwner = Object.values(result.links).some((l) => l.url === postUrl(evidence.post));
    if ((byPost.get(evidence.post.id) ?? 0) > 1 || strongOwner) {
      result.review.push(outcome(m, 'conflict', [postUrl(evidence.post)]));
    } else {
      result.links[m.id] = { url: postUrl(evidence.post), postedAt: evidence.post.createdAt, account: evidence.post.username, method: 'date-unique' };
    }
  }
  return result;
}

/** 対応表のうち、対象漫画の日付範囲 (JST の暦日) をアカウントごとに求める (取得するポストの期間の決定用) */
export function pendingRanges(manga: readonly MangaForLink[], existingLinkIds: ReadonlySet<string> = new Set()): Record<string, { from: string; to: string; count: number }> {
  const out: Record<string, { from: string; to: string; count: number }> = {};
  for (const m of manga) {
    if (existingLinkIds.has(m.id) || hasExistingXLink(m) || !isFullDate(m.date ?? '')) continue;
    for (const r of rulesForMedia(m.media)) {
      const cur = out[r.username];
      const d = m.date as string;
      if (!cur) out[r.username] = { from: d, to: d, count: 1 };
      else out[r.username] = { from: d < cur.from ? d : cur.from, to: d > cur.to ? d : cur.to, count: cur.count + 1 };
    }
  }
  return out;
}

/** 対応表ファイル (src/data/manga-x-links.json) */
export interface MangaXLinksFile {
  updatedAt?: string;
  links?: Record<string, { url: string } & Partial<LinkedPost>>;
}

const rec = (r: unknown) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : {});

/**
 * 漫画データ (生の配列) に、対応表のポスト URL を xPostUrl として足す。元データを書き換えない。
 * 元データに xPostUrl が既にある漫画は上書きしない (手動入力が優先)。
 */
export function mergeMangaXLinks(raw: unknown, file: MangaXLinksFile | null | undefined): unknown[] {
  const list = Array.isArray(raw) ? raw : [];
  const links = file?.links ?? {};
  return list.map((item) => {
    const r = rec(item);
    const id = String(r.id ?? '');
    const url = normalizeXPostUrl(links[id]?.url);
    if (!id || !url || normalizeXPostUrl(r.xPostUrl)) return item;
    return { ...r, xPostUrl: url };
  });
}

export interface MangaXLinkView {
  /** 「Xの投稿へ」に使う X のポスト URL。無ければ空文字 */
  xUrl: string;
  /** アーカイブ URL を別枠で出すか (アーカイブ URL が X のポストそのものなら、X のリンクに一本化して出さない) */
  showArchive: boolean;
}

export function mangaXLinkView(m: { archiveUrl?: string; xPostUrl?: string }): MangaXLinkView {
  const archiveX = normalizeXPostUrl(m.archiveUrl);
  return { xUrl: normalizeXPostUrl(m.xPostUrl) || archiveX, showArchive: !archiveX };
}
