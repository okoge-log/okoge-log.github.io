/** 呼称・好き＆嫌いの一覧編集ページ */
export function listPage(kind) {
  const title = kind === 'calls' ? '呼称' : '好き＆嫌い';
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f6f7f8; color: #1f2937; }
    main { max-width: 980px; margin: 0 auto; padding: 20px 14px 40px; }
    section { background: #fff; border: 1px solid #dfe3e8; border-radius: 12px; padding: 14px; }
    h1 { font-size: 18px; margin: 0 0 12px; }
    nav { display: flex; gap: 8px; margin: 0 0 12px; }
    nav a { color: #0f766e; }
    input, button, select, textarea { font: inherit; }
    input[type="text"], input[type="search"], select, textarea { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid #dfe3e8; border-radius: 8px; }
    label { display: block; font-size: 12px; color: #6b7280; font-weight: 700; margin: 0 0 8px; }
    button { border: 1px solid #dfe3e8; background: #fff; border-radius: 8px; padding: 6px 8px; cursor: pointer; }
    .primary { background: #0fbe94; color: #fff; border-color: #0fbe94; font-weight: 700; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .item { border: 1px solid #dfe3e8; border-radius: 8px; padding: 8px; margin: 0 0 8px; background: #fff; }
    .item.drag { opacity: 0.5; }
    .line { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: center; }
    .more { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 6px; }
    .tools { display: flex; gap: 4px; }
    .msg { font-size: 13px; min-height: 1.2em; }
    .hint { font-size: 12px; color: #6b7280; }
    ol { list-style: none; margin: 0; padding: 0; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <main>
    <nav><a href="/">呼称のキャラ</a><a href="/characters">キャラクターDB</a><a href="/calls">呼称</a><a href="/preferences">好き＆嫌い</a></nav>
    <section>
      <h1>${title}</h1>
      <p class="hint">既存の項目は一覧のまま残ります。追加した項目は末尾に入ります。上下のボタンかドラッグで並び替えできます。</p>
      <p id="msg" class="msg"></p>
      <div class="pair">
        <label>${kind === 'calls' ? '呼ぶ側' : 'キャラクター'}<input id="owner-q" type="search" placeholder="名前で絞る" /><select id="owner"></select></label>
        <label id="target-wrap" ${kind === 'calls' ? '' : 'hidden'}>呼ばれる側<input id="target-q" type="search" placeholder="名前で絞る" /><select id="target"></select></label>
      </div>
      <label id="group-wrap" ${kind === 'calls' ? '' : 'hidden'}>グループ名（呼ばれる側がグループのとき）<input id="group" type="text" /></label>
      <ol id="list"></ol>
      <button id="add" type="button">末尾に追加</button>
      <button id="save" class="primary" type="button">保存</button>
    </section>
  </main>
  <script>
    const kind = ${JSON.stringify(kind)};
    const $ = (id) => document.getElementById(id);
    const categories = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'];
    let characters = [];
    let rows = [];
    let dragIndex = -1;
    const msg = (text) => { $('msg').textContent = text || ''; };

    function options(select, filter, selected) {
      const q = filter.trim().toLowerCase();
      select.textContent = '';
      const empty = document.createElement('option');
      empty.value = '';
      empty.textContent = '選んでください';
      select.appendChild(empty);
      for (const c of characters) {
        if (q && (c.name + ' ' + c.id).toLowerCase().indexOf(q) < 0 && c.id !== selected) continue;
        const option = document.createElement('option');
        option.value = c.id;
        option.textContent = c.name + ' (' + c.id + ')';
        select.appendChild(option);
      }
      select.value = selected || '';
    }

    function move(from, to) {
      if (to < 0 || to >= rows.length || from === to) return;
      const [item] = rows.splice(from, 1);
      rows.splice(to, 0, item);
      render();
    }

    function input(value, onInput, placeholder) {
      const el = document.createElement('input');
      el.type = 'text';
      el.value = value || '';
      el.placeholder = placeholder || '';
      el.addEventListener('input', () => onInput(el.value));
      return el;
    }

    function render() {
      const list = $('list');
      list.textContent = '';
      rows.forEach((row, index) => {
        const li = document.createElement('li');
        li.className = 'item';
        li.draggable = true;
        li.addEventListener('dragstart', () => { dragIndex = index; li.classList.add('drag'); });
        li.addEventListener('dragend', () => { dragIndex = -1; li.classList.remove('drag'); });
        li.addEventListener('dragover', (event) => event.preventDefault());
        li.addEventListener('drop', (event) => { event.preventDefault(); move(dragIndex, index); });
        const line = document.createElement('div');
        line.className = 'line';
        const no = document.createElement('span');
        no.textContent = String(index + 1);
        const tools = document.createElement('div');
        tools.className = 'tools';
        const up = document.createElement('button');
        up.type = 'button';
        up.textContent = '上へ';
        up.addEventListener('click', () => move(index, index - 1));
        const down = document.createElement('button');
        down.type = 'button';
        down.textContent = '下へ';
        down.addEventListener('click', () => move(index, index + 1));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '外す';
        remove.addEventListener('click', () => { rows.splice(index, 1); render(); });
        tools.append(up, down, remove);
        if (kind === 'calls') {
          line.append(no, input(row.callName, (v) => { row.callName = v; }, '呼称'), tools);
          const more = document.createElement('div');
          more.className = 'more';
          more.append(
            input(row.callPattern, (v) => { row.callPattern = v; }, '呼称パターン'),
            input(row.honorificPattern, (v) => { row.honorificPattern = v; }, '敬称パターン'),
            input(row.firstPerson, (v) => { row.firstPerson = v; }, '一人称'),
            input(row.firstPersonPattern, (v) => { row.firstPersonPattern = v; }, '一人称パターン'),
          );
          const note = document.createElement('textarea');
          note.placeholder = '備考';
          note.value = row.note || '';
          note.addEventListener('input', () => { row.note = note.value; });
          more.append(note);
          li.append(line, more);
        } else {
          const category = document.createElement('select');
          for (const name of categories) {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            category.appendChild(option);
          }
          category.value = row.category || categories[1];
          category.addEventListener('change', () => { row.category = category.value; });
          const body = document.createElement('div');
          body.append(category, input(row.name, (v) => { row.name = v; }, '内容'));
          const note = document.createElement('textarea');
          note.placeholder = '備考';
          note.value = row.note || '';
          note.addEventListener('input', () => { row.note = note.value; });
          body.append(note);
          line.append(no, body, tools);
          li.append(line);
        }
        list.appendChild(li);
      });
      if (!rows.length) {
        const li = document.createElement('li');
        li.className = 'hint';
        li.textContent = 'まだありません。末尾に追加できます。';
        list.appendChild(li);
      }
    }

    function pair() {
      const caller = characters.find((c) => c.id === $('owner').value);
      const target = characters.find((c) => c.id === $('target').value);
      const group = $('group').value.trim();
      if (!caller) return null;
      if (group) return { callerId: caller.id, caller: caller.name, targetId: '', target: group, targetGroup: group };
      if (!target) return null;
      return { callerId: caller.id, caller: caller.name, targetId: target.id, target: target.name, isSelf: caller.id === target.id };
    }

    async function loadRows() {
      const owner = characters.find((c) => c.id === $('owner').value);
      if (!owner) { rows = []; render(); return; }
      if (kind === 'calls') {
        const selected = pair();
        if (!selected) { rows = []; render(); return; }
        const q = new URLSearchParams({ callerId: selected.callerId, targetId: selected.targetId || '', targetGroup: selected.targetGroup || '' });
        const res = await fetch('/api/calls?' + q);
        const data = await res.json();
        rows = (data.items || []).map((row) => ({ ...row }));
      } else {
        const res = await fetch('/api/preferences?character=' + encodeURIComponent(owner.name));
        const data = await res.json();
        rows = (data.items || []).map((row) => ({ ...row }));
      }
      render();
    }

    async function save() {
      const owner = characters.find((c) => c.id === $('owner').value);
      if (!owner) { msg('キャラクターを選んでください。'); return; }
      let url = '/api/preferences';
      let body;
      if (kind === 'calls') {
        const selected = pair();
        if (!selected) { msg('呼ぶ側と呼ばれる側を選んでください。'); return; }
        url = '/api/calls';
        body = { pair: selected, items: rows };
      } else {
        body = { character: owner.name, characterId: owner.characterId || owner.id, items: rows };
      }
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) { msg(data.message || '保存できませんでした'); return; }
      rows = (data.items || []).map((row) => ({ ...row }));
      render();
      msg('保存しました');
    }

    $('add').addEventListener('click', () => {
      if (kind === 'calls') {
        if (!pair()) { msg('呼ぶ側と呼ばれる側を選んでください。'); return; }
        rows.push({ callName: '', callPattern: '', honorificPattern: '', firstPerson: '', firstPersonPattern: '', note: '' });
      } else {
        if (!$('owner').value) { msg('キャラクターを選んでください。'); return; }
        rows.push({ category: categories[1], name: '', note: '' });
      }
      render();
      const inputs = $('list').querySelectorAll('li:last-child input');
      if (inputs[0]) inputs[0].focus();
    });
    $('save').addEventListener('click', () => save().catch((err) => msg(err.message)));
    $('owner').addEventListener('change', () => loadRows());
    $('target').addEventListener('change', () => loadRows());
    $('group').addEventListener('change', () => loadRows());
    $('owner-q').addEventListener('input', () => options($('owner'), $('owner-q').value, $('owner').value));
    $('target-q').addEventListener('input', () => options($('target'), $('target-q').value, $('target').value));

    fetch('/api/list-characters').then((r) => r.json()).then((data) => {
      characters = data.characters || [];
      const params = new URLSearchParams(location.search);
      options($('owner'), '', params.get('owner') || '');
      options($('target'), '', params.get('target') || '');
      if (params.get('group')) $('group').value = params.get('group');
      loadRows();
    });
  </script>
</body>
</html>`;
}
