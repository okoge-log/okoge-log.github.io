/**
 * Web アプリ エンドポイント (読み取り専用 JSON API)
 *
 * クエリパラメータ:
 *   ?type=calltable   (既定) { caller, target, callName, firstPerson?, note? }[]
 *   ?type=bundle      { items, characters, masters, warnings }
 *   ?type=characters  キャラクター一覧[]
 *   ?type=masters     { brands, units }
 *   ?type=database    データベースページ用アイテム[] (`データベース` シートがある場合)
 *   ?includeSelf=1    呼ぶ側 === 呼ばれる側（一人称行）も entries に含める
 *   ?refresh=1        CacheService のキャッシュを無視して再取得
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const type = String(params.type || params.mode || 'calltable').trim().toLowerCase();
  const forceRefresh = params.refresh === '1' || params.force === '1';
  const includeSelf = params.includeSelf === '1';

  try {
    let payload;
    switch (type) {
      case 'calltable':
        payload = getCallTableEntries({ forceRefresh: forceRefresh, includeSelf: includeSelf });
        break;
      case 'bundle':
        payload = getCallTableBundle({ forceRefresh: forceRefresh, includeSelf: includeSelf });
        break;
      case 'characters':
        payload = getCharacters(forceRefresh);
        break;
      case 'masters':
        payload = getMasters(forceRefresh);
        break;
      case 'database':
        payload = getDatabaseItems(forceRefresh);
        break;
      default:
        return jsonResponse_({ error: true, message: '未対応の type パラメータです: ' + type });
    }
    return jsonResponse_(payload);
  } catch (err) {
    return jsonResponse_({
      error: true,
      message: err && err.message ? err.message : String(err)
    });
  }
}

function jsonResponse_(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * スプレッドシートを開いたときに管理メニューを追加する（コンテナバインド運用時）
 */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('呼称表管理')
      .addItem('呼称表検索を開く', 'openSearchDialog')
      .addItem('呼称レコード一括作成（Seed）を開く', 'openSeedDialog')
      .addItem('キャラクター選択確認を開く', 'openIndexDialog')
      .addSeparator()
      .addItem('APIキャッシュをクリア', 'clearAllCacheWithToast')
      .addItem('シート構成を検証', 'validateSheetsMenu')
      .addToUi();
  } catch (e) {
    // スタンドアロンスクリプト等、UIコンテキストが無い場合は無視
  }
}

function openSearchDialog() {
  const html = HtmlService.createHtmlOutputFromFile('searchui')
    .setWidth(1040)
    .setHeight(760);
  SpreadsheetApp.getUi().showModalDialog(html, '呼称表検索');
}

function openSeedDialog() {
  const html = HtmlService.createHtmlOutputFromFile('seedui')
    .setWidth(640)
    .setHeight(760);
  SpreadsheetApp.getUi().showModalDialog(html, '呼称レコードの作成');
}

function openIndexDialog() {
  const html = HtmlService.createHtmlOutputFromFile('index')
    .setWidth(560)
    .setHeight(620);
  SpreadsheetApp.getUi().showModalDialog(html, 'キャラクター選択確認');
}

function clearAllCacheWithToast() {
  clearAllCache();
  try {
    SpreadsheetApp.getActiveSpreadsheet().toast('API キャッシュをクリアしました', '呼称表管理', 3);
  } catch (e) {}
}

function validateSheetsMenu() {
  const bundle = getCallTableBundle({ forceRefresh: true });
  const lines = [
    'ブランド: ' + bundle.masters.brands.length + '件',
    'ユニット: ' + bundle.masters.units.length + '件',
    'キャラクター: ' + bundle.characters.length + '件',
    '呼称エントリ: ' + bundle.items.length + '件'
  ];
  if (bundle.warnings && bundle.warnings.length) {
    lines.push('', '【注意】', bundle.warnings.join('\n'));
  }
  try {
    SpreadsheetApp.getUi().alert('シート構成チェック OK', lines.join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
  } catch (e) {
    Logger.log(lines.join('\n'));
  }
}
