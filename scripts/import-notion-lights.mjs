#!/usr/bin/env node
/**
 * 公開 Notion データベース「SideM公式ライト・必要電池リスト」を取得し、静的データとして書き出す。
 * トークン不要・公開ページ専用 (共通処理は scripts/lib/)。
 *
 * 出力:
 *   src/data/lights.json          ライト (1行 = 1種類のライト)
 *   src/data/lights.meta.json     列の扱い・件数・画像の集計
 *   docs/manifests/lights.public.json   公開用 R2 へアップロードする画像の一覧 (キーのみ)
 *   image-out/                    (.gitignore) 画像実体・マニフェスト
 *
 * 使い方:
 *   node scripts/import-notion-lights.mjs                 メタデータのみ (画像のパスは計算するがダウンロードしない)
 *   node scripts/import-notion-lights.mjs --images all    画像をダウンロード・WebP化 → image-out/public/lights/ (npm run images:lights)
 *   node scripts/import-notion-lights.mjs --images-only   データJSONは更新せず画像だけ処理する
 *
 * 方針:
 *   - 数式列 (必要電池・略称（表記用）) は取り込まず、素の列 (電池・必要数・ドライバー) から表示側で組み立てる。
 *   - 電池は { type, count } の配列 (batteries) で保持する。将来「ライトを選ぶと必要な電池が分かる」機能で集計できる構造。
 *   - 画像は「画像」ファイル列。ライトのイラストなので公開用 (public) として扱い、R2 の相対パスは lights/<添付ファイルUUID>.webp。
 *   - リレーション列は無い (関連イベント・関連初出はテキスト/日付)。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  attachmentKey,
  createImageSaver,
  createNotionClient,
  plainText,
  propChecked,
  propDate,
  propFile,
  propMulti,
  propNumber,
  propText,
} from './lib/notion-public.mjs';
import { DATA_DIR, compact, describeProperties, parseArgs, shortId, writeJson } from './lib/notion-import.mjs';
import { keepManual } from './lib/manual-records.mjs';
import { IMAGE_OUT_DIR, writeImageOutputs } from './lib/page-images.mjs';

const { option, flag } = parseArgs();
const OPT = {
  url: option('--url', 'https://okoge-p.notion.site/190b0b837a5b80e6a748cac943fd5fa9?v=1b1b0b837a5b8025b8e8000ca0f1d6db'),
  images: option('--images', 'none'),
  imagesOnly: flag('--images-only'),
};

const MAP = {
  名前: { status: 'migrated', field: 'name', note: 'タイトル列 (公式名称)' },
  略称: { status: 'migrated', field: 'shortName', note: '一覧用の短い名前 (改行を含むものがある)' },
  ライト種別: { status: 'migrated', field: 'kinds', note: 'multi_select (コンサートライト / リングライト / バングルライト / マルチカラーライト)' },
  カラータイプ: { status: 'migrated', field: 'colorType', note: 'select (単色 / マルチカラー)' },
  タイプ: { status: 'migrated', field: 'type', note: 'select (ユニット / 個人 / その他)' },
  電池: { status: 'migrated', field: 'batteries[].type', note: 'select (電池の型番: LR44 / CR2032 など)。必要電池の素の値' },
  必要数: { status: 'migrated', field: 'batteries[].count', note: '電池の必要個数。必要電池の素の値' },
  ドライバー: { status: 'migrated', field: 'needsDriver', note: 'checkbox (電池交換にドライバーが必要か)' },
  一覧表表示対象外: { status: 'migrated', field: 'hiddenInTable', note: 'checkbox。元DBの「電池別」「ライト別」ビューが Yes の行を除外しているため、一覧の既定表示に反映' },
  関連イベント: { status: 'migrated', field: 'event', note: 'テキスト (リレーションではない)。イベント名の素の値' },
  関連初出: { status: 'migrated', field: 'date', note: 'date。ライトの初出日 (イベント日)' },
  画像: { status: 'migrated', field: 'image', note: 'ファイル列。ライトのイラスト (公開用として R2 の相対パスを保持)' },
  必要電池: { status: 'ignored', field: '-', note: '数式。「電池 x 必要数個」+「※要ドライバー」を組み立てた表示値。素の列 (電池・必要数・ドライバー) から表示側で再現' },
  '略称（表記用）': { status: 'ignored', field: '-', note: '数式。略称の表示用整形 (添付CSVでは略称と全行同一)' },
};

const warnings = [];
const warn = (m) => {
  warnings.push(m);
  console.warn(`警告: ${m}`);
};

async function main() {
  const client = createNotionClient('https://okoge-p.notion.site');
  console.log(`コンサートライトDB: ${OPT.url}`);
  const db = await client.openDatabase(OPT.url);
  console.log(`  ${plainText(db.collection.name)} / 行数 ${db.rows.length}`);
  const k = (n) => {
    const key = Object.entries(db.schema).find(([, d]) => d.name === n)?.[0];
    if (!key) throw new Error(`列が見つかりません: ${n}`);
    return key;
  };

  const rows = db.rows.filter((r) => r.properties?.title);
  const out = rows.map((r) => {
    const p = r.properties;
    const type = propText(p, k('電池'));
    const count = propNumber(p, k('必要数'));
    const file = propFile(p, k('画像'));
    const imageKey = file ? attachmentKey(file.url) : '';
    const event = propText(p, k('関連イベント'));
    if (/^t\d/.test(event)) warn(`関連イベントの先頭に余分な文字がある可能性 (元データのまま保持): 「${event.slice(0, 30)}…」`);
    return {
      id: shortId(r.id),
      name: propText(p, 'title'),
      shortName: propText(p, k('略称')),
      kinds: propMulti(p, k('ライト種別')),
      colorType: propText(p, k('カラータイプ')),
      type: propText(p, k('タイプ')),
      batteries: type || count ? [{ type, count }] : [],
      needsDriver: propChecked(p, k('ドライバー')),
      hiddenInTable: propChecked(p, k('一覧表表示対象外')),
      event,
      date: propDate(p, k('関連初出'))?.start || '',
      image: imageKey ? `lights/${imageKey}.webp` : '',
      imageName: file?.name || '',
      _src: file ? { url: file.url, rowId: r.id, key: imageKey } : null,
    };
  });
  for (const row of out) if (row.batteries.some((b) => !b.type || !b.count)) warn(`電池の型番または必要数が空: ${row.name}`);

  const imageJobs = [...new Map(out.filter((r) => r._src).map((r) => [r._src.key, r._src])).values()];
  const saver = createImageSaver({ origin: db.origin, enabled: OPT.images === 'all', quality: 82 });
  const manifest = imageJobs.map((j) => ({ path: `lights/${j.key}.webp`, rowId: shortId(j.rowId), index: 1, bytes: null }));
  const savedByKey = new Map();
  if (OPT.images === 'all') {
    console.log(`画像 ${imageJobs.length} 枚を取得中…`);
    for (const [i, j] of imageJobs.entries()) {
      const [res] = await saver.save(j.url, j.rowId, [{ dir: path.join(IMAGE_OUT_DIR, 'public', 'lights'), webDir: 'lights', stem: j.key, maxDim: 900 }]);
      const entry = manifest[i];
      if (res?.src) {
        entry.path = res.src;
        savedByKey.set(j.key, res.src);
        const st = await fs.stat(path.join(IMAGE_OUT_DIR, 'public', res.src)).catch(() => null);
        entry.bytes = st?.size ?? null;
        entry.width = res.width;
        entry.height = res.height;
        const row = out.find((r) => r._src?.key === j.key);
        if (row) row.image = res.src;
      } else entry.failed = true;
    }
  }
  await writeImageOutputs({ db: 'lights', plan: { manifest: { public: manifest, private: [] }, privateImages: {} } });
  const imageStats = {
    mode: OPT.images,
    images: imageJobs.length,
    public: imageJobs.length,
    private: 0,
    fetched: saver.stats.fetched + saver.stats.reused,
    failed: saver.stats.failed.length,
    origBytes: saver.stats.origBytes,
    savedBytes: saver.stats.savedBytes,
  };

  const byBattery = {};
  for (const r of out) for (const b of r.batteries) byBattery[b.type] = (byBattery[b.type] || 0) + 1;
  const kinds = {};
  for (const r of out) for (const kd of r.kinds) kinds[kd] = (kinds[kd] || 0) + 1;

  const items = out.map(({ _src, ...r }) => r);
  const meta = {
    source: { url: OPT.url, pageId: db.pageId, viewId: db.viewId, collectionId: db.collectionId },
    fetchedAt: new Date().toISOString(),
    counts: {
      lights: items.length,
      hiddenInTable: items.filter((r) => r.hiddenInTable).length,
      withImage: items.filter((r) => r.image).length,
      withEvent: items.filter((r) => r.event).length,
      withDate: items.filter((r) => r.date).length,
      needsDriver: items.filter((r) => r.needsDriver).length,
      byBattery,
      byKind: kinds,
    },
    images: imageStats,
    lights: { title: plainText(db.collection.name), properties: describeProperties(db, MAP, warn) },
    warnings,
  };
  if (OPT.imagesOnly) {
    if (savedByKey.size) {
      const file = path.join(DATA_DIR, 'lights.json');
      const lights = JSON.parse(await fs.readFile(file, 'utf8'));
      let changed = 0;
      for (const light of lights) {
        const key = String(light.image ?? '').match(/^lights\/([0-9a-f-]{8,})\./i)?.[1];
        const saved = key && savedByKey.get(key);
        if (saved && light.image !== saved) {
          light.image = saved;
          changed++;
        }
      }
      if (changed) await writeJson(file, lights);
      console.log(`公開画像パスを更新: ${changed} 件`);
    }
    console.log(`\n画像のみ処理しました: ${JSON.stringify(imageStats)}`);
    return;
  }
  await keepManual({ lights: items });
  await writeJson(path.join(DATA_DIR, 'lights.json'), items.map(compact));
  await writeJson(path.join(DATA_DIR, 'lights.meta.json'), meta, { pretty: true });
  console.log(`\nライト ${items.length} 件 (一覧表表示対象外 ${meta.counts.hiddenInTable})`);
  console.log(`電池: ${JSON.stringify(byBattery)}`);
  console.log(`画像: ${JSON.stringify(imageStats)} / 警告 ${warnings.length} 件`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
