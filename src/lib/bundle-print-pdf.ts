import type {BundleBuildInput,BundleBuildResult} from '../../shared/bundle-pdf-core.mjs';

// 묶음 인쇄 PDF를 브라우저에서 만든다. pdf-lib·fontkit은 묶음 모듈과 함께 필요할 때만 불러온다.
const read=async(path:string)=>{const response=await fetch('/'+path);if(!response.ok)throw Error('묶음 서식을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.');return new Uint8Array(await response.arrayBuffer());};
const cache=new Map<string,Promise<Uint8Array>>();
/** 같은 파일은 한 번만 받는다. 실패하면 다음에 다시 받는다. */
const load=(path:string)=>{let p=cache.get(path);if(!p){p=read(path);cache.set(path,p);p.catch(()=>cache.delete(path));}return p;};

/** 넣을 서류가 없으면 Error('empty'). */
export async function buildBundle(input:BundleBuildInput):Promise<BundleBuildResult>{
 const [{buildBundlePdf},font]=await Promise.all([import('../../shared/bundle-pdf-core.mjs'),load('fonts/NanumGothic-Regular.ttf')]);
 return buildBundlePdf(input,load,font);
}
