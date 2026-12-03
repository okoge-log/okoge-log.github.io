#!/usr/bin/env node
/**
 * 歌詞 (個人用) を src/data/private/lyrics.json ({ 楽曲ID: 歌詞 }) に取り込む。
 *
 *   npm run import:lyrics -- --file <歌詞.json | 歌詞.csv | 歌詞の .txt を入れたフォルダ> [--dry-run]
 *
 * - 出力先は .gitignore 対象 (src/data/private/)。**歌詞はリポジトリにも公開サイトにも入りません**。
 *   個人用ビルド (PUBLIC_R2_PRIVATE_BASE_URL を設定) の楽曲詳細ページにだけ表示されます。
 * - 入力形式 (どれでも可):
 *     JSON   : { "<楽曲ID または 曲名>": "歌詞…" }  または  [{ "id"|"name"|"曲名": …, "lyrics"|"歌詞": … }]
 *     CSV    : 見出し行に 楽曲ID/id と 曲名/name/名前 のどちらか、歌詞/lyrics を含む (Notion の楽曲まとめDBの CSV 書き出しなど)
 *     フォルダ: <楽曲ID>.txt または <曲名>.txt (サブフォルダも走査)
 * - 突き合わせ: ID → 曲名 (NFKC・記号・空白を無視した一致)。同名曲が複数ある場合は決められないのでレポートに出し、ID で指定してください。
 * - 既存の lyrics.json にはマージします (--replace で置き換え)。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, parseArgs, readJson } from './lib/notion-import.mjs';
import { parseCsv } from './lib/csv.mjs';
import { normKey } from './lib/local-images.mjs';

const { option, flag } = parseArgs();
const file = option('--file', '');
const dryRun = flag('--dry-run');
const replace = flag('--replace');
const OUT = path.join(DATA_DIR, 'private', 'lyrics.json');

async function readEntries(src) {
  const stat = await fs.stat(src);
  if (stat.isDirectory()) {
    const out = [];
    const walk = async (dir) => {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.name.toLowerCase().endsWith('.txt')) out.push({ key: path.basename(e.name, path.extname(e.name)), text: await fs.readFile(p, 'utf8') });
      }
    };
    await walk(src);
    return out;
  }
  const raw = await fs.readFile(src, 'utf8');
  if (src.toLowerCase().endsWith('.csv')) {
    const rows = parseCsv(raw);
    const pick = (r, names) => names.map((n) => r[n]).find((v) => v !== undefined && v !== '');
    return rows.map((r) => ({
      key: pick(r, ['楽曲ID', 'id', 'ID']) || pick(r, ['曲名', 'name', '名前', 'タイトル']) || '',
      text: pick(r, ['歌詞', 'lyrics', 'Lyrics']) || '',
    }));
  }
  const json = JSON.parse(raw);
  if (Array.isArray(json)) return json.map((r) => ({ key: r.id || r.name || r['曲名'] || r['名前'] || '', text: r.lyrics || r['歌詞'] || '' }));
  return Object.entries(json).map(([key, text]) => ({ key, text: String(text) }));
}

async function main() {
  if (!file) {
    console.error('使い方: npm run import:lyrics -- --file <歌詞.json|歌詞.csv|フォルダ> [--dry-run] [--replace]');
    process.exit(1);
  }
  const songs = await readJson(path.join(DATA_DIR, 'songs.json'), []);
  if (!songs.length) throw new Error('楽曲データがありません (先に npm run import:music)');
  const byId = new Map(songs.map((s) => [s.id, s]));
  const byName = new Map();
  for (const s of songs) byName.set(normKey(s.name), [...(byName.get(normKey(s.name)) ?? []), s]);

  const entries = (await readEntries(file)).filter((e) => e.key && e.text.trim());
  const lyrics = replace ? {} : await readJson(OUT, {});
  const report = { matched: 0, unmatched: [], ambiguous: [] };
  for (const e of entries) {
    const key = e.key.trim();
    let song = byId.get(key);
    if (!song) {
      const hit = byName.get(normKey(key)) ?? [];
      if (hit.length === 1) song = hit[0];
      else if (hit.length > 1) {
        report.ambiguous.push({ key, ids: hit.map((s) => s.id) });
        continue;
      }
    }
    if (!song) {
      report.unmatched.push(key);
      continue;
    }
    lyrics[song.id] = e.text.replace(/\r\n/g, '\n').trim();
    report.matched++;
  }
  console.log(`入力 ${entries.length} 件 → 突き合わせ成功 ${report.matched} / 該当なし ${report.unmatched.length} / 同名で決められない ${report.ambiguous.length}`);
  for (const k of report.unmatched.slice(0, 15)) console.log(`  該当なし: ${k}`);
  for (const a of report.ambiguous.slice(0, 15)) console.log(`  同名: ${a.key} (ID: ${a.ids.join(', ')}) → ID で指定してください`);
  if (dryRun) return console.log('(dry-run: 書き込みなし)');
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, `${JSON.stringify(lyrics)}\n`);
  console.log(`書き込み: ${OUT} (${Object.keys(lyrics).length} 曲。.gitignore 対象。歌詞本文はこのコマンドの出力にも出しません)`);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
