#!/usr/bin/env node
/** public/images/icons/ のサムネイルを characters.json に反映する (Notion へは接続しない)。 */
import { patchCharactersJson } from './lib/thumbnails.mjs';

const r = await patchCharactersJson();
console.log(`サムネイル: ${r.count} / ${r.total} 人に割り当て`);
if (r.missing.length) console.log(`  画像なし: ${r.missing.join('、')}`);
if (r.unused.length) console.log(`  対応キャラなしの画像: ${r.unused.join(', ')}`);
