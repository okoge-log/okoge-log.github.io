/** キャラクターDB (src/data/characters.json) の編集ページ */
export function archiveCharacterPage() {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <title>キャラクターDB</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f6f7f8; color: #1f2937; }
    main { max-width: 980px; margin: 0 auto; padding: 20px 14px 40px; display: grid; grid-template-columns: 260px 1fr; gap: 14px; }
    @media (max-width: 800px) { main { grid-template-columns: 1fr; } }
    section { background: #fff; border: 1px solid #dfe3e8; border-radius: 12px; padding: 14px; }
    h1 { font-size: 18px; margin: 0 0 12px; }
    nav { margin: 0 0 12px; }
    nav a { color: #0f766e; }
    input, button, select, textarea { font: inherit; }
    input[type="text"], input[type="number"], input[type="url"], input[type="search"], select, textarea { width: 100%; box-sizing: border-box; margin: 0 0 8px; padding: 8px; border: 1px solid #dfe3e8; border-radius: 8px; }
    textarea { min-height: 64px; }
    label { display: block; font-size: 12px; color: #6b7280; font-weight: 700; }
    .rows { max-height: 70vh; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
    .rows button, .primary { text-align: left; border: 1px solid #dfe3e8; background: #fff; border-radius: 8px; padding: 8px; cursor: pointer; }
    .primary { background: #0fbe94; color: #fff; border-color: #0fbe94; font-weight: 700; }
    .msg { font-size: 13px; margin: 0 0 8px; }
    .picker { margin: 0 0 8px; border: 1px solid #dfe3e8; border-radius: 8px; padding: 8px; }
    .pref-line { display: grid; grid-template-columns: 9em 1fr 1fr auto auto auto; gap: 6px; margin: 0 0 6px; align-items: center; }
    .pref-line input, .pref-line select { margin: 0; }
    .pref-line button { border: 1px solid #dfe3e8; background: #fff; border-radius: 8px; padding: 6px; cursor: pointer; }
    .icon-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; max-height: 220px; overflow: auto; }
    .icon-grid button { border: 2px solid transparent; background: #fff; border-radius: 8px; padding: 4px; cursor: pointer; font-size: 11px; }
    .icon-grid button.selected { border-color: #0fbe94; }
    .icon-grid img, .preview img { width: 48px; height: 48px; border-radius: 50%; object-fit: cover; background: #f3f4f6; display: block; margin: 0 auto 2px; }
    .preview { display: flex; gap: 10px; align-items: center; margin: 0 0 8px; }
    .units { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 0 0 8px; }
    .units label { font-weight: 400; color: #1f2937; }
    .empty { color: #9ca3af; font-size: 12px; }
  </style>
</head>
<body>
  <main>
    <section>
      <nav><a href="/">呼称のキャラ</a> / <a href="/characters">キャラクターDB</a> / <a href="/calls">呼称</a> / <a href="/preferences">好き＆嫌い</a></nav>
      <h1>キャラクターDB</h1>
      <input id="q" type="search" placeholder="名前・ID" />
      <div id="rows" class="rows"></div>
    </section>
    <section>
      <h1 id="heading">新規</h1>
      <p id="msg" class="msg"></p>
      <form id="form">
        <label>名前<input id="name" type="text" required /></label>
        <label>よみがな<input id="reading" type="text" /></label>
        <label>ローマ字表記<input id="romaji" type="text" /></label>
        <label>No<input id="no" type="number" /></label>
        <label>コピー<input id="copy" type="text" /></label>
        <label>自己紹介<textarea id="selfIntro"></textarea></label>
        <label>CV<input id="cv" type="text" /></label>
        <label>CV2<input id="cv2" type="text" /></label>
        <label>星座<input id="zodiac" type="text" /></label>
        <label>血液型<input id="bloodType" type="text" /></label>
        <label>出身地<input id="birthplace" type="text" /></label>
        <label>スリーサイズ<input id="bwh" type="text" /></label>
        <label>趣味<input id="hobby" type="text" /></label>
        <label>特技<input id="skill" type="text" /></label>
        <label>座右の銘<input id="motto" type="text" /></label>
        <label>学歴・職業<textarea id="education"></textarea></label>
        <label>資格<input id="licenses" type="text" /></label>
        <label>話せる言語<input id="languages" type="text" /></label>
        <label>その他の個人情報<textarea id="otherPersonal"></textarea></label>
        <label>315プロ以外の所属先<input id="otherAffiliation" type="text" /></label>
        <label>備考<textarea id="note"></textarea></label>
        <label>呼び方のパターン<textarea id="callPattern"></textarea></label>
        <label>敬語・口調のパターン<textarea id="honorificPattern"></textarea></label>
        <label>属性<input id="attribute" type="text" /></label>
        <label>利き手<input id="handedness" type="text" /></label>
        <label>年齢<input id="age" type="number" /></label>
        <label>身長<input id="height" type="number" /></label>
        <label>体重<input id="weight" type="number" /></label>
        <label>靴のサイズ<input id="shoeSize" type="number" step="0.1" /></label>
        <label>誕生日（月）<input id="birthMonth" type="number" /></label>
        <label>誕生日（日）<input id="birthDay" type="number" /></label>
        <label><input id="isUnitLeader" type="checkbox" /> ユニットリーダー</label>
        <label><input id="hasIdolNo" type="checkbox" /> アイドルNoあり</label>
        <label>一人称<input id="firstPerson" type="text" /></label>
        <label>Pの呼び方<input id="producerCallName" type="text" /></label>
        <label>ユニット</label>
        <div id="units" class="units"></div>
        <label>好き＆嫌い</label>
        <div class="picker">
          <div id="prefs"></div>
          <button id="pref-add" type="button">好き＆嫌いを末尾に追加</button>
        </div>
        <label>サムネイル</label>
        <div class="picker">
          <div class="preview"><img id="thumb-preview" alt="" hidden /><span id="thumb-label" class="empty">未設定</span></div>
          <input id="thumb-file" type="file" accept="image/png,image/jpeg,image/webp" />
          <button id="thumb-clear" type="button">外す</button>
          <div id="thumbs" class="icon-grid"></div>
        </div>
        <label>イメージ画像</label>
        <div class="picker">
          <div class="preview"><img id="image-preview" alt="" hidden /><span id="image-label" class="empty">未設定</span></div>
          <input id="image" type="text" placeholder="/images/characters/1.webp" />
        </div>
        <label>アイコン</label>
        <div class="picker">
          <div class="preview"><img id="icon-preview" alt="" hidden /><span id="icon-label" class="empty">未設定</span></div>
          <input id="icon" type="text" placeholder="/images/characters/icons/1.webp" />
        </div>
        <button class="primary" type="submit">保存</button>
        <button id="fresh" type="button">新規に切り替え</button>
      </form>
    </section>
  </main>
  <script>
    const $ = (id) => document.getElementById(id);
    const textFields = ['name','reading','romaji','copy','selfIntro','cv','cv2','zodiac','bloodType','birthplace','bwh','hobby','skill','motto','education','licenses','languages','otherPersonal','otherAffiliation','note','callPattern','honorificPattern','attribute','handedness','firstPerson','producerCallName','image','icon'];
    const numberFields = ['no','age','height','weight','shoeSize','birthMonth','birthDay'];
    const prefCategories = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'];
    let characters = [];
    let units = [];
    let icons = [];
    let prefs = [];
    let thumb = '';
    let editing = '';

    function preview(imgId, labelId, value) {
      const img = $(imgId);
      const src = String(value || '').trim();
      if (src) {
        img.src = src;
        img.hidden = false;
        $(labelId).textContent = src;
        $(labelId).className = '';
      } else {
        img.removeAttribute('src');
        img.hidden = true;
        $(labelId).textContent = '未設定';
        $(labelId).className = 'empty';
      }
    }

    function renderThumbs() {
      const box = $('thumbs');
      box.textContent = '';
      for (const icon of icons) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = icon.web === thumb ? 'selected' : '';
        const img = document.createElement('img');
        img.src = icon.web;
        img.alt = '';
        img.loading = 'lazy';
        const cap = document.createElement('span');
        cap.textContent = icon.owner || icon.web.split('/').slice(-2).join('/');
        btn.append(img, cap);
        btn.addEventListener('click', () => { thumb = icon.web; preview('thumb-preview', 'thumb-label', thumb); renderThumbs(); });
        box.appendChild(btn);
      }
    }

    function renderPrefs() {
      const box = $('prefs');
      box.textContent = '';
      if (!prefs.length) {
        const empty = document.createElement('span');
        empty.className = 'empty';
        empty.textContent = '未設定';
        box.appendChild(empty);
      }
      prefs.forEach((item, index) => {
        const line = document.createElement('div');
        line.className = 'pref-line';
        const category = document.createElement('select');
        for (const name of prefCategories) {
          const option = document.createElement('option');
          option.value = name;
          option.textContent = name;
          category.appendChild(option);
        }
        category.value = item.category || prefCategories[1];
        category.addEventListener('change', () => { item.category = category.value; });
        const name = document.createElement('input');
        name.type = 'text';
        name.placeholder = '内容';
        name.value = item.name || '';
        name.addEventListener('input', () => { item.name = name.value; });
        const note = document.createElement('input');
        note.type = 'text';
        note.placeholder = '備考';
        note.value = item.note || '';
        note.addEventListener('input', () => { item.note = note.value; });
        const button = (label, fn) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.addEventListener('click', fn);
          return b;
        };
        line.append(
          category,
          name,
          note,
          button('上へ', () => { if (index > 0) { const [m] = prefs.splice(index, 1); prefs.splice(index - 1, 0, m); renderPrefs(); } }),
          button('下へ', () => { if (index < prefs.length - 1) { const [m] = prefs.splice(index, 1); prefs.splice(index + 1, 0, m); renderPrefs(); } }),
          button('外す', () => { prefs.splice(index, 1); renderPrefs(); }),
        );
        box.appendChild(line);
      });
    }

    function renderUnits(selected) {
      const box = $('units');
      box.textContent = '';
      for (const unit of units) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = unit;
        input.checked = selected.indexOf(unit) >= 0;
        label.append(input, ' ' + unit);
        box.appendChild(label);
      }
    }

    function fill(row) {
      editing = row ? row.id : '';
      $('heading').textContent = row ? row.id + ' ' + row.name : '新規';
      for (const key of textFields) $(key).value = row ? (row[key] || '') : '';
      for (const key of numberFields) $(key).value = row && row[key] != null ? row[key] : '';
      $('isUnitLeader').checked = Boolean(row && row.isUnitLeader);
      $('hasIdolNo').checked = row ? row.hasIdolNo !== false : true;
      renderUnits(row ? (row.units || []) : []);
      prefs = row ? (row.preferences || []).map((item) => ({ ...item })) : [];
      renderPrefs();
      thumb = row ? (row.thumbnail || '') : '';
      preview('thumb-preview', 'thumb-label', thumb);
      renderThumbs();
      preview('image-preview', 'image-label', $('image').value);
      preview('icon-preview', 'icon-label', $('icon').value);
      $('thumb-file').value = '';
    }

    function render() {
      const q = $('q').value.trim().toLowerCase();
      $('rows').textContent = '';
      for (const row of characters) {
        if (q && (row.name + ' ' + row.id).toLowerCase().indexOf(q) < 0) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = row.name + ' (' + row.id + ')';
        btn.addEventListener('click', () => fill(row));
        $('rows').appendChild(btn);
      }
    }

    async function reload() {
      const data = await (await fetch('/api/archive-characters')).json();
      characters = data.characters || [];
      units = data.units || [];
      icons = data.icons || [];
      $('msg').textContent = characters.length + ' 人';
      render();
      renderUnits([]);
      renderThumbs();
    }

    $('q').addEventListener('input', render);
    $('fresh').addEventListener('click', () => fill(null));
    $('image').addEventListener('input', () => preview('image-preview', 'image-label', $('image').value));
    $('icon').addEventListener('input', () => preview('icon-preview', 'icon-label', $('icon').value));
    $('thumb-clear').addEventListener('click', () => { thumb = ''; preview('thumb-preview', 'thumb-label', ''); renderThumbs(); });
    $('pref-add').addEventListener('click', () => {
      prefs.push({ category: prefCategories[1], name: '', note: '' });
      renderPrefs();
    });
    $('thumb-file').addEventListener('change', async () => {
      const file = $('thumb-file').files && $('thumb-file').files[0];
      if (!file) return;
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('画像を読めませんでした'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/archive-characters/thumb', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: editing, name: $('name').value, no: $('no').value, thumbnail: thumb, data }),
      });
      const body = await res.json();
      if (!res.ok) { $('msg').textContent = body.message || 'サムネイルを保存できませんでした'; return; }
      thumb = body.thumbnail;
      if (!icons.some((icon) => icon.web === thumb)) icons.push({ web: thumb, owner: $('name').value });
      preview('thumb-preview', 'thumb-label', thumb + '?v=' + Date.now());
      renderThumbs();
      $('msg').textContent = 'サムネイルを用意しました。保存するとキャラクターに紐づきます。';
    });
    $('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const body = { id: editing, preferences: prefs, thumbnail: thumb, units: [...$('units').querySelectorAll('input:checked')].map((el) => el.value) };
      for (const key of textFields) body[key] = $(key).value;
      for (const key of numberFields) body[key] = $(key).value;
      body.isUnitLeader = $('isUnitLeader').checked;
      body.hasIdolNo = $('hasIdolNo').checked;
      const res = await fetch('/api/archive-characters', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      $('msg').textContent = data.message || (data.character ? data.character.name + ' を保存しました' : '保存しました');
      if (res.ok) {
        await reload();
        fill(characters.find((row) => row.id === data.character.id) || null);
      }
    });
    reload();
    fill(null);
  </script>
</body>
</html>`;
}
