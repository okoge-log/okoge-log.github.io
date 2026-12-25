#!/usr/bin/env node
/**
 * src/data/call-table.json のキャラクターを追加・更新する。
 *
 *   npm run call-table:character -- --list
 *   npm run call-table:character -- --name "新しい名前" --no 55 --age 17 --brands B01 --units U01 --thumb sidem/55.webp
 *   npm run call-table:character -- --id C0001 --age 18
 *   npm run call-table:character -- --serve
 */

import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, REPO_ROOT, parseArgs, readJson, writeJson } from './lib/notion-import.mjs';
import { applyCharacter, callThumbFromWeb, prepareCharacterWrite, thumbPath, webFromCallThumb } from './lib/call-table-data.mjs';
import { CALL_ICON_SLUGS, THUMB_MAP_FILE, listCallIcons, nextCallIcon, syncCallThumbnail, toSquareIconWebp } from './lib/thumbnails.mjs';
import { ensureFfmpeg } from './lib/local-images.mjs';
import { callsOfPair, callPairKey, preferenceStrings, preferencesOf, replaceCallPair, replacePreferences } from './lib/call-lists.mjs';
import { listPage } from './lib/call-list-pages.mjs';
import { archiveCharacterPage } from './lib/archive-character-page.mjs';
import { applyArchiveCharacter, prepareArchiveCharacter } from './lib/archive-character.mjs';
const argv = process.argv.slice(2);
const { option, flag } = parseArgs(argv);
const defaultFile = path.join(DATA_DIR, 'call-table.json');
const filePath = path.resolve(option('--file', defaultFile));
const given = (name) => argv.includes(name);
const ICON_ROOT = path.join(REPO_ROOT, 'public', 'images', 'icons');
const PREF_FILE = path.join(DATA_DIR, 'preferences.json');
const CHAR_FILE = path.join(DATA_DIR, 'characters.json');

async function savePreferences(character, items, { previousName = '' } = {}) {
  const preferences = await readJson(PREF_FILE, []);
  const characters = await readJson(CHAR_FILE, []);
  const archive = characters.find((row) => row.name === character.name || (previousName && row.name === previousName));
  const previous = previousName || character.name;
  const base = previous !== character.name ? preferences.map((row) => (row.character === previous ? { ...row, character: character.name } : row)) : preferences;
  const nextPrefs = replacePreferences(base, character.name, items, { characterId: archive?.id || character.id });
  await writeJson(PREF_FILE, nextPrefs, { pretty: true });
  const own = preferencesOf(nextPrefs, character.name);
  const strings = preferenceStrings(own);
  if (archive) {
    Object.assign(archive, strings);
    await writeJson(CHAR_FILE, characters, { pretty: true });
  }
  const likes = [strings.likesFood, strings.likes].filter(Boolean).join('、');
  return { items: own, likes };
}

async function load() {
  const data = await readJson(filePath, null);
  if (!data || !Array.isArray(data.characters)) throw new Error(`${filePath} に呼称表 JSON がありません。先に npm run import:call-table を実行してください。`);
  return data;
}

function inputFromArgs(current) {
  const base = current || {};
  return {
    id: option('--id', ''),
    name: given('--name') ? option('--name', '') : (base.name ?? ''),
    no: given('--no') ? option('--no', '') : (base.no ?? ''),
    age: given('--age') ? option('--age', '') : (base.age ?? ''),
    ageLabel: given('--age-label') ? option('--age-label', '') : (base.ageLabel ?? ''),
    type: given('--type') ? option('--type', '') : (base.type ?? ''),
    reading: given('--reading') ? option('--reading', '') : (base.reading ?? ''),
    brandIds: given('--brands') ? option('--brands', '') : (base.brandIds || []),
    unitIds: given('--units') ? option('--units', '') : (base.unitIds || []),
    thumb: given('--thumb') ? option('--thumb', '') : (base.thumb ?? ''),
    ...(given('--related') ? { relatedIds: option('--related', '') } : {}),
  };
}

async function saveCharacter(input, { allowSample = false, syncThumb = true } = {}) {
  const data = await load();
  if (data.sample === true && !allowSample) {
    throw new Error('call-table.json はまだサンプルです。npm run import:call-table でシートまたは GAS から取り込んでから編集してください。サンプルのまま試す場合は --allow-sample を付けます。');
  }
  const id = String(input.id || '').trim();
  const current = id ? data.characters.find((row) => row.id === id) : null;
  if (id && !current) throw new Error(`指定した ID のキャラクターがありません: ${id}`);
  const merged = current
    ? {
        ...current,
        ...input,
        id: current.id,
        brandIds: input.brandIds === undefined ? current.brandIds : input.brandIds,
        unitIds: input.unitIds === undefined ? current.unitIds : input.unitIds,
      }
    : { ...input, id: '' };
  const prepared = prepareCharacterWrite(merged, data);
  if (!prepared.ok) throw new Error(prepared.message);
  if (Array.isArray(input.preferences) && filePath === path.resolve(defaultFile)) {
    const savedPrefs = await savePreferences(prepared.character, input.preferences, { previousName: current?.name || '' });
    if (savedPrefs.likes) prepared.character.likes = savedPrefs.likes;
    else delete prepared.character.likes;
  }
  const next = applyCharacter(data, prepared.character, prepared.mode);
  const thumb = prepared.character.thumb || '';
  const web = webFromCallThumb(thumb);
  if (syncThumb && filePath === path.resolve(defaultFile) && web) {
    try {
      await fs.access(path.join(REPO_ROOT, 'public', web));
    } catch {
      throw new Error(`サムネイル画像がありません: ${web}`);
    }
  }
  await writeJson(filePath, next, { pretty: true });
  if (filePath === path.resolve(defaultFile)) {
    const map = await readJson(THUMB_MAP_FILE, {});
    if (syncThumb) {
      await writeJson(THUMB_MAP_FILE, syncCallThumbnail(map, { previousName: current?.name || '', name: prepared.character.name, thumb }), { pretty: true });
    } else if (current && current.name !== prepared.character.name && map[current.name]) {
      map[prepared.character.name] = map[current.name];
      delete map[current.name];
      await writeJson(THUMB_MAP_FILE, map, { pretty: true });
    }
  }
  return { mode: prepared.mode, character: prepared.character };
}

function pairFrom(input, data) {
  const people = data.characters || [];
  const caller = people.find((row) => row.id === String(input.callerId || '').trim());
  if (!caller) return null;
  const group = String(input.targetGroup || '').trim();
  if (group) {
    const existing = (data.items || []).find((item) => item.callerId === caller.id && item.targetGroup === group);
    return {
      callerId: caller.id,
      caller: caller.name,
      targetId: '',
      target: group,
      targetGroup: group,
      targetIds: existing?.targetIds || [],
      targetMembers: existing?.targetMembers || [],
    };
  }
  const target = people.find((row) => row.id === String(input.targetId || '').trim());
  if (!target) return null;
  return {
    callerId: caller.id,
    caller: caller.name,
    targetId: target.id,
    target: target.name,
    isSelf: caller.id === target.id,
  };
}

function slugOfBrands(brandIds) {
  const ids = Array.isArray(brandIds) ? brandIds : String(brandIds || '').split(/[,、，]/).map((s) => s.trim()).filter(Boolean);
  for (const id of ids) if (CALL_ICON_SLUGS[id]) return CALL_ICON_SLUGS[id];
  return 'other';
}

async function uploadThumb(body) {
  const encoded = String(body.data || '').replace(/^data:[^,]*,/, '');
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length) throw new Error('画像を選んでください。');
  if (bytes.length > 12 * 1024 * 1024) throw new Error('画像は 12MB 以下にしてください。');
  if (!(await ensureFfmpeg())) throw new Error('ffmpeg が見つかりません');
  const data = await load();
  const id = String(body.id || '').trim();
  const current = id ? data.characters.find((row) => row.id === id) : null;
  const slug = slugOfBrands(body.brandIds ?? current?.brandIds);
  const icons = await listCallIcons();
  const map = await readJson(THUMB_MAP_FILE, {});
  const used = new Set(icons.map((icon) => icon.thumb));
  for (const row of data.characters) {
    if (row.id === id) continue;
    const thumb = thumbPath(row.thumb) || callThumbFromWeb(map[row.name] || '');
    if (thumb) used.add(thumb);
  }
  const currentThumb = thumbPath(body.thumb) || thumbPath(current?.thumb) || callThumbFromWeb(map[current?.name || body.name || ''] || '');
  const shared = data.characters.some((row) => row.id !== id && (thumbPath(row.thumb) || callThumbFromWeb(map[row.name] || '')) === currentThumb);
  if (currentThumb && !shared) used.delete(currentThumb);
  const no = body.no === '' || body.no == null ? current?.no ?? null : Number(body.no);
  const target = nextCallIcon(slug, { current: currentThumb, no: Number.isFinite(no) ? no : null, used: [...used] });
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'call-thumb-upload-'));
  try {
    const src = path.join(tmp, 'upload');
    await fs.writeFile(src, bytes);
    const dest = path.join(REPO_ROOT, 'public', target.web);
    await toSquareIconWebp(src, dest);
    const host = path.join(REPO_ROOT, 'thumb-host', 'public', 'thumbs', target.thumb);
    await fs.mkdir(path.dirname(host), { recursive: true });
    await fs.copyFile(dest, host);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
  return { ...target, slug };
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 18 * 1024 * 1024) throw new Error('送信データが大きすぎます。');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function page() {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <title>呼称表キャラクター</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #f6f7f8; color: #1f2937; }
    main { max-width: 980px; margin: 0 auto; padding: 20px 14px 40px; display: grid; grid-template-columns: 280px 1fr; gap: 14px; }
    @media (max-width: 800px) { main { grid-template-columns: 1fr; } }
    section { background: #fff; border: 1px solid #dfe3e8; border-radius: 12px; padding: 14px; }
    h1 { font-size: 18px; margin: 0 0 12px; }
    input, button, select, textarea { font: inherit; }
    input[type="text"], input[type="number"], input[type="url"], select, textarea { width: 100%; box-sizing: border-box; margin: 0 0 8px; padding: 8px; border: 1px solid #dfe3e8; border-radius: 8px; }
    textarea { min-height: 64px; }
    label { display: block; font-size: 12px; color: #6b7280; font-weight: 700; }
    .rows { max-height: 70vh; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
    .rows button, .primary { text-align: left; border: 1px solid #dfe3e8; background: #fff; border-radius: 8px; padding: 8px; cursor: pointer; }
    .primary { background: #0fbe94; color: #fff; border-color: #0fbe94; font-weight: 700; }
    .msg { font-size: 13px; margin: 0 0 8px; }
    .picker { margin: 0 0 8px; border: 1px solid #dfe3e8; border-radius: 8px; padding: 8px; color: #1f2937; font-weight: 400; }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 6px; min-height: 28px; }
    .chips button { border: 1px solid #0fbe94; background: #ecfdf5; border-radius: 999px; padding: 4px 8px; cursor: pointer; }
    .choices { max-height: 180px; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
    .choices button { text-align: left; border: 0; background: transparent; padding: 4px 6px; cursor: pointer; border-radius: 6px; }
    .choices button:hover { background: #f3f4f6; }
    .thumb-now { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; }
    .thumb-now img, .icon-grid img { width: 48px; height: 48px; border-radius: 50%; object-fit: cover; background: #f3f4f6; display: block; }
    .icon-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; max-height: 260px; overflow: auto; }
    .icon-grid button { border: 2px solid transparent; background: #fff; border-radius: 8px; padding: 4px; cursor: pointer; font-size: 11px; }
    .icon-grid button.selected { border-color: #0fbe94; }
    .icon-grid img { margin: 0 auto 2px; }
    .thumb-actions { display: flex; gap: 8px; align-items: center; margin: 0 0 8px; flex-wrap: wrap; }
    .empty { color: #9ca3af; font-size: 12px; }
    .pref-line { display: grid; grid-template-columns: 9em 1fr 1fr auto auto auto; gap: 6px; margin: 0 0 6px; align-items: center; }
    .pref-line input, .pref-line select { margin: 0; }
    .pref-line button { border: 1px solid #dfe3e8; background: #fff; border-radius: 8px; padding: 6px; cursor: pointer; }
  </style>
</head>
<body>
  <main>
    <section>
      <p><a href="/">呼称のキャラ</a> / <a href="/characters">キャラクターDB</a> / <a href="/calls">呼称</a> / <a href="/preferences">好き＆嫌い</a></p>
      <h1>キャラクター</h1>
      <label>ブランド<select id="brand"><option value="">すべて</option></select></label>
      <input id="q" type="text" placeholder="名前・ID" />
      <div id="rows" class="rows"></div>
    </section>
    <section>
      <h1 id="heading">新規</h1>
      <p id="msg" class="msg"></p>
      <form id="form">
        <label>名前<input id="name" type="text" required /></label>
        <label>よみがな<input id="reading" type="text" /></label>
        <label>ローマ字表記<input id="romaji" type="text" /></label>
        <label>CV<input id="cv" type="text" /></label>
        <label>関連キャラクター</label>
        <div class="picker">
          <input id="relatedIds" type="hidden" />
          <div id="related-picked" class="chips"></div>
          <select id="related-brand"><option value="">すべてのブランド</option></select>
          <input id="related-q" type="text" placeholder="名前・IDで探す" />
          <div id="related-choices" class="choices"></div>
        </div>
        <label>キャラクタータイプ<input id="type" type="text" /></label>
        <label>ブランドID（カンマ区切り）<input id="brands" type="text" /></label>
        <label>ユニットID（カンマ区切り）<input id="units" type="text" /></label>
        <label>利き手<input id="handedness" type="text" /></label>
        <label>年齢特殊<input id="ageLabel" type="text" /></label>
        <label>年齢<input id="age" type="number" min="1" /></label>
        <label>血液型<input id="bloodType" type="text" /></label>
        <label>誕生日（月）<input id="birthMonth" type="number" /></label>
        <label>誕生日（日）<input id="birthDay" type="number" /></label>
        <label>身長<input id="height" type="number" /></label>
        <label>体重<input id="weight" type="number" /></label>
        <label>スリーサイズ(B)<input id="bust" type="number" /></label>
        <label>スリーサイズ(W)<input id="waist" type="number" /></label>
        <label>スリーサイズ(H)<input id="hip" type="number" /></label>
        <label>出身地<input id="birthplace" type="text" /></label>
        <label>趣味<input id="hobby" type="text" /></label>
        <label>特技<input id="skill" type="text" /></label>
        <label>好き＆嫌い</label>
        <div class="picker">
          <input id="likes" type="hidden" />
          <div id="likes-list"></div>
          <button id="likes-add" type="button">好き＆嫌いを末尾に追加</button>
          <p class="empty">既存の項目は残したまま、追加した項目は末尾に入ります。上下で並び替えできます。</p>
        </div>
        <label>所属<input id="affiliation" type="text" /></label>
        <label>所属（その他）<input id="otherAffiliation" type="text" /></label>
        <label>学年<input id="grade" type="number" /></label>
        <label>個人カラーコード<input id="color" type="text" placeholder="#rrggbb" /></label>
        <label>備考<textarea id="note"></textarea></label>
        <label>公式紹介ページ<input id="officialUrl" type="url" /></label>
        <label>体重（特殊表記）<input id="weightLabel" type="text" /></label>
        <label>スリーサイズ(B)(特殊表記）<input id="bustLabel" type="text" /></label>
        <label>スリーサイズ(W)(特殊表記）<input id="waistLabel" type="text" /></label>
        <label>スリーサイズ(H)(特殊表記）<input id="hipLabel" type="text" /></label>
        <label>星座(特殊表記）<input id="zodiacLabel" type="text" /></label>
        <label>No<input id="no" type="number" /></label>
        <label>属性<input id="attribute" type="text" /></label>
        <label>サムネイル</label>
        <div class="picker">
          <input id="thumb" type="hidden" />
          <div class="thumb-now">
            <img id="thumb-preview" alt="" hidden />
            <span id="thumb-label" class="empty">未設定</span>
          </div>
          <div class="thumb-actions">
            <input id="thumb-file" type="file" accept="image/png,image/jpeg,image/webp" />
            <button id="thumb-clear" type="button">外す</button>
          </div>
          <select id="thumb-brand"><option value="">すべての画像</option></select>
          <div id="thumb-choices" class="icon-grid"></div>
        </div>
        <button class="primary" type="submit">保存</button>
        <button id="fresh" type="button">新規に切り替え</button>
      </form>
    </section>
  </main>
  <script>
    let characters = [];
    let brands = [];
    let icons = [];
    let thumbMap = {};
    let related = [];
    let editing = '';
    const $ = (id) => document.getElementById(id);
    const textFields = ['name','reading','romaji','cv','type','handedness','ageLabel','bloodType','birthplace','hobby','skill','affiliation','otherAffiliation','color','officialUrl','weightLabel','bustLabel','waistLabel','hipLabel','zodiacLabel','attribute','note'];
    const prefCategories = ['好きな食べ物', '好きなもの・こと', '苦手な食べ物', '苦手なもの・こと'];
    let prefs = [];
    function renderPrefs() {
      const box = $('likes-list');
      box.textContent = '';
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
        const up = document.createElement('button');
        up.type = 'button';
        up.textContent = '上へ';
        up.addEventListener('click', (event) => {
          event.preventDefault();
          if (index === 0) return;
          const [moved] = prefs.splice(index, 1);
          prefs.splice(index - 1, 0, moved);
          renderPrefs();
        });
        const down = document.createElement('button');
        down.type = 'button';
        down.textContent = '下へ';
        down.addEventListener('click', (event) => {
          event.preventDefault();
          if (index >= prefs.length - 1) return;
          const [moved] = prefs.splice(index, 1);
          prefs.splice(index + 1, 0, moved);
          renderPrefs();
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = '外す';
        remove.addEventListener('click', (event) => {
          event.preventDefault();
          prefs.splice(index, 1);
          renderPrefs();
        });
        line.append(category, name, note, up, down, remove);
        box.appendChild(line);
      });
      if (!prefs.length) {
        const empty = document.createElement('span');
        empty.className = 'empty';
        empty.textContent = '未設定';
        box.appendChild(empty);
      }
    }
    const numberFields = ['no','age','birthMonth','birthDay','height','weight','bust','waist','hip','grade'];
    const slugByBrand = { B01: '765', B02: 'cinderella', B03: 'million', B04: 'sidem', B05: 'shinycolors', B06: 'gakuen', B07: 'valiv', B08: 'other' };
    function brandName(id) {
      const brand = brands.find((b) => b.id === id);
      return brand ? (brand.shortName || brand.name) : id;
    }
    function webOf(thumb) {
      const m = /^([a-z0-9][a-z0-9-]*)\\/(\\d+)\\.webp$/i.exec(String(thumb || ''));
      if (!m) return '';
      const slug = m[1].toLowerCase();
      const file = String(Number(m[2])).padStart(2, '0') + '.webp';
      return slug === 'sidem' ? '/images/icons/' + file : '/images/icons/' + slug + '/' + file;
    }
    function thumbOfWeb(web) {
      const file = String(web || '').replace(/^\\/+/, '');
      const sidem = /^images\\/icons\\/(\\d+)\\.webp$/i.exec(file);
      if (sidem) return 'sidem/' + Number(sidem[1]) + '.webp';
      const brand = /^images\\/icons\\/([a-z0-9][a-z0-9-]*)\\/(\\d+)\\.webp$/i.exec(file);
      return brand ? brand[1].toLowerCase() + '/' + Number(brand[2]) + '.webp' : '';
    }
    function renderRelated() {
      $('relatedIds').value = related.join(',');
      const picked = $('related-picked');
      picked.textContent = '';
      if (!related.length) {
        const empty = document.createElement('span');
        empty.className = 'empty';
        empty.textContent = '未選択';
        picked.appendChild(empty);
      }
      for (const id of related) {
        const row = characters.find((c) => c.id === id);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = (row ? row.name : id) + ' ×';
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          related = related.filter((item) => item !== id);
          renderRelated();
        });
        picked.appendChild(btn);
      }
      const q = $('related-q').value.trim().toLowerCase();
      const brand = $('related-brand').value;
      const choices = $('related-choices');
      choices.textContent = '';
      let shown = 0;
      for (const row of characters) {
        if (row.id === editing || related.indexOf(row.id) >= 0) continue;
        if (brand && (row.brandIds || []).indexOf(brand) < 0) continue;
        if (q && (row.name + ' ' + row.id + ' ' + (row.reading || '')).toLowerCase().indexOf(q) < 0) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = row.name + ' (' + row.id + ')';
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          related.push(row.id);
          renderRelated();
        });
        choices.appendChild(btn);
        shown += 1;
        if (shown >= 40) break;
      }
      if (!shown) {
        const empty = document.createElement('span');
        empty.className = 'empty';
        empty.textContent = '該当するキャラクターはいません';
        choices.appendChild(empty);
      }
    }
    function setThumb(thumb) {
      $('thumb').value = thumb || '';
      const web = webOf(thumb);
      const preview = $('thumb-preview');
      if (web) {
        preview.src = web + '?v=' + Date.now();
        preview.hidden = false;
        $('thumb-label').textContent = thumb;
        $('thumb-label').className = '';
      } else {
        preview.removeAttribute('src');
        preview.hidden = true;
        $('thumb-label').textContent = '未設定';
        $('thumb-label').className = 'empty';
      }
      for (const btn of $('thumb-choices').querySelectorAll('button')) {
        btn.className = btn.dataset.thumb === thumb ? 'selected' : '';
      }
    }
    function renderThumbs() {
      const slug = $('thumb-brand').value;
      const grid = $('thumb-choices');
      grid.textContent = '';
      for (const icon of icons) {
        if (slug && icon.slug !== slug) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.thumb = icon.thumb;
        btn.title = icon.owners && icon.owners.length ? icon.owners.join('、') : icon.thumb;
        const img = document.createElement('img');
        img.src = icon.web + '?v=' + (icon.v || 0);
        img.alt = '';
        img.loading = 'lazy';
        const caption = document.createElement('span');
        caption.textContent = icon.owners && icon.owners.length ? icon.owners[0] : icon.thumb;
        btn.appendChild(img);
        btn.appendChild(caption);
        btn.addEventListener('click', (event) => {
          event.preventDefault();
          setThumb(icon.thumb);
        });
        grid.appendChild(btn);
      }
      setThumb($('thumb').value);
    }
    function fill(row) {
      editing = row ? row.id : '';
      $('heading').textContent = row ? row.id + ' ' + row.name : '新規';
      for (const key of textFields) $(key).value = row ? (row[key] || '') : '';
      for (const key of numberFields) $(key).value = row && row[key] != null ? row[key] : '';
      related = row ? (row.relatedIds || []).slice() : [];
      $('related-q').value = '';
      $('related-brand').value = row && row.brandIds && row.brandIds[0] ? row.brandIds[0] : '';
      renderRelated();
      $('brands').value = row ? (row.brandIds || []).join(',') : '';
      $('units').value = row ? (row.unitIds || []).join(',') : '';
      prefs = row ? (row.preferences || []).map((item) => ({ ...item })) : [];
      renderPrefs();
      $('thumb-file').value = '';
      const own = row ? (row.thumb || thumbOfWeb(thumbMap[row.name] || '')) : '';
      const slug = row && row.brandIds && row.brandIds[0] ? (slugByBrand[row.brandIds[0]] || '') : '';
      $('thumb-brand').value = own ? own.split('/')[0] : slug;
      setThumb(own);
      renderThumbs();
    }
    function render() {
      const q = $('q').value.trim().toLowerCase();
      const brand = $('brand').value;
      $('rows').textContent = '';
      for (const row of characters) {
        if (brand && (row.brandIds || []).indexOf(brand) < 0) continue;
        if (q && (row.name + ' ' + row.id).toLowerCase().indexOf(q) < 0) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = row.name + ' (' + row.id + ')';
        btn.addEventListener('click', () => fill(row));
        $('rows').appendChild(btn);
      }
    }
    async function reload() {
      const res = await fetch('/api/characters');
      const data = await res.json();
      characters = data.characters || [];
      brands = data.brands || [];
      icons = data.icons || [];
      thumbMap = data.thumbnails || {};
      const selected = $('brand').value;
      const relatedSelected = $('related-brand').value;
      const thumbSelected = $('thumb-brand').value;
      $('brand').textContent = '';
      const all = document.createElement('option');
      all.value = '';
      all.textContent = 'すべて';
      $('brand').appendChild(all);
      for (const brand of brands) {
        const option = document.createElement('option');
        option.value = brand.id;
        option.textContent = brand.shortName || brand.name;
        $('brand').appendChild(option);
      }
      $('brand').value = selected;
      $('related-brand').textContent = '';
      const relatedAll = document.createElement('option');
      relatedAll.value = '';
      relatedAll.textContent = 'すべてのブランド';
      $('related-brand').appendChild(relatedAll);
      $('thumb-brand').textContent = '';
      const thumbAll = document.createElement('option');
      thumbAll.value = '';
      thumbAll.textContent = 'すべての画像';
      $('thumb-brand').appendChild(thumbAll);
      for (const brand of brands) {
        const option = document.createElement('option');
        option.value = brand.id;
        option.textContent = brand.shortName || brand.name;
        $('related-brand').appendChild(option);
        const slug = slugByBrand[brand.id];
        if (!slug) continue;
        const thumbOption = document.createElement('option');
        thumbOption.value = slug;
        thumbOption.textContent = brand.shortName || brand.name;
        $('thumb-brand').appendChild(thumbOption);
      }
      $('related-brand').value = relatedSelected;
      $('thumb-brand').value = thumbSelected;
      $('msg').textContent = data.sample
        ? characters.length + ' 人（サンプル。npm run import:call-table で置き換わります）'
        : characters.length + ' 人';
      render();
      renderRelated();
      renderThumbs();
    }
    $('likes-add').addEventListener('click', (event) => {
      event.preventDefault();
      prefs.push({ category: prefCategories[1], name: '', note: '' });
      renderPrefs();
      const inputs = $('likes-list').querySelectorAll('.pref-line:last-child input');
      if (inputs[0]) inputs[0].focus();
    });
    $('q').addEventListener('input', render);
    $('brand').addEventListener('change', render);
    $('related-q').addEventListener('input', renderRelated);
    $('related-brand').addEventListener('change', renderRelated);
    $('thumb-brand').addEventListener('change', renderThumbs);
    $('thumb-clear').addEventListener('click', (event) => {
      event.preventDefault();
      $('thumb-file').value = '';
      setThumb('');
    });
    $('thumb-file').addEventListener('change', async () => {
      const file = $('thumb-file').files && $('thumb-file').files[0];
      if (!file) return;
      $('msg').textContent = 'サムネイルを変換しています…';
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('画像を読めませんでした'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/thumb', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: editing, name: $('name').value, brandIds: $('brands').value, no: $('no').value, thumb: $('thumb').value, data }),
      });
      const body = await res.json();
      if (!res.ok) {
        $('msg').textContent = body.message || 'サムネイルを保存できませんでした';
        return;
      }
      const existing = icons.find((icon) => icon.thumb === body.thumb);
      const icon = { slug: body.slug, thumb: body.thumb, web: body.web, v: Date.now(), owners: [$('name').value] };
      if (existing) Object.assign(existing, icon);
      else icons.push(icon);
      $('thumb-brand').value = body.slug;
      setThumb(body.thumb);
      renderThumbs();
      $('msg').textContent = 'サムネイルを用意しました。保存するとキャラクターに紐づきます。';
    });
    $('fresh').addEventListener('click', () => fill(null));
    $('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const res = await fetch('/api/characters', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: editing,
          name: $('name').value,
          reading: $('reading').value,
          romaji: $('romaji').value,
          cv: $('cv').value,
          relatedIds: $('relatedIds').value,
          type: $('type').value,
          brandIds: $('brands').value,
          unitIds: $('units').value,
          handedness: $('handedness').value,
          ageLabel: $('ageLabel').value,
          age: $('age').value,
          bloodType: $('bloodType').value,
          birthMonth: $('birthMonth').value,
          birthDay: $('birthDay').value,
          height: $('height').value,
          weight: $('weight').value,
          bust: $('bust').value,
          waist: $('waist').value,
          hip: $('hip').value,
          birthplace: $('birthplace').value,
          hobby: $('hobby').value,
          skill: $('skill').value,
          preferences: prefs,
          affiliation: $('affiliation').value,
          otherAffiliation: $('otherAffiliation').value,
          grade: $('grade').value,
          color: $('color').value,
          note: $('note').value,
          officialUrl: $('officialUrl').value,
          weightLabel: $('weightLabel').value,
          bustLabel: $('bustLabel').value,
          waistLabel: $('waistLabel').value,
          hipLabel: $('hipLabel').value,
          zodiacLabel: $('zodiacLabel').value,
          no: $('no').value,
          attribute: $('attribute').value,
          thumb: $('thumb').value,
        }),
      });
      const data = await res.json();
      $('msg').textContent = data.message || (data.character ? data.character.id + ' を保存しました' : '保存しました');
      if (res.ok) {
        await reload();
        fill(characters.find((row) => row.id === data.character.id) || null);
      }
    });
    reload();
  </script>
</body>
</html>`;
}

async function serve() {
  const port = Number(option('--port', '4391'));
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const editKinds = { '/': 'callCharacter', '/characters': 'character', '/calls': 'call', '/preferences': 'preference' };
      if (req.method === 'GET' && editKinds[url.pathname]) {
        const target = new URL('/edit/', option('--site', 'http://127.0.0.1:4321'));
        target.searchParams.set('kind', editKinds[url.pathname]);
        res.writeHead(302, { location: target.href });
        res.end();
        return;
      }
      if (req.method === 'GET' && url.pathname === '/legacy') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(page());
        return;
      }
      if (req.method === 'GET' && (url.pathname === '/calls' || url.pathname === '/preferences')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(listPage(url.pathname === '/calls' ? 'calls' : 'preferences'));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/list-characters') {
        const data = await load();
        const characters = data.characters.map((row) => ({ id: row.id, name: row.name, characterId: row.id }));
        const archive = await readJson(CHAR_FILE, []);
        for (const row of archive) {
          if (!characters.some((c) => c.name === row.name)) characters.push({ id: `archive:${row.id}`, name: row.name, characterId: row.id });
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ characters }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/calls') {
        const data = await load();
        const pair = pairFrom({
          callerId: url.searchParams.get('callerId'),
          targetId: url.searchParams.get('targetId'),
          targetGroup: url.searchParams.get('targetGroup'),
        }, data);
        const items = pair ? callsOfPair(data.items || [], callPairKey(pair)) : [];
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ items }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/calls') {
        const body = await readBody(req);
        const data = await load();
        const pair = pairFrom(body.pair || {}, data);
        if (!pair) throw new Error('呼ぶ側と呼ばれる側を選んでください。');
        const items = replaceCallPair(data.items || [], pair, Array.isArray(body.items) ? body.items : []);
        await writeJson(filePath, { ...data, updatedAt: new Date().toISOString(), items }, { pretty: true });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ items: callsOfPair(items, callPairKey(pair)) }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/preferences') {
        const preferences = await readJson(PREF_FILE, []);
        const character = String(url.searchParams.get('character') || '').trim();
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ items: preferencesOf(preferences, character) }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/preferences') {
        const body = await readBody(req);
        const name = String(body.character || '').trim();
        if (!name) throw new Error('キャラクターを選んでください。');
        const data = await load();
        const character = data.characters.find((row) => row.name === name) || { id: String(body.characterId || ''), name };
        const saved = await savePreferences(character, Array.isArray(body.items) ? body.items : []);
        const callChar = data.characters.find((row) => row.name === name);
        if (callChar) {
          if (saved.likes) callChar.likes = saved.likes;
          else delete callChar.likes;
          await writeJson(filePath, { ...data, updatedAt: new Date().toISOString() }, { pretty: true });
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ items: saved.items }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/characters') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(archiveCharacterPage());
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/archive-characters') {
        const characters = await readJson(CHAR_FILE, []);
        const preferences = await readJson(PREF_FILE, []);
        const units = await readJson(path.join(DATA_DIR, 'units.json'), []);
        const icons = (await listCallIcons()).map((icon) => ({
          web: icon.web,
          owner: characters.find((row) => row.thumbnail === icon.web)?.name || '',
        }));
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          characters: characters.map((row) => ({ ...row, preferences: preferencesOf(preferences, row.name) })),
          units: units.map((row) => row.name).filter(Boolean),
          icons,
        }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/archive-characters') {
        const body = await readBody(req);
        const characters = await readJson(CHAR_FILE, []);
        const prepared = prepareArchiveCharacter(body, characters);
        if (!prepared.ok) throw new Error(prepared.message);
        const character = prepared.character;
        if (Array.isArray(body.preferences)) {
          const savedPrefs = await savePreferences(character, body.preferences, { previousName: prepared.previousName });
          Object.assign(character, preferenceStrings(savedPrefs.items));
        }
        const next = applyArchiveCharacter(characters, character);
        await writeJson(CHAR_FILE, next, { pretty: true });
        const map = await readJson(THUMB_MAP_FILE, {});
        if (prepared.previousName && prepared.previousName !== character.name) delete map[prepared.previousName];
        if (character.thumbnail) map[character.name] = character.thumbnail;
        else delete map[character.name];
        await writeJson(THUMB_MAP_FILE, map, { pretty: true });
        const calls = await load();
        const callChar = calls.characters.find((row) => row.name === (prepared.previousName || character.name));
        if (callChar && !calls.characters.some((row) => row !== callChar && row.name === character.name)) {
          if (callChar.name !== character.name) {
            const renamed = applyCharacter(calls, { ...callChar, name: character.name }, 'update');
            calls.characters = renamed.characters;
            calls.items = renamed.items;
          }
          const live = calls.characters.find((row) => row.id === callChar.id);
          const thumb = callThumbFromWeb(character.thumbnail || '');
          if (thumb) live.thumb = thumb;
          else delete live.thumb;
          const likes = [character.likesFood, character.likes].filter(Boolean).join('、');
          if (likes) live.likes = likes;
          else delete live.likes;
          await writeJson(filePath, { ...calls, updatedAt: new Date().toISOString() }, { pretty: true });
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ character }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/archive-characters/thumb') {
        const body = await readBody(req);
        const characters = await readJson(CHAR_FILE, []);
        const current = characters.find((row) => String(row.id) === String(body.id || ''));
        const calls = await load();
        const callChar = calls.characters.find((row) => row.name === (current?.name || body.name));
        const uploaded = await uploadThumb({
          id: callChar?.id || '',
          name: body.name,
          brandIds: callChar?.brandIds?.length ? callChar.brandIds : 'B04',
          no: body.no,
          thumb: callThumbFromWeb(body.thumbnail || current?.thumbnail || ''),
          data: body.data,
        });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ thumbnail: uploaded.web }));
        return;
      }
      if (req.method === 'GET' && url.pathname.startsWith('/images/')) {
        const rel = decodeURIComponent(url.pathname.slice('/images/'.length));
        if (!/^(?:[a-z0-9][a-z0-9-]*\/)*[a-z0-9][a-z0-9._-]*\.webp$/i.test(rel) || rel.includes('..')) {
          res.writeHead(404).end('not found');
          return;
        }
        const file = path.join(REPO_ROOT, 'public', 'images', rel);
        const bytes = await fs.readFile(file);
        res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'no-store' });
        res.end(bytes);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/characters') {
        const data = await load();
        const thumbnails = await readJson(THUMB_MAP_FILE, {});
        const owners = new Map();
        for (const row of data.characters) {
          const thumb = thumbPath(row.thumb) || callThumbFromWeb(thumbnails[row.name] || '');
          if (!thumb) continue;
          owners.set(thumb, [...(owners.get(thumb) || []), row.name]);
        }
        const icons = (await listCallIcons()).map((icon) => ({ ...icon, owners: owners.get(icon.thumb) || [] }));
        const preferences = await readJson(PREF_FILE, []);
        const characters = data.characters.map((row) => ({ ...row, preferences: preferencesOf(preferences, row.name) }));
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ sample: data.sample === true, characters, brands: data.brands, units: data.units, thumbnails, icons }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/thumb') {
        const saved = await uploadThumb(await readBody(req));
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(saved));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/characters') {
        const body = await readBody(req);
        const saved = await saveCharacter(body, { allowSample: flag('--allow-sample'), syncThumb: true });
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(saved));
        return;
      }
      res.writeHead(404).end('not found');
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ message: error instanceof Error ? error.message : String(error) }));
    }
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`http://127.0.0.1:${port} で ${filePath} を編集します`);
  });
}

if (flag('--serve')) {
  await serve();
} else if (flag('--list')) {
  const data = await load();
  for (const row of data.characters) console.log(`${row.id}\t${row.no ?? ''}\t${row.name}`);
  console.log(`${data.characters.length} 人${data.sample === true ? '（サンプル）' : ''}`);
} else if (!given('--name') && !given('--id')) {
  console.log(`使い方:
  npm run call-table:character -- --list
  npm run call-table:character -- --serve
  npm run call-table:character -- --name "名前" --no 55 --brands B01
  npm run call-table:character -- --id C0001 --age 18`);
  process.exit(1);
} else {
  const data = await load();
  const id = option('--id', '');
  const current = id ? data.characters.find((row) => row.id === id) : null;
  if (id && !current) throw new Error(`指定した ID のキャラクターがありません: ${id}`);
  const saved = await saveCharacter(inputFromArgs(current), { allowSample: flag('--allow-sample'), syncThumb: given('--thumb') });
  console.log(`${saved.mode === 'create' ? '追加' : '更新'}: ${saved.character.id} ${saved.character.name}`);
}
