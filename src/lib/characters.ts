import { siteConfig } from '../config/site';
import charactersJson from '../data/characters.json';
import charactersMeta from '../data/characters.meta.json';
import unitsJson from '../data/units.json';
import { type IndexRow, indexOf, normalizeText } from './kana';
import { str, toArray, toTags } from './normalize';
import { stripLinks } from './rich-text';
import type { CharacterEntry, CharacterMeta, UnitEntry } from './types';

/** 区分: 属性を持つ=アイドル / 315プロダクション所属=関係者 / それ以外=マスコット等 */
export type CharacterKind = 'idol' | 'staff' | 'other';
export const KIND_LABELS: Record<CharacterKind, string> = {
  idol: 'アイドル',
  staff: '315プロダクション関係者',
  other: 'マスコット・その他',
};
export const KIND_ORDER: CharacterKind[] = ['idol', 'staff', 'other'];
export const STAFF_UNIT = '315プロダクション';

export interface PreparedCharacter extends CharacterEntry {
  row: IndexRow;
  kana: string;
  kind: CharacterKind;
  /** 月*100+日 (誕生日順。未設定は 9999) */
  birthKey: number;
  haystack: string;
  order: number;
}

export interface PreparedUnit extends UnitEntry {
  row: IndexRow;
  kana: string;
  haystack: string;
  order: number;
}

const num = (v: unknown): number | null => {
  const text = str(v);
  if (!text) return null;
  const m = text.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

const bool = (v: unknown): boolean => v === true || ['true', 'yes', '1', '○'].includes(str(v).toLowerCase());

/** GAS が配列・{items:[]} のいずれで返しても、配列列がカンマ区切り文字列でも受け付ける */
export function normalizeCharacters(raw: unknown): CharacterEntry[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r) => {
      const notion = str(r.notionUrl);
      return {
        id: str(r.id),
        no: num(r.no),
        name: str(r.name),
        reading: str(r.reading),
        romaji: str(r.romaji),
        copy: str(r.copy),
        selfIntro: str(r.selfIntro),
        cv: str(r.cv),
        cv2: str(r.cv2),
        zodiac: str(r.zodiac),
        bloodType: str(r.bloodType),
        birthplace: str(r.birthplace),
        bwh: str(r.bwh),
        hobby: str(r.hobby),
        skill: str(r.skill),
        likes: str(r.likes),
        likesFood: str(r.likesFood),
        dislikes: str(r.dislikes),
        dislikesFood: str(r.dislikesFood),
        motto: str(r.motto),
        education: str(r.education),
        licenses: str(r.licenses),
        languages: str(r.languages),
        otherPersonal: str(r.otherPersonal),
        otherAffiliation: str(r.otherAffiliation),
        note: str(r.note),
        callPattern: str(r.callPattern),
        honorificPattern: str(r.honorificPattern),
        attribute: str(r.attribute),
        handedness: str(r.handedness),
        age: num(r.age),
        height: num(r.height),
        weight: num(r.weight),
        shoeSize: num(r.shoeSize),
        birthMonth: num(r.birthMonth),
        birthDay: num(r.birthDay),
        isUnitLeader: bool(r.isUnitLeader),
        hasIdolNo: bool(r.hasIdolNo),
        units: toTags(r.units),
        firstPerson: str(r.firstPerson),
        producerCallName: str(r.producerCallName),
        image: str(r.image),
        icon: str(r.icon),
        ...(notion ? { notionUrl: notion } : {}),
      };
    });
}

export function normalizeUnits(raw: unknown): UnitEntry[] {
  return toArray(raw)
    .map((r) => r as Record<string, unknown>)
    .filter((r) => r && str(r.id) && str(r.name))
    .map((r) => {
      const notion = str(r.notionUrl);
      return {
        id: str(r.id),
        no: num(r.no),
        name: str(r.name),
        reading: str(r.reading),
        catchCopy: str(r.catchCopy),
        color: str(r.color) || 'default',
        members: toTags(r.members),
        image: str(r.image),
        ...(notion ? { notionUrl: notion } : {}),
      };
    });
}

export const kindOf = (c: Pick<CharacterEntry, 'attribute' | 'units'>): CharacterKind =>
  c.attribute ? 'idol' : c.units.includes(STAFF_UNIT) ? 'staff' : 'other';

const plain = (...parts: (string | number | null | undefined)[]): string =>
  parts
    .filter((p) => p !== null && p !== undefined && p !== '')
    .map((p) => stripLinks(String(p)))
    .join('\n');

export function prepareCharacters(entries: CharacterEntry[]): PreparedCharacter[] {
  return entries.map((e, order) => {
    const idx = indexOf(e.name, e.reading);
    return {
      ...e,
      row: idx.row,
      kana: idx.kana,
      kind: kindOf(e),
      birthKey: e.birthMonth && e.birthDay ? e.birthMonth * 100 + e.birthDay : 9999,
      haystack: normalizeText(
        plain(
          e.name,
          e.reading,
          e.romaji,
          e.copy,
          e.selfIntro,
          e.cv,
          e.cv2,
          e.units.join(' '),
          e.attribute,
          e.bloodType,
          e.zodiac,
          e.birthplace,
          e.hobby,
          e.skill,
          e.likes,
          e.likesFood,
          e.dislikes,
          e.dislikesFood,
          e.motto,
          e.education,
          e.licenses,
          e.languages,
          e.otherPersonal,
          e.otherAffiliation,
          e.note,
          e.firstPerson,
          e.producerCallName,
          e.birthMonth ? `${e.birthMonth}月` : '',
          e.birthMonth && e.birthDay ? `${e.birthMonth}月${e.birthDay}日` : '',
        ),
      ),
      order,
    };
  });
}

export function prepareUnits(entries: UnitEntry[]): PreparedUnit[] {
  return entries.map((e, order) => {
    const idx = indexOf(e.name, e.reading);
    return {
      ...e,
      row: idx.row,
      kana: idx.kana,
      haystack: normalizeText(plain(e.name, e.reading, e.catchCopy, e.members.join(' '))),
      order,
    };
  });
}

const BUNDLED_CHARACTERS = normalizeCharacters(charactersJson);
const BUNDLED_UNITS = normalizeUnits(unitsJson);

export const bundledCharacters = (): CharacterEntry[] => BUNDLED_CHARACTERS;
export const bundledUnits = (): UnitEntry[] => BUNDLED_UNITS;

export function loadCharacterMeta(): CharacterMeta {
  const m = charactersMeta as {
    characters?: { title?: string; description?: string };
    fetchedAt?: string;
    attributes?: { name: string; color: string }[];
  };
  return {
    title: m.characters?.title || 'キャラクターDB',
    description: m.characters?.description || '',
    fetchedAt: m.fetchedAt,
    attributes: m.attributes ?? [],
  };
}

async function loadFromApi<T>(url: string, normalize: (raw: unknown) => T[], fallback: T[], label: string): Promise<T[]> {
  if (!url) return fallback;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = normalize(await res.json());
    if (list.length > 0) return list;
  } catch (error) {
    console.warn(`[okoge-log] ${label}APIの取得に失敗したため同梱データを使用します: ${error}`);
  }
  return fallback;
}

/** ビルド時 (詳細ページ生成用)。API 未設定・取得失敗時は同梱JSONを使いビルドを止めない */
export const loadCharactersAtBuild = (): Promise<CharacterEntry[]> =>
  loadFromApi(siteConfig.charactersApiUrl, normalizeCharacters, BUNDLED_CHARACTERS, 'キャラクター');

export const loadUnitsAtBuild = (): Promise<UnitEntry[]> =>
  loadFromApi(siteConfig.unitsApiUrl, normalizeUnits, BUNDLED_UNITS, 'ユニット');

async function loadClient<T>(
  url: string,
  normalize: (raw: unknown) => T[],
  fallback: T[],
): Promise<{ items: T[]; error?: string }> {
  if (!url) return { items: fallback };
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { items: normalize(await res.json()) };
  } catch (e) {
    console.error(e);
    return {
      items: fallback,
      error: 'データの取得に失敗したため、同梱データを表示しています。時間をおいて再読み込みしてください。',
    };
  }
}

/** ブラウザ側の取得。API 失敗時は同梱JSONとエラーメッセージを返す */
export const loadCharactersClient = async () => {
  const r = await loadClient(siteConfig.charactersApiUrl, normalizeCharacters, BUNDLED_CHARACTERS);
  return { characters: r.items, error: r.error };
};
export const loadUnitsClient = async () => {
  const r = await loadClient(siteConfig.unitsApiUrl, normalizeUnits, BUNDLED_UNITS);
  return { units: r.items, error: r.error };
};

export const formatBirthday = (c: Pick<CharacterEntry, 'birthMonth' | 'birthDay'>): string =>
  c.birthMonth && c.birthDay ? `${c.birthMonth}月${c.birthDay}日` : c.birthMonth ? `${c.birthMonth}月` : '';

/** 同じユニットのメンバー + マスコット等の関連キャラ */
export function unitCast(unit: UnitEntry, characters: CharacterEntry[]) {
  const byName = new Map(characters.map((c) => [c.name, c]));
  const members = unit.members.map((n) => byName.get(n)).filter((c): c is CharacterEntry => !!c);
  const memberSet = new Set(unit.members);
  const associates = characters.filter((c) => c.units.includes(unit.name) && !memberSet.has(c.name));
  return { members, associates };
}
