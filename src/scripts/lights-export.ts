import { siteConfig } from '../config/site';
import {
  type BatterySummary,
  batteryLabel,
  itemColorHexes,
  itemTargetLabel,
  variationIconHtml,
  seriesShortTitle,
} from '../lib/lights';
import type { LightsCalcController } from './lights-calc';
import { $, esc } from './list-ui';

const A4_W = 1240;
const A4_H = 1754;
const MARGIN = 68;
const CONTENT_W = A4_W - MARGIN * 2;
const FONT_FAMILY = "'Hiragino Kaku Gothic ProN', 'Hiragino Sans', 'Noto Sans JP', 'Yu Gothic', Meiryo, sans-serif";

function todayStamp(): { compact: string; display: string } {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return { compact: `${y}${m}${day}`, display: `${y}/${m}/${day}` };
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 持ち物リスト CSV (UTF-8 BOM付き、将来のCSV復元用にライトIDを含む) を生成 */
export function buildPackingCsv(summary: BatterySummary, memo: string): string {
  const header = [
    '区分',
    'ライトID',
    'シリーズ名',
    '個別名',
    '振り分け',
    '対象',
    '本数',
    '電池型番',
    '1本あたり電池数',
    '電池小計',
    '要ドライバー',
    'チェック',
  ];

  const rows: (string | number)[][] = [header];

  for (const { item, qty } of summary.selected) {
    const validBats = item.batteries.filter((b) => b.type);
    const batTypes = validBats.map((b) => b.type).join(' + ');
    const batPerUnit = validBats.map((b) => b.count || 0).join(' + ');
    const batSubtotal = validBats.map((b) => (b.count || 0) * qty).join(' + ');
    rows.push([
      'ライト',
      item.id,
      seriesShortTitle(item.series),
      item.label,
      item.variantType,
      itemTargetLabel(item),
      qty,
      batTypes,
      batPerUnit,
      batSubtotal,
      item.needsDriver ? '要' : '不要',
      '',
    ]);
  }

  for (const b of summary.batteries) {
    rows.push(['電池合計', '', '', b.type, '', '', '', b.type, '', b.total, '', '']);
  }

  const cleanMemo = memo.trim();
  if (cleanMemo) {
    for (const line of cleanMemo.split(/\r?\n/)) {
      if (!line.trim()) continue;
      rows.push(['メモ', '', '', line.trim(), '', '', '', '', '', '', '', '']);
    }
  }

  return `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 4): string[] {
  const rawLines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const raw of rawLines) {
    if (!raw) {
      out.push('');
      continue;
    }
    let cur = '';
    for (const ch of raw) {
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        out.push(cur);
        cur = ch;
        if (out.length >= maxLines) break;
      } else {
        cur += ch;
      }
    }
    if (out.length >= maxLines) break;
    if (cur) out.push(cur);
  }
  if (out.length > maxLines) out.length = maxLines;
  return out;
}

/** A4縦・白背景・表形式の印刷用 PNG DataURL 配列を純 Canvas API で生成 (複数ページ自動分割) */
export function renderPackingPagesToPng(summary: BatterySummary, opts: { title: string; memo: string }): string[] {
  const stamp = todayStamp();
  const title = opts.title.trim() || 'ライブ持ち物リスト（ライト・電池）';
  const memo = opts.memo.trim();

  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];

  const createPage = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d')!;
    pages.push({ canvas, ctx });

    // 白背景
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);

    // 上部の細いブランドライン (#0fbe94)
    ctx.fillStyle = '#0fbe94';
    ctx.fillRect(0, 0, A4_W, 12);

    // ヘッダー
    let y = MARGIN + 8;
    ctx.fillStyle = '#1c1917';
    ctx.font = `700 34px ${FONT_FAMILY}`;
    ctx.textBaseline = 'top';
    const titleLines = wrapText(ctx, title, CONTENT_W - 220, 2);
    for (const line of titleLines) {
      ctx.fillText(line, MARGIN, y);
      y += 42;
    }

    ctx.fillStyle = '#57534e';
    ctx.font = `400 20px ${FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.fillText(`作成日: ${stamp.display}`, A4_W - MARGIN, MARGIN + 10);
    ctx.fillText(`ライト ${summary.itemKinds}種 / 計 ${summary.totalLights}本`, A4_W - MARGIN, MARGIN + 38);
    ctx.textAlign = 'left';

    y = Math.max(y, MARGIN + 72);
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(MARGIN, y);
    ctx.lineTo(A4_W - MARGIN, y);
    ctx.stroke();

    return { canvas, ctx, y: y + 24 };
  };

  let cur = createPage();
  const BOTTOM_LIMIT = A4_H - 90;

  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (cur.y + needed > BOTTOM_LIMIT) {
      cur = createPage();
      onNewPage?.();
    }
  };

  const drawSectionHeading = (label: string) => {
    ensureSpace(56);
    cur.ctx.fillStyle = '#0fbe94';
    cur.ctx.fillRect(MARGIN, cur.y + 4, 6, 26);
    cur.ctx.fillStyle = '#075041';
    cur.ctx.font = `700 24px ${FONT_FAMILY}`;
    cur.ctx.fillText(label, MARGIN + 16, cur.y + 2);
    cur.y += 42;
  };

  const drawCheckbox = (x: number, y: number, size = 20) => {
    cur.ctx.strokeStyle = '#44403c';
    cur.ctx.lineWidth = 2;
    cur.ctx.strokeRect(x, y, size, size);
  };

  // --- セクション1: 必要な電池（合計） ---
  drawSectionHeading('必要な電池（合計）');

  if (summary.batteries.length > 0) {
    const batCols = [
      { label: '済', w: 68 },
      { label: '電池型番', w: 320 },
      { label: '必要個数', w: 220 },
      { label: '内訳メモ', w: CONTENT_W - 608 },
    ];
    const drawBatHeader = () => {
      const h = 42;
      cur.ctx.fillStyle = '#f5f5f4';
      cur.ctx.fillRect(MARGIN, cur.y, CONTENT_W, h);
      cur.ctx.strokeStyle = '#a8a29e';
      cur.ctx.lineWidth = 1.5;
      cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, h);
      cur.ctx.fillStyle = '#292524';
      cur.ctx.font = `700 19px ${FONT_FAMILY}`;
      let x = MARGIN;
      for (const col of batCols) {
        cur.ctx.fillText(col.label, x + 12, cur.y + 11);
        x += col.w;
      }
      cur.y += h;
    };
    drawBatHeader();

    for (const b of summary.batteries) {
      const noteStr = b.breakdown.map((r) => `${r.item.label}×${r.qty}`).join(' / ');
      cur.ctx.font = `400 17px ${FONT_FAMILY}`;
      const noteLines = wrapText(cur.ctx, noteStr, batCols[3].w - 24, 2);
      const rowH = Math.max(46, noteLines.length * 24 + 18);
      ensureSpace(rowH, drawBatHeader);

      cur.ctx.strokeStyle = '#d6d3d1';
      cur.ctx.lineWidth = 1;
      cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, rowH);

      // 縦罫線
      let x = MARGIN;
      for (let i = 0; i < batCols.length - 1; i++) {
        x += batCols[i].w;
        cur.ctx.beginPath();
        cur.ctx.moveTo(x, cur.y);
        cur.ctx.lineTo(x, cur.y + rowH);
        cur.ctx.stroke();
      }

      drawCheckbox(MARGIN + 24, cur.y + Math.floor((rowH - 20) / 2), 20);

      cur.ctx.fillStyle = '#1c1917';
      cur.ctx.font = `700 22px ${FONT_FAMILY}`;
      cur.ctx.fillText(b.type, MARGIN + batCols[0].w + 14, cur.y + 12);

      cur.ctx.fillStyle = '#075041';
      cur.ctx.font = `700 24px ${FONT_FAMILY}`;
      cur.ctx.fillText(`${b.total} 個`, MARGIN + batCols[0].w + batCols[1].w + 14, cur.y + 10);

      cur.ctx.fillStyle = '#57534e';
      cur.ctx.font = `400 17px ${FONT_FAMILY}`;
      noteLines.forEach((line, idx) => {
        cur.ctx.fillText(line, MARGIN + batCols[0].w + batCols[1].w + batCols[2].w + 12, cur.y + 11 + idx * 23);
      });

      cur.y += rowH;
    }
  } else {
    cur.ctx.fillStyle = '#57534e';
    cur.ctx.font = `400 19px ${FONT_FAMILY}`;
    cur.ctx.fillText('電池の集計対象がありません。', MARGIN, cur.y);
    cur.y += 32;
  }

  // ドライバー警告ボックス
  if (summary.driverItems.length > 0) {
    const names = summary.driverItems.map((r) => `${r.item.displayName}(${r.qty}本)`).join(' / ');
    cur.ctx.font = `400 18px ${FONT_FAMILY}`;
    const lines = wrapText(cur.ctx, `対象: ${names}`, CONTENT_W - 36, 3);
    const boxH = 44 + lines.length * 24 + 12;
    cur.y += 14;
    ensureSpace(boxH);
    cur.ctx.fillStyle = '#fffbeb';
    cur.ctx.fillRect(MARGIN, cur.y, CONTENT_W, boxH);
    cur.ctx.strokeStyle = '#d97706';
    cur.ctx.lineWidth = 2;
    cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, boxH);

    cur.ctx.fillStyle = '#92400e';
    cur.ctx.font = `700 20px ${FONT_FAMILY}`;
    cur.ctx.fillText('※ 電池交換にドライバーが必要です', MARGIN + 18, cur.y + 14);
    cur.ctx.font = `400 18px ${FONT_FAMILY}`;
    lines.forEach((line, i) => {
      cur.ctx.fillText(line, MARGIN + 18, cur.y + 44 + i * 24);
    });
    cur.y += boxH;
  }

  cur.y += 28;

  // --- セクション2: 持ち出すライト一覧 ---
  drawSectionHeading(`持ち出すライト一覧（${summary.itemKinds}種 / 計 ${summary.totalLights}本）`);

  const lightCols = [
    { label: '済', w: 58 },
    { label: 'ライト名（シリーズ / 個別）', w: 480 },
    { label: '対象', w: 180 },
    { label: '本数', w: 86 },
    { label: '電池', w: 164 },
    { label: '備考', w: CONTENT_W - 968 },
  ];

  const drawLightHeader = () => {
    const h = 42;
    cur.ctx.fillStyle = '#f5f5f4';
    cur.ctx.fillRect(MARGIN, cur.y, CONTENT_W, h);
    cur.ctx.strokeStyle = '#a8a29e';
    cur.ctx.lineWidth = 1.5;
    cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, h);
    cur.ctx.fillStyle = '#292524';
    cur.ctx.font = `700 18px ${FONT_FAMILY}`;
    let x = MARGIN;
    for (const col of lightCols) {
      cur.ctx.fillText(col.label, x + 10, cur.y + 11);
      x += col.w;
    }
    cur.y += h;
  };
  drawLightHeader();

  for (const { item, qty } of summary.selected) {
    const hexes = itemColorHexes(item).slice(0, 8);
    const namePad = hexes.length > 0 ? 16 + hexes.length * 16 : 10;
    cur.ctx.font = `600 18px ${FONT_FAMILY}`;
    const nameLines = wrapText(cur.ctx, item.displayName, lightCols[1].w - namePad - 10, 2);

    cur.ctx.font = `400 17px ${FONT_FAMILY}`;
    const targetLines = wrapText(cur.ctx, itemTargetLabel(item), lightCols[2].w - 18, 2);
    const batStr = item.batteries.map(batteryLabel).join('+') || '-';
    const batLines = wrapText(cur.ctx, batStr, lightCols[4].w - 16, 2);
    const noteParts = [item.needsDriver ? '要ドライバー' : '', item.note].filter(Boolean).join(' / ');
    const noteLines = noteParts ? wrapText(cur.ctx, noteParts, lightCols[5].w - 16, 2) : [];

    const maxLines = Math.max(nameLines.length, targetLines.length, batLines.length, noteLines.length, 1);
    const rowH = Math.max(46, maxLines * 24 + 18);
    ensureSpace(rowH, drawLightHeader);

    cur.ctx.strokeStyle = '#d6d3d1';
    cur.ctx.lineWidth = 1;
    cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, rowH);

    let x = MARGIN;
    for (let i = 0; i < lightCols.length - 1; i++) {
      x += lightCols[i].w;
      cur.ctx.beginPath();
      cur.ctx.moveTo(x, cur.y);
      cur.ctx.lineTo(x, cur.y + rowH);
      cur.ctx.stroke();
    }

    // 済チェック枠
    drawCheckbox(MARGIN + 19, cur.y + Math.floor((rowH - 20) / 2), 20);

    // ライト名 + 色ドット
    let colX = MARGIN + lightCols[0].w;
    hexes.forEach((hex, i) => {
      cur.ctx.fillStyle = hex;
      cur.ctx.beginPath();
      cur.ctx.arc(colX + 16 + i * 16, cur.y + 22, 6, 0, Math.PI * 2);
      cur.ctx.fill();
      cur.ctx.strokeStyle = '#a8a29e';
      cur.ctx.lineWidth = 1;
      cur.ctx.stroke();
    });
    cur.ctx.fillStyle = '#1c1917';
    cur.ctx.font = `600 18px ${FONT_FAMILY}`;
    nameLines.forEach((line, i) => {
      cur.ctx.fillText(line, colX + namePad, cur.y + 11 + i * 24);
    });

    // 対象
    colX += lightCols[1].w;
    cur.ctx.fillStyle = '#44403c';
    cur.ctx.font = `400 17px ${FONT_FAMILY}`;
    targetLines.forEach((line, i) => {
      cur.ctx.fillText(line, colX + 10, cur.y + 11 + i * 24);
    });

    // 本数
    colX += lightCols[2].w;
    cur.ctx.fillStyle = '#1c1917';
    cur.ctx.font = `700 20px ${FONT_FAMILY}`;
    cur.ctx.textAlign = 'right';
    cur.ctx.fillText(`${qty}本`, colX + lightCols[3].w - 12, cur.y + 11);
    cur.ctx.textAlign = 'left';

    // 電池
    colX += lightCols[3].w;
    cur.ctx.fillStyle = '#292524';
    cur.ctx.font = `400 17px ${FONT_FAMILY}`;
    batLines.forEach((line, i) => {
      cur.ctx.fillText(line, colX + 10, cur.y + 11 + i * 24);
    });

    // 備考
    colX += lightCols[4].w;
    cur.ctx.fillStyle = item.needsDriver ? '#b45309' : '#57534e';
    cur.ctx.font = `400 16px ${FONT_FAMILY}`;
    noteLines.forEach((line, i) => {
      cur.ctx.fillText(line, colX + 10, cur.y + 12 + i * 23);
    });

    cur.y += rowH;
  }

  // --- セクション3: 自由メモ (入力があるときだけ描画) ---
  if (memo) {
    cur.y += 28;
    cur.ctx.font = `400 19px ${FONT_FAMILY}`;
    const memoLines = wrapText(cur.ctx, memo, CONTENT_W - 36, 40);
    const drawMemoChunk = (chunk: string[], continued: boolean) => {
      drawSectionHeading(continued ? 'メモ（続き）' : 'メモ');
      const boxH = chunk.length * 28 + 28;
      cur.ctx.fillStyle = '#ffffff';
      cur.ctx.fillRect(MARGIN, cur.y, CONTENT_W, boxH);
      cur.ctx.strokeStyle = '#a8a29e';
      cur.ctx.lineWidth = 1.5;
      cur.ctx.strokeRect(MARGIN, cur.y, CONTENT_W, boxH);
      cur.ctx.fillStyle = '#1c1917';
      cur.ctx.font = `400 19px ${FONT_FAMILY}`;
      chunk.forEach((line, i) => {
        cur.ctx.fillText(line, MARGIN + 18, cur.y + 14 + i * 28);
      });
      cur.y += boxH;
    };

    let idx = 0;
    let continued = false;
    while (idx < memoLines.length) {
      if (cur.y + 120 > BOTTOM_LIMIT) cur = createPage();
      const availLines = Math.max(1, Math.floor((BOTTOM_LIMIT - cur.y - 74) / 28));
      const chunk = memoLines.slice(idx, idx + availLines);
      drawMemoChunk(chunk, continued);
      idx += chunk.length;
      continued = true;
    }
  }

  // フッター (全ページにページ番号を追記)
  const totalPages = pages.length;
  pages.forEach(({ ctx }, i) => {
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, A4_H - 64);
    ctx.lineTo(A4_W - MARGIN, A4_H - 64);
    ctx.stroke();

    ctx.fillStyle = '#78716c';
    ctx.font = `400 16px ${FONT_FAMILY}`;
    ctx.fillText(`${siteConfig.title} - 公式ライト持ち物リスト`, MARGIN, A4_H - 50);
    ctx.textAlign = 'right';
    ctx.fillText(`${i + 1} / ${totalPages}`, A4_W - MARGIN, A4_H - 50);
    ctx.textAlign = 'left';
  });

  return pages.map((p) => p.canvas.toDataURL('image/png'));
}

/** ブラウザ印刷 (@media print) 用の HTML テーブルを組み立てる */
function buildPrintHtml(summary: BatterySummary, opts: { title: string; memo: string }): string {
  const stamp = todayStamp();
  const title = opts.title.trim() || 'ライブ持ち物リスト（ライト・電池）';
  const memo = opts.memo.trim();

  const batteryTable = summary.batteries.length > 0
    ? `<table class="w-full border-collapse text-sm">
  <thead>
    <tr class="bg-stone-100">
      <th class="w-10 border border-stone-400 px-2 py-1.5 text-center">済</th>
      <th class="border border-stone-400 px-2 py-1.5 text-left">電池型番</th>
      <th class="w-28 border border-stone-400 px-2 py-1.5 text-right">必要個数</th>
      <th class="border border-stone-400 px-2 py-1.5 text-left">内訳</th>
    </tr>
  </thead>
  <tbody>
    ${summary.batteries.map((b) => `<tr>
      <td class="border border-stone-400 px-2 py-1.5 text-center">□</td>
      <td class="border border-stone-400 px-2 py-1.5 font-bold">${esc(b.type)}</td>
      <td class="border border-stone-400 px-2 py-1.5 text-right font-bold">${b.total} 個</td>
      <td class="border border-stone-400 px-2 py-1.5 text-xs text-stone-700">${esc(b.breakdown.map((r) => `${r.item.label}×${r.qty}`).join(' / '))}</td>
    </tr>`).join('')}
  </tbody>
</table>`
    : '<p class="text-sm text-stone-600">電池の集計対象がありません。</p>';

  const driverBox = summary.driverItems.length > 0
    ? `<div class="mt-3 rounded border border-amber-500 bg-amber-50 px-3 py-2 text-xs text-amber-950">
  <p class="font-bold">※ 電池交換にドライバーが必要です</p>
  <p class="mt-0.5">対象: ${esc(summary.driverItems.map((r) => `${r.item.displayName}(${r.qty}本)`).join(' / '))}</p>
</div>`
    : '';

  const lightsTable = `<table class="w-full border-collapse text-sm">
  <thead>
    <tr class="bg-stone-100">
      <th class="w-10 border border-stone-400 px-2 py-1.5 text-center">済</th>
      <th class="border border-stone-400 px-2 py-1.5 text-left">ライト名</th>
      <th class="border border-stone-400 px-2 py-1.5 text-left">対象</th>
      <th class="w-16 border border-stone-400 px-2 py-1.5 text-right">本数</th>
      <th class="w-28 border border-stone-400 px-2 py-1.5 text-left">電池</th>
      <th class="border border-stone-400 px-2 py-1.5 text-left">備考</th>
    </tr>
  </thead>
  <tbody>
    ${summary.selected.map(({ item, qty }) => {
      const mark = variationIconHtml(item);
      const note = [item.needsDriver ? '要ドライバー' : '', item.note].filter(Boolean).join(' / ');
      return `<tr>
      <td class="border border-stone-400 px-2 py-1.5 text-center">□</td>
      <td class="border border-stone-400 px-2 py-1.5 font-medium">
        ${mark ? `<span class="mr-1.5">${mark}</span>` : ''}${esc(item.displayName)}
      </td>
      <td class="border border-stone-400 px-2 py-1.5 text-xs">${esc(itemTargetLabel(item))}</td>
      <td class="border border-stone-400 px-2 py-1.5 text-right font-bold">${qty}本</td>
      <td class="border border-stone-400 px-2 py-1.5 text-xs">${esc(item.batteries.map(batteryLabel).join(' + ') || '-')}</td>
      <td class="border border-stone-400 px-2 py-1.5 text-xs">${esc(note)}</td>
    </tr>`;
    }).join('')}
  </tbody>
</table>`;

  const memoSection = memo
    ? `<section class="mt-5">
  <h2 class="mb-2 border-l-4 border-accent-500 pl-2 text-base font-bold text-stone-900">メモ</h2>
  <div class="whitespace-pre-wrap rounded border border-stone-400 p-3 text-sm leading-relaxed text-stone-900">${esc(memo)}</div>
</section>`
    : '';

  return `<div class="bg-white text-stone-900">
  <header class="mb-4 flex items-end justify-between border-b-2 border-stone-800 pb-2">
    <h1 class="text-xl font-bold">${esc(title)}</h1>
    <p class="text-xs text-stone-600">作成日: ${stamp.display} / ライト ${summary.itemKinds}種・計 ${summary.totalLights}本</p>
  </header>
  <section class="mb-5">
    <h2 class="mb-2 border-l-4 border-accent-500 pl-2 text-base font-bold text-stone-900">必要な電池（合計）</h2>
    ${batteryTable}
    ${driverBox}
  </section>
  <section>
    <h2 class="mb-2 border-l-4 border-accent-500 pl-2 text-base font-bold text-stone-900">持ち出すライト一覧</h2>
    ${lightsTable}
  </section>
  ${memoSection}
</div>`;
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function initLightsExport(calc: LightsCalcController): void {
  if (siteConfig.channel !== 'work') return;
  const modal = $('lc-export-modal');
  if (!modal) return;
  const backdrop = $('lc-export-backdrop');
  const closeBtn = $<HTMLButtonElement>('lc-export-close');
  const titleInput = $<HTMLInputElement>('le-title');
  const memoInput = $<HTMLTextAreaElement>('le-memo');
  const summaryInfo = $('le-summary-info');
  const csvBtn = $<HTMLButtonElement>('le-download-csv');
  const pngBtn = $<HTMLButtonElement>('le-render-png');
  const pngSaveBtn = $<HTMLButtonElement>('le-download-png');
  const printBtn = $<HTMLButtonElement>('le-print');
  const previewWrap = $('le-preview-wrap');
  const previewList = $('le-preview-list');
  const printSheet = $('lc-print-sheet');

  let renderedPngs: string[] = [];
  let modalOpen = false;

  function renderSlots(summary: BatterySummary): void {
    const slots = document.querySelectorAll<HTMLElement>('[data-export-slot]');
    const html = siteConfig.channel === 'work' && summary.totalLights > 0
      ? `<div class="space-y-2 border-t border-stone-200 pt-3">
  <button type="button" data-open-export class="btn w-full">持ち物リストを出力 (CSV / PNG / 印刷)</button>
  <button type="button" data-quick-csv class="btn-outline w-full !py-1.5 !text-xs">CSV をすぐダウンロード</button>
</div>`
      : '';
    slots.forEach((slot) => {
      slot.innerHTML = html;
    });

    summaryInfo.textContent = `選択中: ライト ${summary.itemKinds}種 / 計 ${summary.totalLights}本` +
      (summary.batteries.length > 0 ? `（${summary.batteries.map((b) => `${b.type}×${b.total}`).join(' / ')}）` : '');
    const disabled = summary.totalLights === 0;
    csvBtn.disabled = disabled;
    pngBtn.disabled = disabled;
    printBtn.disabled = disabled;
  }

  function clearPreview(): void {
    renderedPngs = [];
    previewList.innerHTML = '';
    previewWrap.classList.add('hidden');
    pngSaveBtn.disabled = true;
  }

  function downloadCsv(): void {
    const summary = calc.getSummary();
    if (summary.totalLights === 0) return;
    const csv = buildPackingCsv(summary, memoInput.value);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `light-packing-list-${todayStamp().compact}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function generatePngPreview(): void {
    const summary = calc.getSummary();
    if (summary.totalLights === 0) return;
    renderedPngs = renderPackingPagesToPng(summary, {
      title: titleInput.value,
      memo: memoInput.value,
    });
    previewList.innerHTML = renderedPngs
      .map(
        (dataUrl, i) => `<figure class="space-y-1">
  <img src="${dataUrl}" alt="印刷用持ち物リスト プレビュー (${i + 1}/${renderedPngs.length}ページ)" class="w-full rounded-lg border border-stone-300 bg-white shadow-sm" />
  <figcaption class="text-center text-xs text-stone-500">A4縦 プレビュー (${i + 1} / ${renderedPngs.length} ページ)</figcaption>
</figure>`,
      )
      .join('');
    previewWrap.classList.remove('hidden');
    pngSaveBtn.disabled = false;
    pngSaveBtn.textContent = renderedPngs.length > 1 ? `PNG画像を保存 (${renderedPngs.length}枚)` : 'PNG画像を保存';
  }

  function downloadPngs(): void {
    if (renderedPngs.length === 0) generatePngPreview();
    const stamp = todayStamp().compact;
    renderedPngs.forEach((dataUrl, i) => {
      const suffix = renderedPngs.length > 1 ? `-p${i + 1}` : '';
      triggerDownload(dataUrl, `light-packing-list-${stamp}${suffix}.png`);
    });
  }

  function openPrint(): void {
    const summary = calc.getSummary();
    if (summary.totalLights === 0) return;
    printSheet.innerHTML = buildPrintHtml(summary, {
      title: titleInput.value,
      memo: memoInput.value,
    });
    window.print();
  }

  function setModalOpen(open: boolean): void {
    modalOpen = open;
    modal.classList.toggle('hidden', !open);
    document.body.classList.toggle('overflow-hidden', open);
    if (open) {
      clearPreview();
      // 開いたときに最新サマリーを反映してすぐ印刷プレビュー生成可能に
      renderSlots(calc.getSummary());
      titleInput.focus();
    }
  }

  // スロット内ボタンの委譲 (デスクトップ集計パネル・モバイルドロワー両対応)
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-open-export]')) {
      setModalOpen(true);
      return;
    }
    if (target.closest('[data-quick-csv]')) {
      downloadCsv();
    }
  });

  closeBtn.addEventListener('click', () => setModalOpen(false));
  backdrop.addEventListener('click', () => setModalOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalOpen) setModalOpen(false);
  });

  titleInput.addEventListener('input', clearPreview);
  memoInput.addEventListener('input', clearPreview);
  csvBtn.addEventListener('click', downloadCsv);
  pngBtn.addEventListener('click', generatePngPreview);
  pngSaveBtn.addEventListener('click', downloadPngs);
  printBtn.addEventListener('click', openPrint);

  // 集計内容が変わるたびにスロットを再描画 (選択解除時はモーダルも閉じる)
  calc.subscribe((summary) => {
    renderSlots(summary);
    if (modalOpen && summary.totalLights === 0) setModalOpen(false);
  });
}
