/**
 * 列の扱い一覧 (docs/databases.md と *.meta.json 用)。
 * mapping: { 列名: { status: 'migrated'|'derived'|'ignored', field, note } }。
 * mapping に無い列は、数式なら自動で「無視」、それ以外は warn して「未分類」にする。
 */
import { isEmptyProp } from './notion-public.mjs';

export function describeProperties(db, mapping, warn = () => {}) {
  const out = [];
  for (const [key, def] of Object.entries(db.schema)) {
    const m = mapping[def.name];
    let status;
    let field;
    let note;
    if (m) {
      ({ status, field, note } = m);
    } else if (def.type === 'formula') {
      status = 'ignored';
      field = '-';
      note = '数式 (表示用に整形された値。素のプロパティから表示側で整形する方針)';
    } else {
      status = 'unclassified';
      field = '-';
      note = '';
      warn(`未分類の列: ${def.name} (${def.type})`);
    }
    const filled = db.rows.filter((r) => !isEmptyProp(r.properties?.[key])).length;
    out.push({ name: def.name, type: def.type, status, field: field ?? '-', note: note ?? '', filled, total: db.rows.length });
  }
  for (const name of Object.keys(mapping)) {
    if (!Object.values(db.schema).some((s) => s.name === name)) warn(`列の定義にあるが DB に存在しない列: ${name}`);
  }
  return out;
}
