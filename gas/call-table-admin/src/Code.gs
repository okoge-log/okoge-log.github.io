/**
 * 個人管理用「呼称表」GAS ウェブアプリ エントリポイント
 *
 * 【アクセス設定】
 *   呼称レコードの作成 (書き込み) 機能を持つため、必ず appsscript.json の
 *   webapp.access を "MYSELF" (自分のみ) に維持してください。
 *   公開サイト (/call-table/) には読み取り専用 API (scripts/gas/call-table.gs) を使用します。
 */

function doGet(e) {
  const page = String((e && e.parameter && e.parameter.page) || 'index').trim().toLowerCase();
  const map = {
    index: { file: 'index', title: '呼称表 管理メニュー' },
    search: { file: 'searchui', title: '呼称表 検索' },
    seed: { file: 'seedui', title: '呼称レコード作成' },
    entry: { file: 'entryui', title: '呼称表キャラクター編集' },
  };
  const target = map[page] || map.index;
  const tpl = HtmlService.createTemplateFromFile(target.file);
  tpl.appUrl = getWebAppUrl_();
  return tpl
    .evaluate()
    .setTitle(target.title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getWebAppUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (_) {
    return '';
  }
}
