const TITLE_SEP = ' → '; // レコード名の区切り(呼ぶ側 → 呼ばれる側)

// エディタから直接実行する場合の設定サンプル(スプレッドシート内メニューから開く場合は不要)
const SEED_CONFIG = {
  speaker: 'キャラ名',
  brands: ['ブランドA'], // ブランド名 または ブランドID
  brandMatch: 'any',    // 'any' = いずれか / 'all' = すべて
  targetType: ['アイドル'],
  includeSelf: true,
  text: '',
  selfText: ''
};

function previewHonorificSeed() {
  return seedHonorifics_(editorCfg_(), true);
}

function runHonorificSeed() {
  return seedHonorifics_(editorCfg_(), false);
}

function editorCfg_() {
  const masters = getMasters(false);
  const ids = [].concat(SEED_CONFIG.brands || []).map(token => {
    const b = masters.brands.find(x => x.id === token || x.name === token);
    if (!b) throw new Error('ブランドシートに存在しないブランド: ' + token);
    return b.id;
  });
  return Object.assign({}, SEED_CONFIG, { brands: ids });
}

// ---- 画面(seedui.html)から呼ばれる関数 ----
function getSeedOptions() {
  const chars = getCharacters(true);
  const masters = getMasters(true);
  const uniq = arr => [...new Set(arr)].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja'));
  return {
    chars: chars.map(c => ({ id: c.id, name: c.name, brandIds: c.brandIds })),
    brands: masters.brands.map(b => ({ id: b.id, name: b.name })),
    types: uniq(chars.map(c => c.type))
  };
}

function previewSeed(cfg) {
  return dispatchSeed_(cfg, true);
}

function runSeed(cfg) {
  return dispatchSeed_(cfg, false);
}

function dispatchSeed_(cfg, dryRun) {
  return cfg.mode === 'pair' ? pairHonorifics_(cfg, dryRun) : seedHonorifics_(cfg, dryRun);
}

// 呼称テキストの整形(前後の空白を除去。空欄・未指定は空文字)
function cleanSeedText_(s) {
  return String(s === null || s === undefined ? '' : s).trim();
}

// pairs = [{ main: キャラ, target: キャラ, text: 呼称(任意) }, ...] を呼称データシートへ追記する(重複はスキップ)
function createRecords_(pairs, label, dryRun, extra) {
  const seen = new Set();
  pairs = pairs.filter(p => {
    const k = p.main.id + '|' + p.target.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  pairs.forEach(p => {
    p.text = cleanSeedText_(p.text);
  });

  const chars = getCharacters(false);
  const charLookup = buildLookupMap_(chars);
  const addrSheetName = getSheetName_('ADDRESSING');
  const table = readSheetTable_(addrSheetName, true);

  const ADDR_COLS = COLUMN_MAP.ADDRESSING;
  const mainColName = findColumnName_(table, ADDR_COLS.MAIN);
  const targetColName = findColumnName_(table, ADDR_COLS.TARGET);
  const textColName = findColumnName_(table, ADDR_COLS.TEXT);
  const titleColName = findColumnName_(table, ADDR_COLS.TITLE);
  const groupColName = findColumnName_(table, ADDR_COLS.GROUP);

  if (!mainColName || !targetColName || !textColName) {
    throw new Error('呼称データシートに必須列（呼ぶ側 / 呼ばれる側 / 呼び方）が見つかりません');
  }

  // 既存レコードとの重複チェック(呼ぶ側|呼ばれる側。グループ呼称は除外し、既存行は上書きしない)
  const existing = new Set();
  table.rows.forEach(row => {
    if (groupColName && cellStr_(row.byName[groupColName])) return;
    const mains = splitMulti_(row.byName[mainColName]).map(t => charLookup.get(t) || t);
    const targets = splitMulti_(row.byName[targetColName]).map(t => charLookup.get(t) || t);
    mains.forEach(m => {
      targets.forEach(t => existing.add(m + '|' + t));
    });
  });

  const todo = pairs.filter(p => !existing.has(p.main.id + '|' + p.target.id));

  const summary = Object.assign(
    {
      label: label,
      total: pairs.length,
      existing: pairs.length - todo.length,
      newCount: todo.length,
      names: todo.map(
        p =>
          p.main.name +
          TITLE_SEP +
          p.target.name +
          (p.main.id === p.target.id ? '(本人・一人称)' : '') +
          (p.text ? '  呼称:「' + p.text + '」' : '')
      ),
      created: 0,
      remaining: 0
    },
    extra || {}
  );
  Logger.log(JSON.stringify(summary));
  if (dryRun || !todo.length) return summary;

  const sheet = getSheetRequired_(addrSheetName);
  const width = Math.max(table.headers.length, 1);
  const rowsToAppend = todo.map(p => {
    const rowArr = new Array(width).fill('');
    if (titleColName) {
      rowArr[table.headerIndex[titleColName]] = p.main.name + TITLE_SEP + p.target.name;
    }
    rowArr[table.headerIndex[mainColName]] = p.main.name;
    rowArr[table.headerIndex[targetColName]] = p.target.name;
    if (p.text) {
      rowArr[table.headerIndex[textColName]] = p.text;
    }
    return rowArr;
  });

  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rowsToAppend.length, width).setValues(rowsToAppend);
  clearAllCache();

  summary.created = rowsToAppend.length;
  summary.remaining = 0;
  return summary;
}

// ---- 条件で一括作成 ----
function seedHonorifics_(cfg, dryRun) {
  const brandIds = [].concat(cfg.brands || []);
  const types = [].concat(cfg.targetType || []);
  if (!cfg.speaker) throw new Error('呼ぶ側のキャラクターを指定してください');
  if (!brandIds.length) throw new Error('ブランドを1つ以上指定してください');
  if (!types.length) throw new Error('タイプを1つ以上指定してください');

  const chars = getCharacters(false);
  const speaker = chars.find(c => c.name === cfg.speaker || c.id === cfg.speaker);
  if (!speaker) throw new Error('キャラクターが見つかりません: ' + cfg.speaker);

  const knownTypes = new Set(chars.map(c => c.type).filter(Boolean));
  const unknownTypes = types.filter(t => !knownTypes.has(t));
  if (unknownTypes.length) throw new Error('存在しないタイプ: ' + unknownTypes.join(', '));

  const matches = c => {
    if (!types.includes(c.type)) return false;
    return cfg.brandMatch === 'all'
      ? brandIds.every(b => c.brandIds.includes(b))
      : brandIds.some(b => c.brandIds.includes(b));
  };
  const targets = chars.filter(c => c.id !== speaker.id && matches(c));

  const selfIncluded = !!cfg.includeSelf && matches(speaker);
  const list = selfIncluded ? [speaker].concat(targets) : targets;

  const pairs = list.map(t => ({
    main: speaker,
    target: t,
    text: t.id === speaker.id ? cfg.selfText : cfg.text
  }));
  return createRecords_(pairs, '呼ぶ側: ' + speaker.name, dryRun, {
    selfSkipped: !!cfg.includeSelf && !selfIncluded
  });
}

// ---- ピンポイント指定(A → B 、オプションで B → A も) ----
function pairHonorifics_(cfg, dryRun) {
  if (!cfg.speaker || !cfg.target) {
    throw new Error('呼ぶ側と呼ばれる側の両方を指定してください');
  }

  const chars = getCharacters(false);
  const find = token => {
    const c = chars.find(x => x.name === token || x.id === token);
    if (!c) throw new Error('キャラクターが見つかりません: ' + token);
    return c;
  };
  const main = find(cfg.speaker);
  const target = find(cfg.target);

  const pairs = [{ main: main, target: target, text: cfg.text }];
  if (cfg.includeReverse) {
    pairs.push({ main: target, target: main, text: cfg.reverseText });
  }

  const label = main.name + (cfg.includeReverse ? ' ⇔ ' : ' → ') + target.name;
  return createRecords_(pairs, label, dryRun);
}
