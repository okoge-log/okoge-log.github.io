import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const gasDir = path.join(rootDir, 'gas');

function createMockGasEnv(initialSheets, initialProps = {}) {
  const sheets = new Map();
  for (const [name, data] of Object.entries(initialSheets)) {
    sheets.set(
      name,
      data.map((row) => [...row]),
    );
  }

  const cacheStore = new Map();
  const scriptProps = new Map(Object.entries(initialProps));
  const logs = [];

  const makeSheet = (name) => ({
    getName: () => name,
    getDataRange: () => ({
      getValues: () => (sheets.get(name) || []).map((row) => [...row]),
    }),
    getLastRow: () => (sheets.get(name) || []).length,
    getRange: (startRow, startCol, numRows, numCols) => ({
      setValues: (values) => {
        const rows = sheets.get(name) || [];
        for (let r = 0; r < numRows; r++) {
          const targetIdx = startRow - 1 + r;
          while (rows.length <= targetIdx) rows.push([]);
          for (let c = 0; c < numCols; c++) {
            rows[targetIdx][startCol - 1 + c] = values[r][c];
          }
        }
        sheets.set(name, rows);
      },
    }),
  });

  const mockSpreadsheet = {
    getSheetByName: (name) => (sheets.has(name) ? makeSheet(name) : null),
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    RegExp,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (scriptProps.has(k) ? scriptProps.get(k) : null),
      }),
    },
    SpreadsheetApp: {
      openById: (id) => {
        if (id !== 'mock-spreadsheet-id') throw new Error(`Unknown spreadsheet id: ${id}`);
        return mockSpreadsheet;
      },
      getActiveSpreadsheet: () => mockSpreadsheet,
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => {
          if (String(v).length > 100 * 1024) throw new Error('Cache limit exceeded');
          cacheStore.set(k, String(v));
        },
        removeAll: (keys) => keys.forEach((k) => cacheStore.delete(k)),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (text) => {
        const out = {
          _text: text,
          _mime: 'TEXT',
          setMimeType(m) {
            this._mime = m;
            return this;
          },
          getContent() {
            return this._text;
          },
          getMimeType() {
            return this._mime;
          },
        };
        return out;
      },
    },
    Session: {
      getScriptTimeZone: () => 'Asia/Tokyo',
    },
    Utilities: {
      formatDate: (date) => {
        const d = new Date(date.getTime() + 9 * 60 * 60 * 1000);
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      },
    },
    Logger: {
      log: (msg) => logs.push(String(msg)),
    },
  };

  vm.createContext(sandbox);
  for (const file of ['Common.gs', 'Masters.gs', 'Characters.gs', 'Addressing.gs', 'Seed.gs', 'Code.gs']) {
    const code = fs.readFileSync(path.join(gasDir, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }

  return { sandbox, sheets, cacheStore, logs };
}

function createSampleSheets() {
  return {
    ブランド: [
      ['ID', 'ブランド名', 'No', 'カラーコード'],
      ['b2', 'ブランドB', 2, '#22aa88'],
      ['b1', 'ブランドA', 1, '#4a7fe0'],
    ],
    ユニット: [
      ['ID', 'ユニット名', 'ブランド', 'No', 'カラーコード'],
      ['u2', 'ユニット2', 'ブランドB', 1, '#ff9800'],
      ['u1', 'ユニット1', 'b1', 2, '#1e88e5'],
    ],
    キャラクター: [
      ['ID', 'キャラクター名', 'No', '年齢', 'キャラクタータイプ', 'ブランド', 'ユニット', 'サムネイル', '一人称'],
      ['c3', 'ソラ', 3, '18歳', '先輩', 'ブランドB', 'ユニット2', 'db/sora.png', '僕'],
      ['c1', 'ユウ', 1, 16, 'アイドル', 'ブランドA', 'ユニット1', 'https://example.com/yuu.png', ''],
      ['c2', 'ミオ', 2, 16, 'アイドル', 'ブランドA、ブランドB', 'u1, ユニット2', '', '私'],
    ],
    呼称データ: [
      ['レコード名', '呼ぶ側', '呼ばれる側', '呼び方', '優先度', '備考・ソース', '対象グループ名'],
      ['ユウ → ユウ', 'ユウ', 'ユウ', '俺', 1, '', ''],
      ['ユウ → ミオ(1)', 'ユウ', 'ミオ', 'ミオ', 1, '幼なじみ', ''],
      ['ユウ → ミオ(1重)', 'c1', 'c2', 'ミオ', 2, '呼び捨て', ''],
      ['ユウ → ミオ(2)', 'ユウ', 'ミオ', 'ミオさん', 5, '真面目な場面', ''],
      ['未入力スキップ', 'ミオ', 'ソラ', '', 1, '未入力は除外される', ''],
      ['ミオ → ユウ', 'ミオ', 'ユウ', 'ユウくん', 1, '', ''],
      ['グループ', 'ユウ', 'ミオ、ソラ', '先輩組', 1, 'ライブMC', '先輩チーム'],
    ],
    データベース: [
      ['ID', 'タイトル', 'カテゴリ', 'タグ', '画像URL', '説明', '更新日', '関連ブログスラッグ'],
      ['item_001', '春のスケッチ', 'イラスト', '春、ラフ', 'db/item_001.png', 'サンプル', new Date('2026-11-28T00:00:00Z'), 'welcome'],
    ],
  };
}

test('doGet default returns CallEntry[] sorted with firstPerson, merged notes, and groups', () => {
  const { sandbox } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });
  const res = sandbox.doGet({ parameter: {} });
  assert.equal(res.getMimeType(), 'JSON');
  const data = JSON.parse(res.getContent());

  assert.ok(Array.isArray(data));
  // ユウ->ミオ(「ミオ」「ミオさん」の2件)、ミオ->ユウ(1件)、ユウ->先輩チーム(1件) = 計4件
  assert.equal(data.length, 4);

  assert.deepEqual(data[0], {
    caller: 'ユウ',
    target: 'ミオ',
    callName: 'ミオ',
    firstPerson: '俺',
    note: '幼なじみ\n呼び捨て',
  });
  assert.deepEqual(data[1], {
    caller: 'ユウ',
    target: 'ミオ',
    callName: 'ミオさん',
    firstPerson: '俺',
    note: '真面目な場面',
  });
  assert.deepEqual(data[2], {
    caller: 'ミオ',
    target: 'ユウ',
    callName: 'ユウくん',
    firstPerson: '私',
  });
  assert.deepEqual(data[3], {
    caller: 'ユウ',
    target: '先輩チーム',
    callName: '先輩組',
    firstPerson: '俺',
    note: 'ライブMC\n対象: ミオ、ソラ',
  });
});

test('doGet includeSelf=1 includes self-addressing row', () => {
  const { sandbox } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });
  const res = sandbox.doGet({ parameter: { includeSelf: '1' } });
  const data = JSON.parse(res.getContent());
  const selfRow = data.find((d) => d.caller === 'ユウ' && d.target === 'ユウ');
  assert.ok(selfRow);
  assert.equal(selfRow.callName, '俺');
  assert.equal(selfRow.firstPerson, '俺');
});

test('doGet supports bundle, characters, masters, database, and error handling', () => {
  const { sandbox } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });

  const bundle = JSON.parse(sandbox.doGet({ parameter: { type: 'bundle' } }).getContent());
  assert.equal(bundle.items.length, 4);
  assert.equal(bundle.characters.length, 3);
  assert.deepEqual(
    bundle.characters.map((c) => c.name),
    ['ユウ', 'ミオ', 'ソラ'],
  );
  assert.equal(bundle.characters[2].age, 18);
  assert.deepEqual(bundle.masters.brands.map((b) => b.name), ['ブランドA', 'ブランドB']);

  const db = JSON.parse(sandbox.doGet({ parameter: { type: 'database' } }).getContent());
  assert.deepEqual(db, [
    {
      id: 'item_001',
      title: '春のスケッチ',
      category: 'イラスト',
      tags: ['春', 'ラフ'],
      publicImageUrl: 'db/item_001.png',
      summary: 'サンプル',
      updatedAt: '2026-11-28',
      relatedBlogSlug: 'welcome',
    },
  ]);

  const unknownType = JSON.parse(sandbox.doGet({ parameter: { type: 'unknown' } }).getContent());
  assert.equal(unknownType.error, true);
});

test('CacheService caches results and refresh=1 bypasses cache', () => {
  const { sandbox, sheets } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });

  const first = JSON.parse(sandbox.doGet({ parameter: {} }).getContent());
  assert.equal(first.length, 4);

  // シートに行を追加してもキャッシュが効いている間は4件のまま
  sheets.get('呼称データ').push(['ソラ → ユウ', 'ソラ', 'ユウ', 'ユウくん', 1, '', '']);
  const cached = JSON.parse(sandbox.doGet({ parameter: {} }).getContent());
  assert.equal(cached.length, 4);

  // refresh=1 で最新5件になる
  const refreshed = JSON.parse(sandbox.doGet({ parameter: { refresh: '1' } }).getContent());
  assert.equal(refreshed.length, 5);
  assert.equal(refreshed.find((x) => x.caller === 'ソラ').callName, 'ユウくん');
});

test('Seed previewSeed and runSeed append only missing rows and clear cache', () => {
  const { sandbox } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });

  // 先にキャッシュを温める
  const before = JSON.parse(sandbox.doGet({ parameter: {} }).getContent());
  assert.equal(before.length, 4);

  const preview = sandbox.previewSeed({
    mode: 'bulk',
    speaker: 'ユウ',
    brands: ['b1'],
    brandMatch: 'any',
    targetType: ['アイドル'],
    includeSelf: true,
    text: 'さん付け',
    selfText: '僕',
  });
  // ユウ->ユウ と ユウ->ミオ は既存のため、新規は 0 件
  assert.equal(preview.total, 2);
  assert.equal(preview.existing, 2);
  assert.equal(preview.newCount, 0);

  // ピンポイント追加: ソラ -> ミオ (新規) & ミオ -> ソラ (呼び方空欄の既存行ありのためスキップ)
  const pairRun = sandbox.runSeed({
    mode: 'pair',
    speaker: 'ソラ',
    target: 'ミオ',
    includeReverse: true,
    text: 'ミオちゃん',
    reverseText: 'ソラ先輩',
  });
  assert.equal(pairRun.total, 2);
  assert.equal(pairRun.existing, 1);
  assert.equal(pairRun.created, 1);

  // キャッシュがクリアされ、doGet に即反映される
  const after = JSON.parse(sandbox.doGet({ parameter: {} }).getContent());
  assert.equal(after.length, 5);
  assert.equal(after.find((x) => x.caller === 'ソラ' && x.target === 'ミオ').callName, 'ミオちゃん');
});

test('GAS output matches Astro normalizeCallTable / normalizeCallTableBundle / normalizeDatabase', async () => {
  const { sandbox } = createMockGasEnv(createSampleSheets(), { SPREADSHEET_ID: 'mock-spreadsheet-id' });
  const normalize = await import(path.join(rootDir, 'src/lib/normalize.ts'));

  const callEntriesRaw = JSON.parse(sandbox.doGet({ parameter: {} }).getContent());
  const normalizedEntries = normalize.normalizeCallTable(callEntriesRaw);
  assert.equal(normalizedEntries.length, 4);

  const bundleRaw = JSON.parse(sandbox.doGet({ parameter: { type: 'bundle' } }).getContent());
  const normalizedBundle = normalize.normalizeCallTableBundle(bundleRaw);
  assert.equal(normalizedBundle.items.length, 4);
  assert.equal(normalizedBundle.characters?.length, 3);
  assert.equal(normalizedBundle.masters?.brands.length, 2);

  const dbRaw = JSON.parse(sandbox.doGet({ parameter: { type: 'database' } }).getContent());
  const normalizedDb = normalize.normalizeDatabase(dbRaw);
  assert.equal(normalizedDb.length, 1);
  assert.equal(normalizedDb[0].id, 'item_001');
});
