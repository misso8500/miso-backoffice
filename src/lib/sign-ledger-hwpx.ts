import { paperRowCount, LEDGER_ROWS_PER_PAGE, type LedgerBody } from '../../shared/sign-ledger.mjs';
import { issuedText, senderText, type Institution } from './sign-ledger.ts';

// 채우기용 한글 서식(public/templates/sign-ledger-fill.hwpx, scripts/generate-sign-ledger-hwpx.py)의 {{...}} 자리를 채운다.
// 18줄이 넘으면 마지막 서명 줄을 쪽 단위(18줄)로 복제한다.
const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n+/g, ' ');
const pad = (n: number) => String(n).padStart(2, '0');
const FIELDS = ['DATE', 'ITEM', 'RECIPIENT', 'SIGNER', 'RELATION'] as const;

/** section0.xml 한 장을 채운다(시험에서 바로 부른다). */
export function fillSection(section: string, ledger: LedgerBody, institution: Institution): string {
  const count = paperRowCount(ledger.rows.length), base = LEDGER_ROWS_PER_PAGE;
  let s = section;
  if (count > base) {
    const at = s.indexOf(`{{R${pad(base)}_NO}}`);
    const start = s.lastIndexOf('<hp:tr', at), end = s.indexOf('</hp:tr>', at) + '</hp:tr>'.length;
    if (at < 0 || start < 0 || end < at) throw new Error('한글 서식의 서명 줄을 찾지 못했습니다.');
    const last = s.slice(start, end);
    let id = 900000000;
    const clones = Array.from({ length: count - base }, (_, k) => {
      const n = base + k + 1;
      return last.replaceAll(`{{R${pad(base)}_`, `{{R${n}_`).replace(/rowAddr="\d+"/g, `rowAddr="${n}"`).replace(/<hp:p id="\d+"/g, () => `<hp:p id="${id++ + n * 10}"`);
    }).join('');
    s = s.slice(0, end) + clones + s.slice(end);
    s = s.replace(`rowCnt="${base + 1}"`, `rowCnt="${count + 1}"`);
  }
  const marks: Record<string, string> = {
    CENTER: institution.name || '기관명', ADDRESS: institution.address, TITLE: ledger.title || '확인대장', CONTENT: ledger.content,
    PERIOD: ledger.period, MANAGER: ledger.manager, CLOSING: '위 내용을 확인하였습니다.', ISSUED: issuedText(ledger.issuedOn), SENDER: senderText(institution),
  };
  for (let i = 1; i <= count; i++) {
    const r = ledger.rows[i - 1], key = i <= base ? pad(i) : String(i);
    marks[`R${key}_NO`] = String(i);
    for (const f of FIELDS) marks[`R${key}_${f}`] = r ? r[f.toLowerCase() as keyof typeof r] : '';
  }
  s = s.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, k: string) => xml(marks[k] ?? ''));
  return s;
}

/** 채운 .hwpx 파일 바이트. template = 채우기용 서식 파일 바이트. */
export async function ledgerHwpx(template: ArrayBuffer | Uint8Array, ledger: LedgerBody, institution: Institution): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(template);
  const path = 'Contents/section0.xml', section = await zip.file(path)?.async('string');
  if (!section) throw new Error('한글 서식 파일이 올바르지 않습니다.');
  zip.file(path, fillSection(section, ledger, institution));
  // 미리보기 글자에서도 자리표시를 지운다.
  const preview = await zip.file('Preview/PrvText.txt')?.async('string');
  if (preview !== undefined) zip.file('Preview/PrvText.txt', preview.replace(/\{\{[A-Z0-9_]+\}\}/g, ''));
  // mimetype은 압축하지 않고 맨 앞에 둔다(HWPX/OPC 규칙). 이미 있는 항목을 바꾸면 순서는 그대로다.
  const mime = await zip.file('mimetype')?.async('string');
  if (mime !== undefined) zip.file('mimetype', mime, { compression: 'STORE' });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/hwp+zip' });
}
