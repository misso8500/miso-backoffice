import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** PDF 한 쪽을 캔버스에 그린다. 그리는 동안 새 요청이 오면(isStale) 화면을 바꾸지 않는다. */
export async function showPdfPage(bytes:Uint8Array,number:number,canvas:HTMLCanvasElement,isStale:()=>boolean){
 const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
 // pdf.js가 버퍼를 가져가므로 사본을 넘긴다.
 const pdf=await pdfjs.getDocument({data:bytes.slice()}).promise;
 try{
  const page=await pdf.getPage(number),viewport=page.getViewport({scale:2}),buffer=document.createElement('canvas');buffer.width=viewport.width;buffer.height=viewport.height;
  await page.render({canvasContext:buffer.getContext('2d')!,viewport}).promise;if(isStale())return;
  canvas.width=buffer.width;canvas.height=buffer.height;canvas.getContext('2d')!.drawImage(buffer,0,0);canvas.dataset.page=String(number);
 }finally{await pdf.destroy();}
}

let frame:HTMLIFrameElement|null=null,frameUrl='';
export function printPdf(bytes:Uint8Array,title='인쇄할 신청서'){
 frame?.remove();if(frameUrl)URL.revokeObjectURL(frameUrl);
 frameUrl=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
 const url=frameUrl,next=document.createElement('iframe');next.title=title;next.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0';
 next.onload=()=>setTimeout(()=>{try{next.contentWindow!.focus();next.contentWindow!.print();}catch{window.open(url,'_blank');}},200);
 next.src=url;document.body.append(next);frame=next;
}

/** 여러 쪽을 그릴 때 문서를 한 번만 연다(묶음 인쇄 미리보기 썸네일). 다 쓰면 close(). */
export async function openPdf(bytes:Uint8Array){
 const pdfjs=await import('pdfjs-dist');pdfjs.GlobalWorkerOptions.workerSrc=workerUrl;
 const pdf=await pdfjs.getDocument({data:bytes.slice()}).promise;
 return {
  pages:pdf.numPages,
  async render(number:number,canvas:HTMLCanvasElement,scale:number,isStale:()=>boolean){
   const page=await pdf.getPage(number),viewport=page.getViewport({scale}),buffer=document.createElement('canvas');buffer.width=viewport.width;buffer.height=viewport.height;
   await page.render({canvasContext:buffer.getContext('2d')!,viewport}).promise;if(isStale())return;
   canvas.width=buffer.width;canvas.height=buffer.height;canvas.getContext('2d')!.drawImage(buffer,0,0);canvas.dataset.page=String(number);
  },
  close:()=>pdf.destroy(),
 };
}
