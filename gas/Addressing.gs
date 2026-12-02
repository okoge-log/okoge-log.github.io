const CALLTABLE_CACHE_KEY = 'calltable_entries_v1';
const DATABASE_CACHE_KEY = 'database_items_v1';

const ADDR_COLS = {
  TITLE: ['レコード名', 'タイトル', 'title'],
  MAIN: ['呼ぶ側', 'メインキャラクター', 'メインキャラクター詳細', 'caller', 'main'],
  TARGET: ['呼ばれる側', '対象キャラクター', '対象キャラクター詳細', 'target'],
  TEXT: ['呼び方', '呼称', 'callName', 'text'],
  PRIORITY: ['優先度', 'priority'],
  NOTE: ['備考・ソース', '備考', 'ソース', 'note'],
  GROUP: ['対象グループ名', 'グループ名', 'group']
};

const DB_ITEM_COLS = {
  ID: ['ID', 'id'],
  TITLE: ['タイトル', '件名', '名前', 'title'],
  CATEGORY: ['カテゴリ', '分類', 'category'],
  TAGS: ['タグ', 'tags'],
  IMAGE: ['画像URL', '画像パス', 'publicImageUrl', '画像'],
  SUMMARY: ['説明', '概要', 'summary', '備考'],
  UPDATED_AT: ['更新日', '日付', 'updatedAt'],
  BLOG_SLUG: ['関連ブログスラッグ', '関連ブログ', 'relatedBlogSlug']
};

/**
 * 呼称データシートを読み込み、正規化済みの内部構造を返す
 */
function loadAddressingDataset_(forceRefresh) {
  const masters = getMasters(!!forceRefresh);
  const characters = getCharacters(!!forceRefresh);

  const charById = new Map();
  const charOrder = new Map();
  const charLookup = new Map();
  characters.forEach((c, idx) => {
    charById.set(c.id, c);
    charOrder.set(c.id, idx);
    if (!charLookup.has(c.id)) charLookup.set(c.id, c.id);
    if (!charLookup.has(c.name)) charLookup.set(c.name, c.id);
  });

  const brandOrder = new Map(masters.brands.map((b, i) => [b.id, i]));
  const table = readSheetTable_(getSheetName_('ADDRESSING'), true);

  const warnings = [];
  if (!hasAnyColumn_(table, ADDR_COLS.MAIN)) {
    throw new Error('呼称データシートに「呼ぶ側」列が見つかりません。1行目のヘッダ名を確認してください。');
  }
  if (!hasAnyColumn_(table, ADDR_COLS.TARGET)) {
    throw new Error('呼称データシートに「呼ばれる側」列が見つかりません。1行目のヘッダ名を確認してください。');
  }
  if (!hasAnyColumn_(table, ADDR_COLS.TEXT)) {
    throw new Error('呼称データシートに「呼び方」列が見つかりません。1行目のヘッダ名を確認してください。');
  }
  if (!hasAnyColumn_(table, ADDR_COLS.PRIORITY)) {
    warnings.push('「優先度」列が見つからないため、優先度順の並べ替えは行っていません');
  }
  if (!hasAnyColumn_(table, ADDR_COLS.NOTE)) {
    warnings.push('「備考・ソース」列が見つからないため、備考は表示されません');
  }
  if (!hasAnyColumn_(table, ADDR_COLS.GROUP)) {
    warnings.push('「対象グループ名」列が見つからないため、グループ呼称は個別レコードとして扱われます');
  }

  const resolveCharId = token => charLookup.get(token) || token;
  const charNameOf = id => (charById.has(id) ? charById.get(id).name : id);

  // キャラ個別のレコード: 'mainId|targetId' -> [{ text, note, priority, i }]
  const dir = new Map();
  // グループレコード: key -> { main, group, members: [charId...], items: [...] }
  const gdir = new Map();

  table.rows.forEach((row, i) => {
    const text = pickFieldStr_(row, ADDR_COLS.TEXT);
    if (!text) return; // 呼び方が未入力のレコードは対象外

    const item = {
      text: text,
      note: pickFieldStr_(row, ADDR_COLS.NOTE),
      priority: cellNum_(pickFieldRaw_(row, ADDR_COLS.PRIORITY)),
      i: i
    };
    const group = pickFieldStr_(row, ADDR_COLS.GROUP);
    const mainIds = splitMulti_(pickFieldStr_(row, ADDR_COLS.MAIN)).map(resolveCharId);
    const targetIds = splitMulti_(pickFieldStr_(row, ADDR_COLS.TARGET)).map(resolveCharId);
    if (!mainIds.length) return;

    if (group) {
      const uniqueTargets = [];
      targetIds.forEach(t => {
        if (!uniqueTargets.includes(t)) uniqueTargets.push(t);
      });
      const memberKey = uniqueTargets.slice().sort().join(',');
      mainIds.forEach(m => {
        const k = m + '#' + group + '#' + memberKey;
        if (!gdir.has(k)) {
          gdir.set(k, { main: m, group: group, members: uniqueTargets.slice(), items: [] });
        }
        gdir.get(k).items.push(item);
      });
    } else {
      if (!targetIds.length) return;
      mainIds.forEach(m => {
        targetIds.forEach(t => {
          const k = m + '|' + t;
          if (!dir.has(k)) dir.set(k, []);
          dir.get(k).push(item);
        });
      });
    }
  });

  return {
    masters: masters,
    characters: characters,
    charById: charById,
    charOrder: charOrder,
    brandOrder: brandOrder,
    charNameOf: charNameOf,
    dir: dir,
    gdir: gdir,
    warnings: warnings
  };
}

/**
 * キャラごとに一人称文字列を解決する。
 * 優先順位: 呼称データシートの A -> A レコード（優先度順） > キャラクターシートの「一人称」列
 */
function buildFirstPersonMap_(ds) {
  const map = new Map();
  ds.characters.forEach(c => {
    const selfItems = collectTexts_(ds.dir.get(c.id + '|' + c.id));
    if (selfItems.length) {
      map.set(c.id, selfItems.map(x => x.text).join(' / '));
    } else if (c.firstPerson) {
      map.set(c.id, c.firstPerson);
    }
  });
  return map;
}

/**
 * Astro サイトの呼称表ページが読む `{ caller, target, callName, firstPerson?, note? }[]` を組み立てる
 */
function getCallTableEntries(options) {
  const opts = options || {};
  const forceRefresh = !!opts.forceRefresh;
  const includeSelf = !!opts.includeSelf;
  const cacheKey = CALLTABLE_CACHE_KEY + (includeSelf ? '_self' : '');

  const cached = getCacheJson_(cacheKey, forceRefresh);
  if (cached) return cached;

  const ds = loadAddressingDataset_(forceRefresh);
  const firstPersonMap = buildFirstPersonMap_(ds);

  const ord = id => (ds.charOrder.has(id) ? ds.charOrder.get(id) : 1e9);
  const brandRank = id => {
    const c = ds.charById.get(id);
    if (!c || !c.brandIds.length) return 1e9;
    let best = 1e9;
    c.brandIds.forEach(b => {
      if (ds.brandOrder.has(b) && ds.brandOrder.get(b) < best) best = ds.brandOrder.get(b);
    });
    return best;
  };

  // 個別ペアの行を収集
  const pairRows = [];
  ds.dir.forEach((items, key) => {
    const sep = key.indexOf('|');
    const mainId = key.slice(0, sep);
    const targetId = key.slice(sep + 1);
    if (!includeSelf && mainId === targetId) return;
    pairRows.push({
      isGroup: false,
      mainId: mainId,
      targetId: targetId,
      items: collectTexts_(items)
    });
  });

  // グループ行を収集
  const groupRows = [];
  ds.gdir.forEach(g => {
    const sortedMembers = g.members.slice().sort((a, b) => ord(a) - ord(b));
    const repId = sortedMembers.length ? sortedMembers[0] : '';
    groupRows.push({
      isGroup: true,
      mainId: g.main,
      targetId: repId,
      groupName: g.group,
      memberNames: sortedMembers.map(id => ds.charNameOf(id)),
      items: collectTexts_(g.items)
    });
  });

  const allRows = pairRows.concat(groupRows).sort((a, b) =>
    ((a.isGroup ? 1 : 0) - (b.isGroup ? 1 : 0)) ||
    (brandRank(a.mainId) - brandRank(b.mainId)) ||
    (ord(a.mainId) - ord(b.mainId)) ||
    ds.charNameOf(a.mainId).localeCompare(ds.charNameOf(b.mainId), 'ja') ||
    (brandRank(a.targetId) - brandRank(b.targetId)) ||
    (ord(a.targetId) - ord(b.targetId)) ||
    ((a.groupName || ds.charNameOf(a.targetId)).localeCompare(b.groupName || ds.charNameOf(b.targetId), 'ja'))
  );

  const entries = [];
  allRows.forEach(row => {
    const callerName = ds.charNameOf(row.mainId);
    const targetName = row.isGroup ? row.groupName : ds.charNameOf(row.targetId);
    const fp = firstPersonMap.get(row.mainId) || '';
    const memberSuffix = row.isGroup && row.memberNames.length
      ? '対象: ' + row.memberNames.join('、')
      : '';

    row.items.forEach(item => {
      const entry = {
        caller: callerName,
        target: targetName,
        callName: item.text
      };
      if (fp) entry.firstPerson = fp;

      const notes = [];
      if (item.note) notes.push(item.note);
      if (memberSuffix) notes.push(memberSuffix);
      if (notes.length) entry.note = notes.join('\n');

      entries.push(entry);
    });
  });

  putCacheJson_(cacheKey, entries, CACHE_SEC);
  return entries;
}

/**
 * 呼称表エントリ + キャラクター一覧 + マスター一覧をまとめたバンドルを返す（拡張表示向け）
 */
function getCallTableBundle(options) {
  const opts = options || {};
  const forceRefresh = !!opts.forceRefresh;
  const ds = loadAddressingDataset_(forceRefresh);
  const firstPersonMap = buildFirstPersonMap_(ds);

  const characters = ds.characters.map(c => Object.assign({}, c, {
    firstPerson: firstPersonMap.get(c.id) || c.firstPerson || ''
  }));

  return {
    items: getCallTableEntries(opts),
    characters: characters,
    masters: ds.masters,
    warnings: ds.warnings
  };
}

/**
 * 既存 searchui.html 互換の検索関数（スプレッドシート内ダイアログ向け）
 * cfg = { mainAll, mains: [キャラID...], targetAll, targets: [キャラID...] }
 */
function searchAddressing(cfg) {
  const mains = new Set([].concat((cfg && cfg.mains) || []));
  const targets = new Set([].concat((cfg && cfg.targets) || []));

  if (!cfg || (!cfg.mainAll && !mains.size)) {
    throw new Error('呼ぶ側は「全員」にするか、1人以上選択してください');
  }
  if (!cfg.targetAll && !targets.size) {
    throw new Error('呼ばれる側は「全員」にするか、1人以上選択してください');
  }

  const inMain = id => !!cfg.mainAll || mains.has(id);
  const inTarget = id => !!cfg.targetAll || targets.has(id);

  const ds = loadAddressingDataset_(false);
  const rows = [];

  const keys = new Set();
  ds.dir.forEach((_, k) => {
    const sep = k.indexOf('|');
    const m = k.slice(0, sep);
    const t = k.slice(sep + 1);
    if (inMain(m) && inTarget(t)) keys.add(m + '|' + t);
    if (inMain(t) && inTarget(m)) keys.add(t + '|' + m);
  });

  keys.forEach(k => {
    const sep = k.indexOf('|');
    const a = k.slice(0, sep);
    const b = k.slice(sep + 1);
    rows.push({
      main: a,
      target: b,
      group: null,
      call: collectTexts_(ds.dir.get(a + '|' + b)),
      called: a === b ? [] : collectTexts_(ds.dir.get(b + '|' + a))
    });
  });

  ds.gdir.forEach(g => {
    if (!inMain(g.main)) return;
    if (!cfg.targetAll && !g.members.some(id => targets.has(id))) return;
    rows.push({
      main: g.main,
      target: null,
      group: { name: g.group, members: g.members },
      call: collectTexts_(g.items),
      called: []
    });
  });

  return { rows: rows, warnings: ds.warnings };
}

/**
 * データベースページ用のアイテム一覧（`データベース` シートがある場合のみ返す）
 */
function getDatabaseItems(forceRefresh) {
  const cached = getCacheJson_(DATABASE_CACHE_KEY, forceRefresh);
  if (cached) return cached;

  const table = readSheetTable_(getSheetName_('DATABASE'), false);
  const items = [];
  table.rows.forEach(row => {
    const id = pickFieldStr_(row, DB_ITEM_COLS.ID);
    const title = pickFieldStr_(row, DB_ITEM_COLS.TITLE);
    if (!id || !title) return;
    const relatedBlogSlug = pickFieldStr_(row, DB_ITEM_COLS.BLOG_SLUG);
    const item = {
      id: id,
      title: title,
      category: pickFieldStr_(row, DB_ITEM_COLS.CATEGORY) || '未分類',
      tags: splitMulti_(pickFieldRaw_(row, DB_ITEM_COLS.TAGS)),
      publicImageUrl: pickFieldStr_(row, DB_ITEM_COLS.IMAGE),
      summary: pickFieldStr_(row, DB_ITEM_COLS.SUMMARY),
      updatedAt: pickFieldStr_(row, DB_ITEM_COLS.UPDATED_AT)
    };
    if (relatedBlogSlug) item.relatedBlogSlug = relatedBlogSlug;
    items.push(item);
  });

  putCacheJson_(DATABASE_CACHE_KEY, items, CACHE_SEC);
  return items;
}

// 優先度の低い数値順(未設定は最後)に並べ、同じ呼称は1つにまとめる(備考は統合)
function collectTexts_(list) {
  if (!list || !list.length) return [];
  const sorted = list.slice().sort((a, b) => {
    const pa = a.priority === null || a.priority === undefined ? Number.MAX_VALUE : a.priority;
    const pb = b.priority === null || b.priority === undefined ? Number.MAX_VALUE : b.priority;
    return (pa - pb) || (a.i - b.i);
  });
  const out = [];
  sorted.forEach(x => {
    const found = out.find(o => o.text === x.text);
    if (!found) {
      out.push({ text: x.text, note: x.note || '' });
    } else if (x.note && !found.note.split('\n').includes(x.note)) {
      found.note = found.note ? found.note + '\n' + x.note : x.note;
    }
  });
  return out;
}

function debugAddressingProps() {
  const table = readSheetTable_(getSheetName_('ADDRESSING'), true);
  Logger.log('呼称データシート列: ' + table.headers.join(', '));
  Logger.log('レコード数: ' + table.rows.length);
}

function debugCallTableApi() {
  const t0 = Date.now();
  const entries = getCallTableEntries({ forceRefresh: true });
  Logger.log('呼称表 API エントリ数: ' + entries.length + '件 / ' + (Date.now() - t0) + 'ms');
  if (entries.length) Logger.log('先頭サンプル: ' + JSON.stringify(entries[0]));
}
