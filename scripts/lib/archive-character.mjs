/** キャラクターDB (src/data/characters.json) の編集内容を整える */
import { cleanText, toNumber } from './call-table-data.mjs';

const TEXT = ['name', 'reading', 'romaji', 'copy', 'selfIntro', 'cv', 'cv2', 'zodiac', 'bloodType', 'birthplace', 'bwh', 'hobby', 'skill', 'motto', 'education', 'licenses', 'languages', 'otherPersonal', 'otherAffiliation', 'otherAffiliationNote', 'note', 'callPattern', 'honorificPattern', 'attribute', 'handedness', 'firstPerson', 'producerCallName', 'image', 'icon', 'thumbnail'];
const NUMBERS = ['no', 'age', 'height', 'weight', 'shoeSize', 'birthMonth', 'birthDay'];

export function nextArchiveCharacterId(characters) {
  let max = 0;
  for (const row of characters) {
    const n = Number(row.id);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return String(max + 1);
}

export function prepareArchiveCharacter(input, characters) {
  const src = input || {};
  const name = cleanText(src.name);
  if (!name) return { ok: false, message: '名前は必須です。' };
  const requested = cleanText(src.id);
  const current = requested ? characters.find((row) => String(row.id) === requested) : null;
  if (requested && !current) return { ok: false, message: `指定した ID のキャラクターがありません: ${requested}` };
  const id = current ? current.id : nextArchiveCharacterId(characters);
  if (characters.some((row) => String(row.id) !== String(id) && row.name === name)) {
    return { ok: false, message: `同じ名前のキャラクターが既にあります: ${name}` };
  }
  const character = { ...(current || { id }) };
  character.id = id;
  for (const key of TEXT) {
    if (src[key] !== undefined) character[key] = cleanText(src[key]);
    else if (character[key] === undefined) character[key] = '';
  }
  for (const key of NUMBERS) {
    if (src[key] === undefined) {
      if (character[key] === undefined) character[key] = null;
      continue;
    }
    if (cleanText(src[key]) === '') {
      character[key] = null;
      continue;
    }
    const n = toNumber(src[key]);
    if (n === null) return { ok: false, message: `${key} は数値にしてください。` };
    character[key] = n;
  }
  if (src.isUnitLeader !== undefined) character.isUnitLeader = src.isUnitLeader === true || src.isUnitLeader === 'true';
  if (src.hasIdolNo !== undefined) character.hasIdolNo = src.hasIdolNo === true || src.hasIdolNo === 'true';
  if (src.units !== undefined) character.units = (Array.isArray(src.units) ? src.units : String(src.units).split(/[,、，]/)).map(cleanText).filter(Boolean);
  else if (!character.units) character.units = [];
  for (const key of ['image', 'icon', 'thumbnail']) {
    const value = character[key] || '';
    if (value && (!value.startsWith('/images/') || value.includes('..') || /[\\?#]/.test(value))) {
      return { ok: false, message: '画像は /images/ から始まるパスにしてください。' };
    }
  }
  return { ok: true, mode: current ? 'update' : 'create', character, previousName: current?.name || '' };
}

export function applyArchiveCharacter(characters, character) {
  const next = characters.map((row) => ({ ...row }));
  const index = next.findIndex((row) => String(row.id) === String(character.id));
  if (index >= 0) next[index] = character;
  else next.push(character);
  return next;
}
