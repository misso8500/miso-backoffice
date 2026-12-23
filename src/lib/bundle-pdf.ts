import type {BundleFile} from './document-bundle';
import type {PDFDocument} from 'pdf-lib';

// Decode browser-supported photos with EXIF orientation before fitting them to A4.
async function addPhoto(pdf:PDFDocument,blob:Blob){
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();
    image.src=url;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('사진을 읽을 수 없습니다.');
    ctx.drawImage(image,0,0);
    const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('이미지 변환 실패')),'image/png'));
    canvas.width=canvas.height=0;
    const photo=await pdf.embedPng(await png.arrayBuffer());
    const [w,h]=photo.width>photo.height?[841.89,595.28]:[595.28,841.89];
    const page=pdf.addPage([w,h]);
    const {width,height}=photo.scaleToFit(w-28,h-28);
    page.drawImage(photo,{x:(w-width)/2,y:(h-height)/2,width,height});
    await pdf.flush();
  }finally{URL.revokeObjectURL(url);}
}

export async function bundlePdf(files:BundleFile[],read:(file:BundleFile)=>Promise<Blob>){
  if(!files.length)throw Error('출력할 서류를 선택하세요.');
  if(new Set(files.map(f=>f.id)).size!==files.length)throw Error('중복 파일을 확인하세요.');
  const {PDFDocument}=await import('pdf-lib');
  const pdf=await PDFDocument.create();
  for(const file of files){
    const blob=await read(file);
    try{
      if(blob.type==='application/pdf'){
        const input=await PDFDocument.load(await blob.arrayBuffer());
        if(!input.getPageCount())throw Error();
        for(const page of await pdf.copyPages(input,input.getPageIndices()))pdf.addPage(page);
      }else if(['image/jpeg','image/png','image/webp'].includes(blob.type)){
        await addPhoto(pdf,blob);
      }else throw Error();
    }catch{throw Error(file.name+' 파일을 합칠 수 없습니다. 손상 여부와 PDF 암호 설정을 확인하세요.');}
  }
  return {pages:pdf.getPageCount(),blob:new Blob([new Uint8Array(await pdf.save())],{type:'application/pdf'})};
}
