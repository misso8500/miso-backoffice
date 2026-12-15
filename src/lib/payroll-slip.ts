import type { LedgerLine } from '../../shared/payroll-rules.mjs';

// 급여명세서 이미지: 센터가 쓰던 명세서(example_payroll-receipt.png)의 배치를 브라우저 Canvas로 그린다. 서버에 올리거나 남기지 않는다.

export type SlipData = {
  title: string; institution: string;
  worker: { name: string; position: string; recipients: string[]; hours: number };
  pay: [string, number][]; deduct: [string, number][];
  payTotal: number; deductTotal: number; net: number; notes: string; payDate: string;
};

const amount = (value: unknown) => Number(value) || 0;

/** 확정·가져온 달의 한 사람 줄로 명세서 내용을 만든다. 근로자의 날 수당은 0이 아닐 때만 휴일수당 뒤에 넣는다. */
export function slipData(month: string, line: LedgerLine, payDate: string, institution: string, notes: string): SlipData {
  const [year, number] = month.split('-').map(Number);
  const items = line.items ?? ({} as LedgerLine['items']);
  const d = line.deductions ?? ({} as LedgerLine['deductions']);
  const laborDay = amount(items.laborDay);
  const pay: [string, number][] = [
    ['기본급', amount(items.base)], ['주휴수당', amount(items.weeklyHoliday)], ['휴일수당', amount(items.holiday)],
    ...(laborDay ? [['근로자의 날 수당', laborDay] as [string, number]] : []),
    ['연차수당', amount(items.annualLeave)], ['장기근속장려금', amount(items.longevity)], ['중증수급자 가산', amount(items.severe)],
    ['보수교육환급', amount(items.education)], ['차량수당', amount(items.vehicle)], ['식대', amount(items.meal)], ['기타수당', amount(items.otherNonTaxable)]
  ];
  const deduct: [string, number][] = [
    ['소득세', amount(d.incomeTax)], ['주민세', amount(d.localTax)], ['국민연금', amount(d.pension)], ['건강보험', amount(d.health)],
    ['장기요양', amount(d.care)], ['고용보험', amount(d.employment)], ['본인부담금', amount(line.copay)]
  ];
  return {
    title: `${year}년 ${number}월 급여명세서`, institution,
    worker: { name: line.workerName ?? '', position: line.position ?? '', recipients: Array.isArray(line.recipients) ? line.recipients.map(String) : [], hours: amount(line.hours) },
    pay, deduct, payTotal: amount(line.gross), deductTotal: amount(line.deductionTotal) + amount(line.copay), net: amount(line.net),
    notes, payDate
  };
}

export const slipFileName = (month: string, name: string) => `${month}_${name}_급여명세서.png`;

// ---- 그리기 ----
const WIDTH = 1240, MARGIN = 40, INNER = WIDTH - MARGIN * 2, ROW = 46;
const colors = { title: '#fcc896', band: '#d4d4d4', label: '#ececec', total: '#fff2cc', net: '#ffd98c', line: '#3a3a3a', text: '#111111' };
const won = (value: number) => value.toLocaleString('ko-KR');
const hoursText = (value: number) => (Math.round(value * 100) / 100).toLocaleString('ko-KR');
const koreanDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${y}년 ${m}월 ${d}일` : iso;
};
function fontStack() {
  const app = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).fontFamily;
  return `${app ? app + ', ' : ''}'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif`;
}

/** 안내문을 줄바꿈하고 폭에 맞춰 나눈다(한글은 글자 단위, 공백이 있으면 그 자리에서). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!paragraph) { out.push(''); continue; }
    let current = '';
    for (const char of [...paragraph]) {
      const next = current + char;
      if (ctx.measureText(next).width <= width || !current) { current = next; continue; }
      const space = current.lastIndexOf(' ');
      if (space > 0 && char !== ' ') { out.push(current.slice(0, space)); current = current.slice(space + 1) + char; }
      else { out.push(current); current = char === ' ' ? '' : char; }
    }
    out.push(current);
  }
  return out;
}

export async function renderSlipPng(data: SlipData, seal: HTMLImageElement): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts) await document.fonts.ready;
  const family = fontStack();
  const canvas = document.createElement('canvas');
  const measure = canvas.getContext('2d');
  if (!measure) throw new Error('이미지를 그릴 수 없는 브라우저입니다.');
  const noteSize = 26, noteLine = 40, notePad = 30;
  measure.font = `${noteSize}px ${family}`;
  const notes = data.notes.trim() ? wrap(measure, data.notes.trim(), INNER - notePad * 2) : [];
  // 지급 항목은 10~11줄, 공제는 고용보험 다음 한 줄을 비우고 본인부담금(예시와 같은 배치)
  const itemRows = Math.max(data.pay.length, 8);
  const heights = { title: 96, institution: 72, band: 62, info: ROW * 3, spacer: 36, section: 56, items: itemRows * ROW, total: 58, netBand: 62, net: 74,
    notes: notes.length ? notes.length * noteLine + notePad * 2 : 40, footer: 340 };
  const height = MARGIN * 2 + Object.values(heights).reduce((sum, value) => sum + value, 0);
  canvas.width = WIDTH; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, WIDTH, height);
  ctx.textBaseline = 'middle';

  const font = (size: number, bold = false) => { ctx.font = `${bold ? '700 ' : ''}${size}px ${family}`; };
  const fill = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const box = (x: number, y: number, w: number, h: number) => { ctx.strokeStyle = colors.line; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); };
  /** 칸 안에 글자를 그린다. 넘치면 글자를 줄이고, 그래도 넘치면 말줄임. */
  const text = (value: string, x: number, y: number, w: number, h: number, size: number, align: 'center' | 'right' | 'left' = 'center', bold = false) => {
    const pad = 14, room = w - pad * 2;
    let current = size;
    font(current, bold);
    while (ctx.measureText(value).width > room && current > size * 0.7) font(--current, bold);
    let shown = value;
    while (shown.length > 1 && ctx.measureText(shown).width > room) shown = shown.slice(0, -2) + '…';
    ctx.fillStyle = colors.text; ctx.textAlign = align;
    ctx.fillText(shown, align === 'center' ? x + w / 2 : align === 'right' ? x + w - pad : x + pad, y + h / 2 + 1);
  };

  const x0 = MARGIN, quarter = INNER / 4, half = INNER / 2;
  let y = MARGIN;
  // 제목 띠
  fill(x0, y, INNER, heights.title, colors.title); box(x0, y, INNER, heights.title);
  text(data.title, x0, y, INNER, heights.title, 52, 'center', true); y += heights.title;
  // 기관명
  box(x0, y, INNER, heights.institution); text(data.institution, x0, y, INNER, heights.institution, 34); y += heights.institution;
  // 근로자 정보
  fill(x0, y, INNER, heights.band, colors.band); box(x0, y, INNER, heights.band); text('근로자 정보', x0, y, INNER, heights.band, 34); y += heights.band;
  const info: [string, string, string, string][] = [
    ['성명', data.worker.name, '직위', data.worker.position || '-'],
    ['대상 수급자', data.worker.recipients.join(', ') || '-', '근로 시간', hoursText(data.worker.hours)],
    ['발급 목적', '급여 제공', '', '']
  ];
  for (const cells of info) {
    cells.forEach((value, index) => {
      const cx = x0 + quarter * index;
      if (index % 2 === 0) fill(cx, y, quarter, ROW, colors.label);
      box(cx, y, quarter, ROW); text(value, cx, y, quarter, ROW, 26);
    });
    y += ROW;
  }
  box(x0, y, INNER, heights.spacer); y += heights.spacer;
  // 지급·공제 2열
  for (const [index, label] of ['급여 제공 내역', '공제 내역'].entries()) {
    fill(x0 + half * index, y, half, heights.section, colors.label); box(x0 + half * index, y, half, heights.section);
    text(label, x0 + half * index, y, half, heights.section, 32);
  }
  y += heights.section;
  const deductAt = (row: number) => row < 6 ? data.deduct[row] : row === 7 ? data.deduct[6] : undefined;
  fill(x0, y, quarter, heights.items, colors.label); fill(x0 + half, y, quarter, heights.items, colors.label);
  for (let row = 0; row < itemRows; row++) {
    const ry = y + row * ROW;
    const pay = data.pay[row];
    if (pay) { text(pay[0], x0, ry, quarter, ROW, 26); text(won(pay[1]), x0 + quarter, ry, quarter, ROW, 26, 'right'); }
    const deduct = deductAt(row);
    if (deduct) { text(deduct[0], x0 + half, ry, quarter, ROW, 26); text(won(deduct[1]), x0 + half + quarter, ry, quarter, ROW, 26, 'right'); }
  }
  for (let col = 0; col < 4; col++) box(x0 + quarter * col, y, quarter, heights.items);
  y += heights.items;
  for (const [index, [label, value]] of ([['지급총액', data.payTotal], ['공제총액', data.deductTotal]] as const).entries()) {
    const cx = x0 + half * index;
    fill(cx, y, quarter, heights.total, colors.total); box(cx, y, quarter, heights.total); box(cx + quarter, y, quarter, heights.total);
    text(label, cx, y, quarter, heights.total, 32, 'center', true); text(won(value), cx + quarter, y, quarter, heights.total, 30, 'right', true);
  }
  y += heights.total;
  // 실제 지급액
  fill(x0, y, INNER, heights.netBand, colors.net); box(x0, y, INNER, heights.netBand); text('실제 지급액', x0, y, INNER, heights.netBand, 36); y += heights.netBand;
  box(x0, y, INNER, heights.net); text(`${won(data.net)} 원`, x0, y, INNER, heights.net, 40, 'center', true); y += heights.net;
  // 안내문
  box(x0, y, INNER, heights.notes);
  font(noteSize); ctx.fillStyle = colors.text; ctx.textAlign = 'left';
  notes.forEach((line, index) => ctx.fillText(line, x0 + notePad, y + notePad + noteLine * index + noteLine / 2));
  y += heights.notes;
  // 지급일·기관명·직인
  box(x0, y, INNER, heights.footer);
  const footer = ['위의 금액을 지급하였음을 증명함', koreanDate(data.payDate), '귀하의 노고에 진심으로 감사드립니다', `${data.institution} (인)`.trim()];
  const step = heights.footer / (footer.length + 1);
  footer.forEach((line, index) => text(line, x0, y + step * (index + 0.5), INNER, step, 26));
  // 직인은 예시처럼 마지막 두 줄(감사 인사·기관명) 오른쪽 끝에 걸쳐 찍는다.
  font(26);
  const lineEnd = Math.max(ctx.measureText(footer[2]).width, ctx.measureText(footer[3]).width) / 2 + x0 + INNER / 2;
  const sealSize = 140, sealHeight = seal.naturalWidth ? sealSize * seal.naturalHeight / seal.naturalWidth : sealSize;
  if (seal.naturalWidth) ctx.drawImage(seal, lineEnd - sealSize * 0.15, y + step * 3.5 - sealHeight / 2, sealSize, sealHeight);
  // 바깥 굵은 테두리
  ctx.lineWidth = 4; ctx.strokeStyle = '#000000'; ctx.strokeRect(x0, MARGIN, INNER, height - MARGIN * 2);

  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('명세서 이미지를 만들지 못했습니다.')), 'image/png'));
}

/** 직인 이미지를 불러온다(본인부담금 문서와 같은 파일). */
export function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('직인 이미지를 불러오지 못했습니다.'));
    image.src = src;
  });
}
