#!/usr/bin/env node
/**
 * 公開 Notion データベース「キャラクターDB」「ユニットDB」を取得し、静的データとして書き出すスクリプト。
 * トークン不要・公開ページ専用 (scripts/import-notion-quotes.mjs と同じ方式。共通処理は scripts/lib/notion-public.mjs)。
 * 2つのDBはリレーション (キャラ.ユニット詳細 <-> ユニット.所属メンバー) で繋がっているため、1回の実行で両方を取り込む。
 *
 * 出力:
 *   src/data/characters.json        キャラクター一覧 (配列。GAS API のレスポンスと同じ形)
 *   src/data/units.json             ユニット一覧 (配列)
 *   src/data/characters.meta.json   DB名・説明・属性/ユニット色・列の扱い一覧(移植/派生/無視)・件数・取得日時・画像の取得元ID
 *   public/images/characters/<id>.webp, icons/<id>.webp   キャラクターのサムネイル (圧縮。署名付きURLは使わない)
 *   public/images/units/<id>.webp                         ユニットのサムネイル (ロゴ)
 *
 * 使い方:
 *   node scripts/import-notion-characters.mjs
 *   node scripts/import-notion-characters.mjs --characters-url <公開URL> --units-url <公開URL>
 *   オプション: --no-images (画像を取得しない) / --force-images (保存済み画像も再取得)
 *
 * 「基本プロフィール（表示用）」などの数式列は取り込まず、元になる素のプロパティから表示側で整形する。
 * 他DBへのリレーション/ロールアップ列 (呼称表データ・ユニットNo・一人称・Pの呼び方など) は、
 * サイト内で名前 / ID により連携できる形 (units: 名前の配列、ID 参照など) に正規化して保存する。
 */

import fs from 'node:fs/promises';
import { applyThumbnails, writeThumbnailMap } from './lib/thumbnails.mjs';
import path from 'node:path';
import {
  attachmentKey,
  createImageSaver,
  createNotionClient,
  getVal,
  isEmptyProp,
  plainText,
  propChecked,
  propFile,
  propMulti,
  propNumber,
  propRelationIds,
  propRich,
  propText,
} from './lib/notion-public.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(REPO_ROOT, 'src/data');
const CHAR_IMG_DIR = path.join(REPO_ROOT, 'public/images/characters');
const UNIT_IMG_DIR = path.join(REPO_ROOT, 'public/images/units');
const CHAR_WEB = '/images/characters';
const UNIT_WEB = '/images/units';

const DEFAULT_CHARACTERS_URL =
  'https://okoge-p.notion.site/d3036b62419e4e7fbca2381a0409eaa1?v=18cb0b837a5b802dae1d000cd1611cb1';
const DEFAULT_UNITS_URL =
  'https://okoge-p.notion.site/88449f59539443748a357556344db20d?v=38ef26bb457842a694c49fda8c6ee1d2';

const CHAR_IMAGE_DIM = 360;
const CHAR_ICON_DIM = 128;
const UNIT_IMAGE_DIM = 480;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const OPT = {
  images: !flag('--no-images'),
  forceImages: flag('--force-images'),
  charactersUrl: option('--characters-url', DEFAULT_CHARACTERS_URL),
  unitsUrl: option('--units-url', DEFAULT_UNITS_URL),
};

/* ------------------------------------------------------------------ */
/* 列の扱い (Notion の列名 -> 出力フィールド)                               */
/* ------------------------------------------------------------------ */

/** キャラクターDB: そのまま取り込む素のプロパティ */
const CHAR_TEXT = {
  よみがな: 'reading',
  ローマ字表記: 'romaji',
  コピー: 'copy',
  自己紹介台詞: 'selfIntro',
  CV: 'cv',
  CV2: 'cv2',
  星座: 'zodiac',
  血液型: 'bloodType',
  出身地: 'birthplace',
  'BWH（スリーサイズ）': 'bwh',
  趣味: 'hobby',
  特技: 'skill',
  '好きなこと・もの': 'likes',
  好きな食べ物: 'likesFood',
  '苦手なこと・もの': 'dislikes',
  苦手な食べ物: 'dislikesFood',
  座右の銘: 'motto',
  その他パーソナル情報: 'otherPersonal',
  '315プロ以外の所属先': 'otherAffiliation',
  備考: 'note',
  呼称基本パターン: 'callPattern',
  敬語基本パターン: 'honorificPattern',
  属性: 'attribute',
  利き手: 'handedness',
};
const CHAR_NUMBER = {
  年齢: 'age',
  '身長(cm)': 'height',
  '体重(kg)': 'weight',
  '靴のサイズ(cm)': 'shoeSize',
  '誕生日（月）': 'birthMonth',
  '誕生日（日付）': 'birthDay',
};
const CHAR_CHECKBOX = { ユニットリーダー: 'isUnitLeader', アイドルNo付き: 'hasIdolNo' };

/** 取り込まない / 派生させる列と、その理由 */
const CHAR_OTHER = {
  名前: ['migrated', 'name', 'タイトル列'],
  No: ['migrated', 'id / no', 'キャラクターの通し番号。詳細ページURL (/characters/<No>/) と並び順に使用'],
  サムネイル: ['migrated', 'image / icon', 'ファイル。圧縮して public/images/characters/ に保存 (署名付きURLは保存しない)'],
  ユニット詳細: ['migrated', 'units', 'ユニットDBへのリレーション。ユニット名の配列に正規化 (結合キー=ユニット名)'],
  '呼称表データ（P）': ['migrated', 'callTable.producerRecordId', '呼称表DBへのリレーション。Notion レコードIDのみ保持 (呼称表DB取り込み時の結合キー)'],
  '呼称表データ（一人称）': ['migrated', 'callTable.firstPersonRecordId', '呼称表DBへのリレーション。Notion レコードIDのみ保持'],
  一人称: ['derived', 'firstPerson', 'ロールアップ (呼称表の「呼び方」)。リレーション先から再計算して文字列で保持'],
  Pの呼び方: ['derived', 'producerCallName', 'ロールアップ (呼称表の「呼び方」)。リレーション先から再計算して文字列で保持'],
  ユニットNo: ['derived', '(units から算出)', 'ロールアップ。ユニットDBの No は units.json 側が持つため保持しない'],
  ユニット: ['ignored', '-', 'マルチセレクト。ユニット名の重複 (ユニット詳細リレーションを正とし、不一致のみ警告)'],
  キャラクター: ['ignored', '-', 'マルチセレクト。他DB (語録・呼称表) のキャラ選択肢用の補助列。名前と同一'],
  キャラクター名: ['ignored', '-', '数式 (名前を整形)'],
  '基本プロフィール（表示用）': ['ignored', '-', '数式 (表示用に整形したテキスト。素のプロパティから表示側で整形する方針)'],
  '誕生日': ['ignored', '-', '数式 (月・日付から整形)。誕生日（月）/（日付）から表示側で生成'],
  '誕生日（ソート用）': ['ignored', '-', '月・日付から算出できるため保持しない (並び替えは month*100+day)'],
  誕生月: ['ignored', '-', 'セレクト。誕生日（月）から算出できるため保持しない'],
  'ユニットリーダー（表示用）': ['ignored', '-', '数式 (ユニットリーダー チェックボックスから整形)'],
  ユニットロゴ: ['ignored', '-', 'ファイル。ユニットDBのサムネイルと同内容のため保持しない (units.json の image を参照)'],
  学歴メモ: ['ignored', '-', '非公式まとめのため取り込まない'],
  '所持免許・資格等': ['ignored', '-', '非公式まとめのため取り込まない'],
  '日本語・標準語以外の使用可能言語': ['ignored', '-', '非公式まとめのため取り込まない'],
};

const UNIT_OTHER = {
  名前: ['migrated', 'name', 'タイトル列'],
  No: ['migrated', 'id / no', 'ユニットの通し番号。詳細ページURL (/units/<No>/) と並び順に使用'],
  よみがな: ['migrated', 'reading', ''],
  キャッチコピー: ['migrated', 'catchCopy', ''],
  サムネイル: ['migrated', 'image', 'ファイル (ユニットロゴ)。圧縮して public/images/units/ に保存'],
  所属メンバー: ['migrated', 'members', 'キャラクターDBへのリレーション。キャラクター名の配列に正規化 (結合キー=キャラクター名)。キャラNo順'],
  タグ: ['derived', 'color', 'マルチセレクト (ユニット名と同一)。選択肢の色のみユニットのバッジ色として使用'],
};

/* ------------------------------------------------------------------ */
/* メイン                                                              */
/* ------------------------------------------------------------------ */

const norm = (s) => String(s || '').normalize('NFKC').trim();

function schemaKey(schema, name) {
  return Object.entries(schema).find(([, s]) => s.name === name)?.[0];
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function prune(dir, keep) {
  let removed = 0;
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (e.isFile() && !keep.has(e.name)) {
      await fs.unlink(path.join(dir, e.name));
      removed++;
    }
  }
  return removed;
}

async function main() {
  const origin = new URL(OPT.charactersUrl).origin;
  const client = createNotionClient(origin);
  const warnings = [];
  const warn = (m) => {
    if (!warnings.includes(m)) warnings.push(m);
  };

  console.log(`キャラクターDB: ${OPT.charactersUrl}`);
  const chars = await client.openDatabase(OPT.charactersUrl);
  console.log(`  ${plainText(chars.collection.name)} / 行数 ${chars.rows.length} / ビュー ${chars.activeView.name}`);
  console.log(`ユニットDB: ${OPT.unitsUrl}`);
  const units = await client.openDatabase(OPT.unitsUrl);
  console.log(`  ${plainText(units.collection.name)} / 行数 ${units.rows.length} / ビュー ${units.activeView.name}`);

  const cS = chars.schema;
  const uS = units.schema;
  const ck = (n) => schemaKey(cS, n);
  const uk = (n) => schemaKey(uS, n);

  const prevMeta = await readJson(path.join(DATA_DIR, 'characters.meta.json'), {});
  const prevSources = prevMeta.imageSources || { characters: {}, units: {} };
  const imageSources = { characters: {}, units: {} };
  const images = createImageSaver({ origin, enabled: OPT.images, force: OPT.forceImages });

  // 呼称表DB (リレーション先) の「呼び方」を引く (ロールアップ 一人称 / Pの呼び方 の再計算用)
  const callRelP = ck('呼称表データ（P）');
  const callRelFp = ck('呼称表データ（一人称）');
  const callRecIds = chars.rows.flatMap((r) => [
    ...propRelationIds(r.properties, callRelP),
    ...propRelationIds(r.properties, callRelFp),
  ]);
  const callRecs = await client.fetchRecords('block', callRecIds);
  const callCollectionId = cS[callRelP]?.collection_id;
  const callCol = callCollectionId
    ? getVal((await client.fetchRecords('collection', [callCollectionId]))[callCollectionId])
    : null;
  const callNameKey = callCol ? schemaKey(callCol.schema, '呼び方') : null;
  if (!callNameKey) warn('呼称表DBの「呼び方」列が見つからないため、一人称/Pの呼び方を再計算できません');
  const callNames = (relIds) =>
    relIds
      .map((id) => propText(getVal(callRecs[id])?.properties, callNameKey))
      .filter(Boolean)
      .join('、');

  /* --- ユニット (キャラ側の結合に先に必要) --- */
  const unitRows = units.rows
    .map((r) => ({ r, no: propNumber(r.properties, uk('No')) }))
    .sort((a, b) => (a.no ?? 999) - (b.no ?? 999));
  const unitIdOf = new Map(); // notion id -> 出力 id
  const unitNameOf = new Map(); // notion id -> 名前
  for (const { r, no } of unitRows) {
    unitIdOf.set(r.id, String(no ?? r.id.replace(/-/g, '').slice(-12)));
    unitNameOf.set(r.id, propText(r.properties, 'title'));
  }
  const unitColors = new Map(
    (uS[uk('タグ')]?.options || []).map((o) => [norm(o.value), o.color || 'default']),
  );

  /* --- キャラクター --- */
  const attributeOptions = (cS[ck('属性')]?.options || []).map((o) => ({ name: o.value, color: o.color || 'default' }));
  const charRows = chars.rows
    .map((r) => ({ r, no: propNumber(r.properties, ck('No')) }))
    .sort((a, b) => (a.no ?? 999) - (b.no ?? 999));

  const skipped = [];
  const characters = [];
  const charNameByNotionId = new Map();
  for (const { r, no } of charRows) {
    const p = r.properties || {};
    const name = propText(p, 'title');
    // 「Other」などの空のプレースホルダ行 (リレーション選択肢用) は取り込まない
    if (!propText(p, ck('よみがな')) && !propRelationIds(p, ck('ユニット詳細')).length && /^other$/i.test(name)) {
      skipped.push(`${no ?? '-'} ${name}`);
      continue;
    }
    const id = String(no ?? r.id.replace(/-/g, '').slice(-12));
    const item = { id, no, name };
    for (const [col, field] of Object.entries(CHAR_TEXT)) item[field] = propRich(p, ck(col));
    for (const [col, field] of Object.entries(CHAR_NUMBER)) item[field] = propNumber(p, ck(col));
    for (const [col, field] of Object.entries(CHAR_CHECKBOX)) item[field] = propChecked(p, ck(col));

    const unitIds = propRelationIds(p, ck('ユニット詳細'));
    item.units = unitIds.map((uid) => unitNameOf.get(uid)).filter(Boolean);
    // ユニット (マルチセレクト) には載っているがリレーションが無いキャラ (マスコット等) も所属として扱う
    const tagUnits = propMulti(p, ck('ユニット'));
    for (const u of item.units) if (!tagUnits.includes(u)) warn(`ユニット詳細にあるがユニット(タグ)に無い: ${name} -> ${u}`);
    item.units = [...new Set([...item.units, ...tagUnits])];

    const pIds = propRelationIds(p, callRelP);
    const fpIds = propRelationIds(p, callRelFp);
    item.firstPerson = callNames(fpIds);
    item.producerCallName = callNames(pIds);
    item.callTable = {
      ...(pIds[0] ? { producerRecordId: pIds[0] } : {}),
      ...(fpIds[0] ? { firstPersonRecordId: fpIds[0] } : {}),
    };

    const file = propFile(p, ck('サムネイル'));
    item.image = '';
    item.icon = '';
    if (file) {
      const key = attachmentKey(file.url);
      imageSources.characters[id] = key;
      const [full, icon] = await images.save(
        file.url,
        r.id,
        [
          { dir: CHAR_IMG_DIR, webDir: CHAR_WEB, stem: id, maxDim: CHAR_IMAGE_DIM },
          { dir: path.join(CHAR_IMG_DIR, 'icons'), webDir: `${CHAR_WEB}/icons`, stem: id, maxDim: CHAR_ICON_DIM },
        ],
        { force: !!prevSources.characters?.[id] && prevSources.characters[id] !== key },
      );
      item.image = full?.src || '';
      item.icon = icon?.src || '';
    }
    item.notionId = r.id.replace(/-/g, '').slice(-12);
    item.notionUrl = `${origin}/${r.id.replace(/-/g, '')}`;
    charNameByNotionId.set(r.id, name);
    characters.push(item);
  }
  const charNames = new Set(characters.map((c) => c.name));

  /* --- ユニットの書き出し用データ --- */
  const memberOrder = new Map(characters.map((c, i) => [c.name, i]));
  const unitItems = [];
  const associates = [];
  for (const { r, no } of unitRows) {
    const p = r.properties || {};
    const name = propText(p, 'title');
    const id = unitIdOf.get(r.id);
    const members = propRelationIds(p, uk('所属メンバー'))
      .map((cid) => charNameByNotionId.get(cid) || '')
      .filter(Boolean)
      .sort((a, b) => (memberOrder.get(a) ?? 0) - (memberOrder.get(b) ?? 0));
    const fromChars = characters.filter((c) => c.units.includes(name)).map((c) => c.name);
    const notIn = members.filter((m) => !fromChars.includes(m));
    if (notIn.length) warn(`ユニット所属の不一致: ${name} (ユニット側のみ: ${notIn.join('/')})`);
    const extra = fromChars.filter((m) => !members.includes(m));
    if (extra.length) associates.push(`${name}: ${extra.join('/')}`);
    const file = propFile(p, uk('サムネイル'));
    let image = '';
    if (file) {
      const key = attachmentKey(file.url);
      imageSources.units[id] = key;
      const [full] = await images.save(
        file.url,
        r.id,
        [{ dir: UNIT_IMG_DIR, webDir: UNIT_WEB, stem: id, maxDim: UNIT_IMAGE_DIM }],
        { force: !!prevSources.units?.[id] && prevSources.units[id] !== key },
      );
      image = full?.src || '';
    }
    unitItems.push({
      id,
      no,
      name,
      reading: propText(p, uk('よみがな')),
      catchCopy: propRich(p, uk('キャッチコピー')),
      color: unitColors.get(norm(name)) || 'default',
      members,
      image,
      notionId: r.id.replace(/-/g, '').slice(-12),
      notionUrl: `${origin}/${r.id.replace(/-/g, '')}`,
    });
  }
  for (const c of characters) for (const u of c.units) if (!unitItems.some((x) => x.name === u)) warn(`未知のユニット名: ${c.name} -> ${u}`);

  /* --- 画像の掃除 (Notion から消えたキャラ/ユニットの画像) --- */
  if (OPT.images) {
    const keepChar = new Set(characters.map((c) => `${c.id}.webp`));
    const removed =
      (await prune(CHAR_IMG_DIR, keepChar)) +
      (await prune(path.join(CHAR_IMG_DIR, 'icons'), keepChar)) +
      (await prune(UNIT_IMG_DIR, new Set(unitItems.map((u) => `${u.id}.webp`))));
    if (removed) console.log(`不要になった画像を ${removed} 枚削除しました`);
  }

  /* --- メタ情報 (列の扱い一覧・件数・空率) --- */
  const filledOf = (rows, key) => rows.filter((r) => !isEmptyProp(r.properties?.[key])).length;
  const usedAsChar = {
    ...Object.fromEntries(Object.entries(CHAR_TEXT).map(([k, v]) => [k, ['migrated', v, '']])),
    ...Object.fromEntries(Object.entries(CHAR_NUMBER).map(([k, v]) => [k, ['migrated', v, '']])),
    ...Object.fromEntries(Object.entries(CHAR_CHECKBOX).map(([k, v]) => [k, ['migrated', v, '']])),
    ...CHAR_OTHER,
  };
  const describeProps = (schema, rows, table, derivedFilled) =>
    Object.entries(schema).map(([key, s]) => {
      const [status, field, note] = table[s.name] ||
        (key === 'title' ? table['名前'] : null) || ['unmapped', '-', '未分類の列 (インポートスクリプトに扱いを追加してください)'];
      if (status === 'unmapped') warn(`未分類の列: ${s.name}`);
      const stored = !['formula', 'rollup'].includes(s.type);
      return {
        name: key === 'title' ? s.name || '名前' : s.name,
        type: s.type,
        status,
        field,
        note,
        filled: stored ? filledOf(rows, key) : (derivedFilled[s.name] ?? null),
        total: rows.length,
      };
    });
  const derivedCharFilled = {
    一人称: characters.filter((c) => c.firstPerson).length,
    Pの呼び方: characters.filter((c) => c.producerCallName).length,
    ユニットNo: characters.filter((c) => c.units.length).length,
  };

  const meta = {
    source: {
      characters: { url: OPT.charactersUrl, pageId: chars.pageId, viewId: chars.viewId, collectionId: chars.collectionId },
      units: { url: OPT.unitsUrl, pageId: units.pageId, viewId: units.viewId, collectionId: units.collectionId },
    },
    characters: {
      title: plainText(chars.collection.name).trim(),
      description: plainText(chars.collection.description).trim(),
      properties: describeProps(cS, chars.rows, usedAsChar, derivedCharFilled),
    },
    units: {
      title: plainText(units.collection.name).trim(),
      description: plainText(units.collection.description).trim(),
      properties: describeProps(uS, units.rows, UNIT_OTHER, {}),
    },
    fetchedAt: new Date().toISOString(),
    counts: { characters: characters.length, units: unitItems.length, queriedCharacters: chars.rows.length, queriedUnits: units.rows.length },
    skippedRows: skipped,
    unitAssociates: associates,
    attributes: attributeOptions,
    imageSources,
  };

  const prevCharacters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
  const officialByName = new Map();
  for (const prev of prevCharacters) {
    const url = String(prev?.officialUrl || '').trim();
    if (/^https?:\/\//.test(url)) officialByName.set(norm(prev.name).replace(/[\s\u3000]+/g, ''), url);
  }
  for (const character of characters) {
    const url = officialByName.get(norm(character.name).replace(/[\s\u3000]+/g, ''));
    if (url) character.officialUrl = url;
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  const write = (file, data) => fs.writeFile(path.join(DATA_DIR, file), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  const thumbs = applyThumbnails(characters);
  if (thumbs.missing.length) console.warn(`サムネイル画像が無いキャラクター: ${thumbs.missing.join('、')}`);
  await write('characters.json', characters);
  await writeThumbnailMap(characters);
  await write('units.json', unitItems);
  await write('characters.meta.json', meta);

  const mb = (x) => (x / 1024 / 1024).toFixed(2);
  console.log('\n--- 完了 ---');
  if (associates.length) console.log('ユニットのメンバー外の所属 (マスコット等):', associates);
  console.log(`キャラクター: ${characters.length} 件 (除外: ${skipped.join(', ') || 'なし'}) / ユニット: ${unitItems.length} 件`);
  console.log(
    `画像: 新規取得 ${images.stats.fetched} 枚 (${mb(images.stats.origBytes)} MB -> ${mb(images.stats.savedBytes)} MB) / 保存済みを再利用 ${images.stats.reused} 枚 / 失敗 ${images.stats.failed.length} 枚`,
  );
  if (images.stats.failed.length) console.log('取得失敗の画像:', images.stats.failed);
  if (warnings.length) console.log('警告:', warnings);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
