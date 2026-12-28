import type { LedgerLine } from '../../shared/payroll-rules.mjs';

// 급여명세서 이미지: 센터가 쓰던 명세서(example_payroll-receipt.png)의 배치를 브라우저 Canvas로 그린다. 서버에 올리거나 남기지 않는다.

export type SlipData = {
  title: string; institution: string;
  worker: { name: string; position: string; recipients: string[]; hours: number };
  pay: [string, number][]; deduct: [string, number][];
  payTotal: number; deductTotal: number; net: number; notes: string; payDate: string;
  /** 정정 명세서: 공제 칸과 합계 줄 대신 정정 전·후·차액만 그린다. */
  correction?: { netLabel: string };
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

/** 정정 명세서: 같은 그림틀에 원래·정정·차액을 적는다. n은 그 근로자의 정정 차수. */
export function correctionSlipData(month: string, n: number, correction: { original: number; corrected: number; diff: number; direction: 'pay' | 'recover'; reason: string; evidence: string },
  line: LedgerLine | undefined, payDate: string, institution: string): SlipData {
  const [year, number] = month.split('-').map(Number);
  const signed = correction.direction === 'pay' ? correction.diff : -correction.diff;
  const notes = ['세금 정산 기준 확인 필요', `사유: ${correction.reason}`, ...(correction.evidence ? [`근거: ${correction.evidence}`] : [])].join('\n');
  return {
    title: `${year}년 ${number}월분 급여 정정 ${n}차`, institution,
    worker: { name: line?.workerName ?? '', position: line?.position ?? '', recipients: Array.isArray(line?.recipients) ? line.recipients.map(String) : [], hours: amount(line?.hours) },
    pay: [['정정 전', correction.original], ['정정 후', correction.corrected], ['차액', signed]],
    deduct: [], payTotal: correction.corrected, deductTotal: 0, net: correction.diff, notes, payDate,
    correction: { netLabel: correction.direction === 'pay' ? '추가 지급액' : '반환액' }
  };
}
export const correctionSlipFileName = (month: string, name: string, n: number) => `${month}_${name}_급여정정_${n}차.png`;
export const slipFileName = (month: string, name: string) => `${month}_${name}_급여명세서.png`;

/** 귀속월 급여는 다음 달 25일에 지급한다(12월분은 다음 해 1월). */
export function slipPayDate(month: string) {
  const [year, number] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, number, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-25`;
}
/** 명세서에 적는 날짜: 2027-01-25 → 2027년 1월 25일 */
export const slipDateText = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${y}년 ${m}월 ${d}일` : iso;
};
/** 대상 수급자 칸의 글: 이름 안의 띄어쓰기에서는 줄을 바꾸지 않도록(줄바꿈은 쉼표 뒤에서) 이름 속 공백을 붙인다. */
export const recipientsText = (recipients: string[]) => recipients.map(name => name.trim().replace(/ /g, ' ')).filter(Boolean).join(', ') || '-';

/**
 * 폭에 맞춰 줄을 나눈다. 글자를 버리지 않는다: 공백에서 나누면 그 공백만 빠지고, 공백이 없으면 글자 단위로 나눈다.
 * measure는 글자 폭을 돌려주는 함수(캔버스의 measureText 또는 시험용 가짜).
 */
export function wrapText(measure: (text: string) => number, text: string, width: number) {
  const out: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!paragraph) { out.push(''); continue; }
    let current = '';
    for (const char of [...paragraph]) {
      const next = current + char;
      if (measure(next) <= width || !current) { current = next; continue; }
      const space = current.lastIndexOf(' ');
      if (space > 0 && char !== ' ') { out.push(current.slice(0, space)); current = current.slice(space + 1) + char; }
      else { out.push(current); current = char === ' ' ? '' : char; }
    }
    out.push(current);
  }
  return out;
}

// ---- 그리기 ----
const WIDTH = 1240, MARGIN = 40, INNER = WIDTH - MARGIN * 2, ROW = 46, PAD = 14;
const colors = { title: '#fcc896', band: '#d4d4d4', label: '#ececec', total: '#fff2cc', net: '#ffd98c', line: '#3a3a3a', text: '#111111' };
const won = (value: number) => value.toLocaleString('ko-KR');
const hoursText = (value: number) => (Math.round(value * 100) / 100).toLocaleString('ko-KR');
function fontStack() {
  const app = typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).fontFamily;
  return `${app ? app + ', ' : ''}'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif`;
}
// 한 장씩 차례로 그리므로 캔버스 하나를 다시 쓰고, 다 그린 뒤에는 크기를 0으로 줄여 메모리를 돌려준다.
let sharedCanvas: HTMLCanvasElement | null = null;

export async function renderSlipPng(data: SlipData, seal: HTMLImageElement): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts) await document.fonts.ready;
  const family = fontStack();
  const canvas = sharedCanvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이미지를 그릴 수 없는 브라우저입니다.');
  const font = (size: number, bold = false) => { ctx.font = `${bold ? '700 ' : ''}${size}px ${family}`; };
  /** 줄바꿈해 모두 보여 주는 칸의 줄 */
  const linesOf = (value: string, width: number, size: number, bold = false) => {
    font(size, bold); return wrapText(part => ctx.measureText(part).width, value, width - PAD * 2);
  };
  const x0 = MARGIN, quarter = INNER / 4, half = INNER / 2;

  // 먼저 줄 수를 세어 칸 높이를 정한다(긴 글은 잘리지 않고 칸이 커진다).
  const noteSize = 26, noteLine = 40, notePad = 30;
  const notes = data.notes.trim() ? linesOf(data.notes.trim(), INNER - notePad * 2 + PAD * 2, noteSize) : [];
  const institutionLines = linesOf(data.institution, INNER, 34);
  const recipientLines = linesOf(recipientsText(data.worker.recipients), quarter, 26);
  const footerSize = 26, footerLine = 68;
  const footer = [['위의 금액을 지급하였음을 증명함'], [slipDateText(data.payDate)], ['귀하의 노고에 진심으로 감사드립니다'],
    linesOf(`${data.institution} (인)`.trim(), INNER - 320, footerSize)];
  const footerRows = footer.reduce((sum, lines) => sum + lines.length, 0);
  const fix = data.correction;
  const itemRows = fix ? data.pay.length : Math.max(data.pay.length, 8);
  const infoRows = [ROW, Math.max(ROW, recipientLines.length * 34 + 12), ROW];
  const heights = { title: 96, institution: Math.max(72, institutionLines.length * 46 + 26), band: 62, info: infoRows.reduce((a, b) => a + b, 0), spacer: 36,
    section: 56, items: itemRows * ROW, total: fix ? 0 : 58, netBand: 62, net: 74,
    notes: notes.length ? notes.length * noteLine + notePad * 2 : 40, footer: footerRows * footerLine + 68 };
  const height = MARGIN * 2 + Object.values(heights).reduce((sum, value) => sum + value, 0);
  canvas.width = WIDTH; canvas.height = height;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, WIDTH, height);
  ctx.textBaseline = 'middle';

  const fill = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  const box = (x: number, y: number, w: number, h: number) => { ctx.strokeStyle = colors.line; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); };
  /** 짧은 칸(성명·직위·근로시간·금액): 넘치면 글자를 줄이고, 그래도 넘치면 말줄임. */
  const text = (value: string, x: number, y: number, w: number, h: number, size: number, align: 'center' | 'right' | 'left' = 'center', bold = false) => {
    const room = w - PAD * 2;
    let current = size;
    font(current, bold);
    while (ctx.measureText(value).width > room && current > size * 0.7) font(--current, bold);
    let shown = value;
    while (shown.length > 1 && ctx.measureText(shown).width > room) shown = shown.slice(0, -2) + '…';
    ctx.fillStyle = colors.text; ctx.textAlign = align;
    ctx.fillText(shown, align === 'center' ? x + w / 2 : align === 'right' ? x + w - PAD : x + PAD, y + h / 2 + 1);
  };
  /** 줄바꿈한 글을 칸 가운데에 그린다. */
  const block = (lines: string[], x: number, y: number, w: number, h: number, size: number, lineHeight: number, bold = false) => {
    font(size, bold); ctx.fillStyle = colors.text; ctx.textAlign = 'center';
    const top = y + (h - lines.length * lineHeight) / 2;
    lines.forEach((line, index) => ctx.fillText(line, x + w / 2, top + lineHeight * (index + 0.5) + 1));
  };

  let y = MARGIN;
  // 제목 띠
  fill(x0, y, INNER, heights.title, colors.title); box(x0, y, INNER, heights.title);
  text(data.title, x0, y, INNER, heights.title, 52, 'center', true); y += heights.title;
  // 기관명
  box(x0, y, INNER, heights.institution); block(institutionLines, x0, y, INNER, heights.institution, 34, 46); y += heights.institution;
  // 근로자 정보
  fill(x0, y, INNER, heights.band, colors.band); box(x0, y, INNER, heights.band); text('근로자 정보', x0, y, INNER, heights.band, 34); y += heights.band;
  const info: [string, string | string[], string, string][] = [
    ['성명', data.worker.name, '직위', data.worker.position || '-'],
    ['대상 수급자', recipientLines, '근로 시간', hoursText(data.worker.hours)],
    ['발급 목적', '급여 제공', '', '']
  ];
  info.forEach((cells, row) => {
    const h = infoRows[row];
    cells.forEach((value, index) => {
      const cx = x0 + quarter * index;
      if (index % 2 === 0) fill(cx, y, quarter, h, colors.label);
      box(cx, y, quarter, h);
      if (Array.isArray(value)) block(value, cx, y, quarter, h, 26, 34);
      else text(value, cx, y, quarter, h, 26);
    });
    y += h;
  });
  box(x0, y, INNER, heights.spacer); y += heights.spacer;
  // 지급·공제 2열
  if (fix) {
    fill(x0, y, INNER, heights.section, colors.label); box(x0, y, INNER, heights.section);
    text('정정 내역', x0, y, INNER, heights.section, 32); y += heights.section;
    data.pay.forEach(([label, value], row) => {
      const ry = y + row * ROW;
      fill(x0, ry, half, ROW, colors.label); box(x0, ry, half, ROW); box(x0 + half, ry, half, ROW);
      text(label, x0, ry, half, ROW, 26); text(won(value), x0 + half, ry, half, ROW, 26, 'right');
    });
    y += heights.items;
  } else for (const [index, label] of ['급여 제공 내역', '공제 내역'].entries()) {
    fill(x0 + half * index, y, half, heights.section, colors.label); box(x0 + half * index, y, half, heights.section);
    text(label, x0 + half * index, y, half, heights.section, 32);
  }
  if (!fix) {
  y += heights.section;
  // 공제는 고용보험 다음 한 줄을 비우고 본인부담금(예시와 같은 배치)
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
  }
  // 실제 지급액
  fill(x0, y, INNER, heights.netBand, colors.net); box(x0, y, INNER, heights.netBand); text(fix?.netLabel ?? '실제 지급액', x0, y, INNER, heights.netBand, 36); y += heights.netBand;
  box(x0, y, INNER, heights.net); text(`${won(data.net)} 원`, x0, y, INNER, heights.net, 40, 'center', true); y += heights.net;
  // 안내문
  box(x0, y, INNER, heights.notes);
  font(noteSize); ctx.fillStyle = colors.text; ctx.textAlign = 'left';
  notes.forEach((line, index) => ctx.fillText(line, x0 + notePad, y + notePad + noteLine * index + noteLine / 2));
  y += heights.notes;
  // 지급일·기관명·직인
  box(x0, y, INNER, heights.footer);
  const flat = footer.flat();
  const footerTop = y + 34;
  block(flat, x0, footerTop, INNER, flat.length * footerLine, footerSize, footerLine);
  // 직인은 예시처럼 감사 인사와 기관명 줄의 오른쪽 끝에 걸쳐 찍는다.
  font(footerSize);
  const tail = flat.slice(2);
  const lineEnd = Math.max(...tail.map(line => ctx.measureText(line).width)) / 2 + x0 + INNER / 2;
  const sealSize = 140, sealHeight = seal.naturalWidth ? sealSize * seal.naturalHeight / seal.naturalWidth : sealSize;
  const sealCenter = footerTop + footerLine * (2 + tail.length / 2);
  if (seal.naturalWidth) ctx.drawImage(seal, Math.min(lineEnd - sealSize * 0.15, x0 + INNER - sealSize - 10), sealCenter - sealHeight / 2, sealSize, sealHeight);
  // 바깥 굵은 테두리
  ctx.lineWidth = 4; ctx.strokeStyle = '#000000'; ctx.strokeRect(x0, MARGIN, INNER, height - MARGIN * 2);

  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    canvas.width = 0; canvas.height = 0;
    if (blob) resolve(blob); else reject(new Error('명세서 이미지를 만들지 못했습니다.'));
  }, 'image/png'));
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
