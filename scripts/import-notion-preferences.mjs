/**
 * 好き＆苦手の個別行を公開 Notion から取り込む。
 *
 *   npm run import:preferences
 *
 * 正本は src/data/preferences.json。同じ id を src/data/manual-additions.json の
 * preferences に残している行は、取り込み後もその内容で上書きする。
 */
import path from 'node:path';
import { createNotionClient, propRelationIds, propRich, propText } from './lib/notion-public.mjs';
import { DATA_DIR, parseArgs, readJson, schemaKey, shortId, writeJson } from './lib/notion-import.mjs';
import { keepManual } from './lib/manual-records.mjs';

const OPT = parseArgs();
const SOURCE = OPT.option(
  '--url',
  'https://okoge-p.notion.site/18db0b837a5b8066a421f58db8c28d16?v=18db0b837a5b800b8574000c9d094f8c',
);

const CATEGORIES = ['好きな食べ物', '苦手な食べ物', '好きなもの・こと', '苦手なもの・こと'];

const client = createNotionClient(new URL(SOURCE).origin);
const db = await client.openDatabase(SOURCE);
const characters = await readJson(path.join(DATA_DIR, 'characters.json'), []);
const byNotion = new Map(characters.filter((row) => row.notionId).map((row) => [row.notionId, row]));

const nameKey = schemaKey(db.schema, '名前') || 'title';
const categoryKey = schemaKey(db.schema, 'カテゴリ');
const noteKey = schemaKey(db.schema, 'ソース、説明');
const statusKey = schemaKey(db.schema, '状態');
const characterKey = schemaKey(db.schema, 'キャラクター詳細');

const warnings = [];
const out = [];
db.rows.forEach((row, index) => {
  const props = row.properties || {};
  const name = propText(props, nameKey);
  const category = propText(props, categoryKey);
  const note = propRich(props, noteKey);
  const status = propText(props, statusKey);
  const relation = propRelationIds(props, characterKey)
    .map((id) => byNotion.get(shortId(id)))
    .filter(Boolean);
  if (!name) {
    warnings.push(`名前が空: ${shortId(row.id)}`);
    return;
  }
  if (!CATEGORIES.includes(category)) warnings.push(`未知のカテゴリ「${category}」: ${name}`);
  if (relation.length === 0) {
    warnings.push(`キャラクターを特定できない: ${name}`);
    return;
  }
  for (const character of relation) {
    out.push({
      id: relation.length === 1 ? shortId(row.id) : `${shortId(row.id)}-${character.id}`,
      characterId: character.id,
      character: character.name,
      category,
      name,
      note,
      ...(status ? { status } : {}),
      order: index,
    });
  }
});

out.sort(
  (a, b) =>
    a.character.localeCompare(b.character, 'ja') ||
    CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) ||
    a.order - b.order ||
    a.name.localeCompare(b.name, 'ja'),
);

await keepManual({ preferences: out });
await writeJson(path.join(DATA_DIR, 'preferences.json'), out, { pretty: true });
console.log(`好き＆苦手 ${out.length} 件`);
for (const warning of warnings) console.warn(`  ${warning}`);
