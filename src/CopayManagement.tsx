import prototype from '../docs/prototypes/copay-review.html?raw';
import companySeal from '../docs/prototypes/assets/copay-company-seal.png?url';
import runtime from './copay-runtime.js?raw';
import {requestJson} from './storage';
import './copay-management.css';
import pageHeadingCss from './PageHeading.css?raw';
import { useEffect, useRef, useState } from 'react';
import CopayCarryover from './CopayCarryover';
import { PrintBundleButton } from './design/PrintBundle';
import { bundleMarkup, type BundleSection } from './lib/print-bundle';
import { getServiceMonth, setServiceMonth } from './lib/service-month';
import type { CopayRecipientRequest } from './lib/copay-recipient';
import recipientLinkCss from './copay-recipient.css?raw';

// Reuse the reviewed forms while keeping their document/print styles isolated
// from the application shell. Vite bundles both the HTML and the seal asset.
const documentHtml = prototype
  .replace(/(<script[^>]*id="source-data"[^>]*>)[\s\S]*?(<\/script>)/, '$1[]$2')
  .replace('focusId=source[0].id', 'focusId=source[0]?.id')
  .replaceAll('.length}명', '.length}건')
  .replaceAll('${r.name}', '${esc(r.name)}')
  .replaceAll('${row.name}', '${esc(row.name)}')
  .replace('시안 · 수급자명 가명 · 제공한 예시의 인영 사용', '')
  .replaceAll('시안 출력물', '저장 자료 기준')
  .replace('실제 수납일 8자리', '실제 수납일')
  .replace("['all','전체 상태']", "['all','전체 상태'],['balance','미수']")
  .replace("statusFilter==='all'||status(r)[0]===statusFilter","statusFilter==='all'||(statusFilter==='balance'?due(r)>received(r.id):status(r)[0]===statusFilter)")
  .replace(/<aside class="sidebar">[\s\S]*?<\/aside>/, '')
  .replace('<header class="heading">', '<header class="page-heading workspace-page-heading">')
  .replace('<span class="eyebrow">RECIPIENT PAYMENTS</span>', '')
  .replace("new URL('./assets/copay-company-seal.png',document.baseURI).href", JSON.stringify(companySeal))
  .replace('</head>', `<style>
    ${pageHeadingCss}
    ${recipientLinkCss}
    .shell{display:block;min-height:0}
    .main{width:100%;max-width:none;margin:0;padding:0 0 24px;min-width:0}
    body{background:#f7f6f9}
    #copay-status:not(:empty),#copay-import-error:not(:empty){padding:12px;margin:12px 0;background:#f0eaf8;border-radius:8px;color:#754e83;white-space:pre-wrap}
    @media(max-width:720px){.main{padding:0 0 20px}}
  </style></head>`)
  .replace(/;render\(\);\s*<\/script><\/body>/, ';\n'+runtime+'\n</script></body>');

type CopayFrameWindow = Window & {copayStart?: (
  api: typeof requestJson,
  onDirty: (dirty: boolean)=>void,
  onBusy: (busy: boolean)=>void,
  onRecipient: (row: CopayRecipientRequest)=>void,
  initialMonth?: string,
  onMonth?: (month: string)=>void, balanceOnly?:boolean
)=>void; copayRefreshRecipients?: ()=>void; copayDocuments?: ()=>CopayDocuments };
type CopayDocuments={month:string;css:string;paidCount:number;ledger:string;rows:{id:number;name:string;linked:boolean;statement:string;receipt:string}[]};

// Paper sizes: statements and the ledger are portrait, receipts (two copies side by side) are landscape.
const bundlePageCss='@page{size:A4 portrait;margin:10mm}@page landscape{size:A4 landscape;margin:10mm}.copay-landscape{page:landscape}';
export function copayBundle(docs:CopayDocuments,createdAt:string){
  const linked=docs.rows.filter(r=>r.linked);
  const sections:BundleSection[]=linked.flatMap(r=>[
    {id:`statement-${r.id}`,title:`${r.name} 이용명세서`,html:r.statement},
    {id:`receipt-${r.id}`,title:`${r.name} 영수증`,html:`<div class="copay-landscape">${r.receipt}</div>`},
  ]);
  if(docs.ledger)sections.push({id:'ledger',title:'수납대장',html:docs.ledger,note:`수납완료 ${docs.paidCount}건 / 전체 ${docs.rows.length}건`});
  const excluded=docs.rows.filter(r=>!r.linked).map(r=>`${r.name}(명부 미연결)`);
  return {title:'본인부담금 서류 묶음',css:docs.css+'\n'+bundlePageCss,markup:bundleMarkup({title:'본인부담금 서류 묶음',month:docs.month,createdAt,sections,excluded})};
}

export default function CopayManagement({balanceOnly,onDirty,onBusy,onRecipient,recipientRevision=0,active=true}:{balanceOnly?:boolean;onDirty:(dirty:boolean)=>void;onBusy:(busy:boolean)=>void;onRecipient:(row:CopayRecipientRequest)=>void;recipientRevision?:number;active?:boolean}) {
  const frame=useRef<HTMLIFrameElement>(null),recipientHandler=useRef(onRecipient);
  const [dirty,setDirty]=useState(false);
  const [month,setMonth]=useState(getServiceMonth());
  const [revision,setRevision]=useState(0);
  const busyHandler=useRef(onBusy);busyHandler.current=onBusy;
  const dirtyHandler=useRef(onDirty);dirtyHandler.current=onDirty;
  recipientHandler.current=onRecipient;
  useEffect(()=>{if(active)(frame.current?.contentWindow as CopayFrameWindow|null)?.copayRefreshRecipients?.();},[recipientRevision,active]);
  // On phones, bring the panel to the top once it is actually on screen (this screen loads lazily).
  useEffect(()=>{if(active&&window.matchMedia('(max-width:720px)').matches)frame.current?.closest('.copay-management-panel')?.scrollIntoView({block:'start'});},[active]);
  async function build(){
    const docs=(frame.current?.contentWindow as CopayFrameWindow|null)?.copayDocuments?.();
    if(!docs||!docs.rows.length)throw Error('이 달의 종합현황을 먼저 가져와 주세요.');
    return copayBundle(docs,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}));
  }
  return <>
  {!balanceOnly&&<div className="copay-bundle-bar">
    <CopayCarryover month={month} revision={revision+recipientRevision}/>
    <PrintBundleButton label="묶음 출력" disabled={dirty} build={build}/>
    {dirty&&<span className="copay-bundle-hint">저장 후 출력</span>}
  </div>}
  <iframe
    ref={frame}
    className="copay-management-frame"
    title="본인부담금 관리"
    srcDoc={documentHtml}
    onLoad={event=>(event.currentTarget.contentWindow as CopayFrameWindow|null)?.copayStart?.(requestJson,d=>{setDirty(d);dirtyHandler.current(d);},b=>{busyHandler.current(b);if(!b)setRevision(n=>n+1);},row=>recipientHandler.current(row),getServiceMonth(),m=>{setServiceMonth(m);setMonth(m);},balanceOnly)}
  /></>;
}
