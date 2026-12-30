// 카톡용 변경 일정표를 PNG로 그린다. 배치(칸 내용·강조)는 shared/schedule-change-image-layout.mjs가 정하고,
// 여기서는 원본 포털 "서비스 일정표 (수급자)" 모양 그대로 선과 글자만 그린다.
import type { ImageLayout, Segment } from '../../shared/schedule-change-image-layout.mjs';

const W = 771, SCALE = 2, PAD = 14, INNER = W - PAD * 2;
const LINE = 14, CELL_PAD = 3, MIN_ROW = 57, HEAD_ROW = 24, LIST_ROW = 19;
const COLOR = { ink: '#000', struck: '#666', new: '#e00', sun: '#e00', sat: '#00e', mark: '#fff59a', band: '#f2f2f2', muted: '#555' };
const FAMILY = 'NanumGothicSchedule';
let fontReady: Promise<string> | null = null;

// 나눔고딕을 먼저 읽어 둔다. 못 읽으면 기기 글꼴로 그린다.
function loadFont() {
  return fontReady ??= (async () => {
    try {
      const face = new FontFace(FAMILY, `url(${import.meta.env.BASE_URL}fonts/NanumGothic-Regular.ttf)`);
      document.fonts.add(await face.load());
      return `${FAMILY}, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
    } catch {
      fontReady = null;
      return `'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
    }
  })();
}

export const scheduleImageFileName = (month: string, name: string) => `${month}_${name}_일정변경.png`;

export async function renderScheduleChangePng(layout: ImageLayout): Promise<Blob> {
  const family = await loadFont();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 그릴 수 없는 브라우저입니다.');
  const ctx: CanvasRenderingContext2D = context;
  const font = (size: number) => { ctx.font = `${size}px ${family}`; };
  const colW = INNER / 7;
  // 칸 경계를 정수로 맞춰 선이 겹쳐 두꺼워지지 않게 한다.
  const colX = (i: number) => Math.round(PAD + colW * i), colWidth = (i: number) => colX(i + 1) - colX(i);
  const rowHeights = layout.weeks.map(week => Math.max(MIN_ROW, CELL_PAD * 2 + LINE * (1 + Math.max(0, ...week.map(c => c?.lines.length ?? 0))) + 2));
  const calTop = 172;
  const calBottom = calTop + HEAD_ROW + rowHeights.reduce((a, b) => a + b, 0);
  const listTop = calBottom + 14;
  const listHeight = layout.list.length ? 21 + layout.list.length * LIST_ROW : 0;
  const height = (layout.list.length ? listTop + listHeight : calBottom) + 18;
  canvas.width = W * SCALE; canvas.height = height * SCALE;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, height);
  ctx.textBaseline = 'alphabetic';

  // 글자가 칸보다 넓으면 9px까지 줄이고, 그래도 넘치면 잘라 낸다.
  const fitText = (text: string, x: number, y: number, max: number, size: number, color: string, align: CanvasTextAlign = 'left') => {
    let s = size; font(s);
    while (ctx.measureText(text).width > max && s > 9) { s -= 0.5; font(s); }
    ctx.fillStyle = color; ctx.textAlign = align;
    ctx.save(); ctx.beginPath(); ctx.rect(align === 'right' ? x - max : align === 'center' ? x - max / 2 : x, y - size - 2, max, size + 6); ctx.clip();
    ctx.fillText(text, x, y); ctx.restore();
    return Math.min(max, ctx.measureText(text).width);
  };
  const box = (x: number, y: number, w: number, h: number) => { ctx.strokeStyle = COLOR.ink; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h)); };

  // 제목 줄
  font(22); ctx.fillStyle = COLOR.ink;
  const [title1, title2, title3] = [layout.title, '방문요양', '서비스 일정표 (수급자)'];
  ctx.textAlign = 'left'; ctx.fillText(title1, PAD + 10, 46);
  ctx.textAlign = 'center'; ctx.fillText(title2, W * 0.45, 46);
  ctx.textAlign = 'right'; ctx.fillText(title3, W - PAD - 10, 46);
  fitText(layout.printed, W - PAD - 4, 96, INNER, 11, COLOR.ink, 'right');

  // 머리 표
  const edges = [0, 0.28, 0.48, 1].map(r => Math.round(PAD + r * INNER)), widths = [0, 1, 2].map(i => edges[i + 1] - edges[i]);
  let x = PAD;
  layout.header.forEach(([label, value], i) => {
    box(x, 104, widths[i], 20); box(x, 124, widths[i], 20);
    fitText(label, x + widths[i] / 2, 118, widths[i] - 6, 11.5, COLOR.ink, 'center');
    fitText(value, x + widths[i] / 2, 138, widths[i] - 6, 12, COLOR.ink, 'center');
    x += widths[i];
  });

  // 달력 머리
  ['일', '월', '화', '수', '목', '금', '토'].forEach((d, i) => {
    box(colX(i), calTop, colWidth(i), HEAD_ROW);
    fitText(d, colX(i) + colWidth(i) / 2, calTop + 16, colW - 6, 12, i === 0 ? COLOR.sun : i === 6 ? COLOR.sat : COLOR.ink, 'center');
  });

  // 칸
  let y = calTop + HEAD_ROW;
  layout.weeks.forEach((week, r) => {
    const h = rowHeights[r];
    week.forEach((cell, i) => {
      const cx = colX(i), cw = colWidth(i);
      if (cell?.highlight) { ctx.fillStyle = COLOR.mark; ctx.fillRect(cx, y, cw, h); }
      box(cx, y, cw, h);
      if (!cell) return;
      const max = cw - CELL_PAD * 2 - (cell.highlight ? 3 : 0);
      const label = cell.holiday ? cell.label.replace(/^(\d+)/, `$1  ${cell.holiday}`) : cell.label;
      fitText(label, cx + CELL_PAD, y + CELL_PAD + 11, cell.highlight ? max - 28 : max, 11.5, cell.tone === 'sun' ? COLOR.sun : cell.tone === 'sat' ? COLOR.sat : COLOR.ink);
      cell.lines.forEach((line, li) => drawLine(line, cx + CELL_PAD, y + CELL_PAD + 11 + LINE * (li + 1), max));
      if (cell.highlight) {
        ctx.strokeStyle = COLOR.new; ctx.lineWidth = 3; ctx.strokeRect(cx + 1.5, y + 1.5, cw - 3, h - 3);
        font(10); const tw = ctx.measureText('변경').width + 6;
        ctx.fillStyle = COLOR.new; ctx.fillRect(cx + cw - tw - 4, y + 4, tw, 13);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText('변경', cx + cw - tw - 1, y + 14);
      }
    });
    y += h;
  });

  function drawLine(line: Segment[], left: number, base: number, max: number) {
    let cx = left;
    for (const seg of line) {
      const room = left + max - cx;
      if (room <= 0) break;
      const w = fitText(seg.text, cx, base, room, 11.5, seg.style === 'struck' ? COLOR.struck : seg.style === 'new' ? COLOR.new : COLOR.ink);
      if (seg.style === 'struck') {
        const lead = seg.text.length - seg.text.trimStart().length ? ctx.measureText(' ').width : 0;
        ctx.strokeStyle = COLOR.struck; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx + lead, base - 4); ctx.lineTo(cx + w, base - 4); ctx.stroke();
      }
      cx += w;
    }
  }

  // 변경 내용
  if (layout.list.length) {
    box(PAD, listTop, INNER, listHeight);
    ctx.fillStyle = COLOR.band; ctx.fillRect(PAD + 1, listTop + 1, INNER - 1, 20);
    ctx.strokeStyle = COLOR.ink; ctx.beginPath(); ctx.moveTo(PAD, listTop + 21.5); ctx.lineTo(PAD + INNER, listTop + 21.5); ctx.stroke();
    fitText(`변경 내용 ${layout.list.length}건`, PAD + 8, listTop + 15, INNER - 16, 12, COLOR.ink);
    layout.list.forEach((item, i) => {
      const base = listTop + 21 + LIST_ROW * i + 14;
      if (i) { ctx.strokeStyle = '#999'; ctx.setLineDash([1, 2]); ctx.beginPath(); ctx.moveTo(PAD + 1, base - 14.5); ctx.lineTo(PAD + INNER - 1, base - 14.5); ctx.stroke(); ctx.setLineDash([]); }
      fitText(item.date, PAD + 8, base, 44, 12, COLOR.ink);
      const reasonW = Math.min(240, INNER * 0.35);
      fitText(item.text, PAD + 60, base, INNER - 60 - reasonW - 16, 12, COLOR.ink);
      fitText(item.reason, PAD + INNER - 8, base, reasonW, 12, COLOR.muted, 'right');
    });
  }

  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    canvas.width = 0; canvas.height = 0;
    if (blob) resolve(blob); else reject(new Error('이미지를 만들지 못했습니다.'));
  }, 'image/png'));
}
