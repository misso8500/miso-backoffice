import { defaultPaperTheme, escapeHtml as escape, koreanDate, type PaperTheme } from './official-paper.ts';
import { paperRowCount, type LedgerBody } from '../../shared/sign-ledger.mjs';

// 확인대장 종이(A4 세로): 수급자 현황 종이(src/lib/recipient-year-status.ts)와 같은 머리·기준 표·맺음말.
export type Institution = { name: string; address: string; representative: string };

export function ledgerPaperCss(theme: PaperTheme = defaultPaperTheme): string {
  const t = theme;
  return `@page{size:A4 portrait;margin:12mm 12mm 10mm}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:#111;font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:10.5px;line-height:1.45}
.letterhead{text-align:center;padding-bottom:5px;border-bottom:3px double ${t.accent}}
.letterhead strong{display:block;font-size:16px;letter-spacing:.3em;color:${t.text}}
.letterhead span{font-size:9px;color:${t.muted}}
h1{margin:12px 0 10px;text-align:center;font-size:19px;letter-spacing:.08em;color:${t.text}}
.basis{width:100%;border-collapse:collapse;margin-bottom:9px}
.basis th,.basis td{border:1px solid ${t.line};padding:4px 8px;text-align:left;font-size:10.5px;white-space:pre-line}
.basis th{width:15%;background:${t.accentSoft};color:${t.text};font-weight:700}
.sign{width:100%;border-collapse:collapse;table-layout:fixed}
.sign thead{display:table-header-group}
.sign th,.sign td{border:1px solid #6b6274;padding:2px 3px;text-align:center;vertical-align:middle;font-size:10px;word-break:keep-all;height:9mm}
.sign thead th{background:${t.accentSoft};color:${t.text};font-weight:700;border-bottom:2px solid ${t.accent};height:7mm}
.sign tbody tr{break-inside:avoid}
.sign td.name{font-weight:700}
.sign .no{width:6%}.sign .date{width:10%}.sign .item{width:22%}.sign .who{width:13%}.sign .rel{width:9%}.sign .mark{width:27%}
.closing-block{break-inside:avoid}
.closing{margin:16px 0 0;text-align:center;font-size:12px}
.issued{margin:8px 0 0;text-align:center;font-size:12px;letter-spacing:.05em}
.sender{margin:14px 0 0;text-align:center;font-size:16px;font-weight:700;letter-spacing:.25em;color:${t.text}}
.sender .seal{display:inline-block;width:38px;height:38px;margin-left:10px;border:1.5px solid ${t.accent};border-radius:50%;color:${t.accent};font-size:10px;letter-spacing:0;line-height:35px;vertical-align:middle;font-weight:400}
.footer{margin-top:12px;padding-top:4px;border-top:1px solid ${t.line};font-size:8.5px;color:${t.muted};display:flex;justify-content:space-between}`;
}

/** "2027-01-15" → "2027년 1월 15일". 비었으면 손으로 쓸 빈칸. */
export const issuedText = (value: string) => value ? koreanDate(value) : '            년        월        일';
export const senderText = (institution: Institution) => `${institution.name || '기관명'}장${institution.representative ? ' ' + institution.representative : ''}`;

export function ledgerPaperMarkup(ledger: LedgerBody, institution: Institution, printedOn: string): string {
  const name = institution.name || '기관명';
  const count = paperRowCount(ledger.rows.length);
  const body = Array.from({ length: count }, (_, i) => {
    const r = ledger.rows[i];
    return `<tr><td>${i + 1}</td><td>${escape(r?.date ?? '')}</td><td>${escape(r?.item ?? '')}</td><td class="name">${escape(r?.recipient ?? '')}</td><td>${escape(r?.signer ?? '')}</td><td>${escape(r?.relation ?? '')}</td><td></td></tr>`;
  }).join('');
  return `<header class="letterhead"><strong>${escape(name)}</strong>${institution.address ? `<span>${escape(institution.address)}</span>` : ''}</header>
<h1>${escape(ledger.title || '확인대장')}</h1>
<table class="basis"><tbody>
<tr><th>확인 내용</th><td colspan="3">${escape(ledger.content)}</td></tr>
<tr><th>확인 기간</th><td>${escape(ledger.period)}</td><th>담당자</th><td>${escape(ledger.manager)}</td></tr>
</tbody></table>
<table class="sign"><thead><tr>
<th class="no">연번</th><th class="date">일자</th><th class="item">항목</th><th class="who">수급자</th><th class="who">확인자</th><th class="rel">관계</th><th class="mark">서명</th>
</tr></thead><tbody>${body}</tbody></table>
<div class="closing-block">
<p class="closing">위 내용을 확인하였습니다.</p>
<p class="issued">${issuedText(ledger.issuedOn)}</p>
<p class="sender">${escape(senderText(institution))}<span class="seal">(직인)</span></p>
<div class="footer"><span>${escape(name)} · 확인대장</span><span>출력일 ${escape(printedOn)}</span></div>
</div>`;
}
