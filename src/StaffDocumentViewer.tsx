import { useEffect, useRef, useState } from 'react';
import DocumentImageContent from './DocumentImageContent';
import { RemoteImage, requestDocument } from './RecipientDocuments';
import { createDocumentImageCache } from './lib/document-image-cache';
import { isDialogBackdropClick } from './lib/modal';

// 직원 Drive 서류 보기: thumbnails of the given files, and a large viewer with 이전·다음 파일.
// Images are kept only in this component's memory cache; Blob URLs are revoked when it unmounts.
export type StaffDocumentFile = { id: string; name: string; path: string; mimeType: string; kind?: string };

const fileOrder = new Intl.Collator('ko', { numeric: true });
const isPdf = (file: StaffDocumentFile) => file.mimeType === 'application/pdf';

// showPath=false hides the folder path in front of each file name (the roster dialog already names the folder).
export default function StaffDocumentViewer({ staffId, files, showPath = true }: { staffId: string; files: StaffDocumentFile[]; showPath?: boolean }) {
  const [preview, setPreview] = useState<{ files: StaffDocumentFile[]; index: number; url: string } | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const previewGeneration = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const [cache] = useState(() => createDocumentImageCache(async (endpoint, signal) =>
    (await requestDocument(endpoint, { signal })).blob()));
  const fileEndpoint = (file: StaffDocumentFile) => `/api/work/staff-directory/${encodeURIComponent(staffId)}/documents/${encodeURIComponent(file.id)}`;

  useEffect(() => () => { previewGeneration.current++; cache.clear(); }, [cache]);
  useEffect(() => {
    if (preview && !dialog.current?.open) dialog.current?.showModal();
    if (!preview && dialog.current?.open) dialog.current.close();
  }, [preview]);

  function closePreview() {
    previewGeneration.current++;
    setPreview(null);
    setPreviewError('');
    setPreviewBusy(false);
  }

  async function showFile(list: StaffDocumentFile[], index: number, thumbnailUrl?: string) {
    if (index < 0 || index >= list.length) return;
    const generation = ++previewGeneration.current;
    setPreviewError('');
    setPreviewBusy(true);
    try {
      const url = thumbnailUrl ?? await cache.get(fileEndpoint(list[index]));
      if (generation === previewGeneration.current) setPreview({ files: list, index, url });
    } catch (cause) {
      if (generation === previewGeneration.current) setPreviewError(cause instanceof Error ? cause.message : '파일을 열지 못했습니다.');
    } finally {
      if (generation === previewGeneration.current) setPreviewBusy(false);
    }
  }

  const sorted = [...files].sort((a, b) => fileOrder.compare(a.path + a.name, b.path + b.name));
  const currentFile = preview?.files[preview.index];
  return <>
    {!preview && previewBusy && <p role="status">미리보기 불러오는 중…</p>}
    {!preview && previewError && <p role="alert">{previewError}</p>}
    <ul className="document-thumbnail-grid">{sorted.map((file, index) => <li key={file.id}>
      <strong className="document-page-label" title={file.path + file.name}>{showPath && file.path}{file.name}</strong>
      {isPdf(file)
        ? <button type="button" className="secondary-button" disabled={previewBusy} onClick={() => void showFile(sorted, index)}>PDF 미리보기</button>
        : <RemoteImage cache={cache} endpoint={fileEndpoint(file)} name={file.name} onOpen={url => void showFile(sorted, index, url)} />}
    </li>)}</ul>
    <dialog ref={dialog} className="document-image-viewer" aria-label="직원 서류 크게 보기"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); closePreview(); }} onClose={closePreview}
      onClick={event => { if (isDialogBackdropClick(event)) closePreview(); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (!preview || previewBusy) return;
        if (event.key === 'ArrowLeft') void showFile(preview.files, preview.index - 1);
        if (event.key === 'ArrowRight') void showFile(preview.files, preview.index + 1);
      }}>
      {preview && currentFile && <>
        <header><strong>{currentFile.name}</strong>{isPdf(currentFile) && <a href={preview.url} target="_blank" rel="noreferrer">PDF 새 탭에서 열기</a>}<button type="button" className="secondary-button" autoFocus onClick={closePreview}>닫기</button></header>
        {isPdf(currentFile)
          ? <object data={preview.url} type="application/pdf" aria-label={currentFile.name} className="staff-drive-pdf"><a href={preview.url} target="_blank" rel="noreferrer">PDF 열기</a></object>
          : <DocumentImageContent key={preview.url} src={preview.url} alt={currentFile.name} />}
        {previewError && <p role="alert">{previewError}</p>}
        <footer>
          <button type="button" className="secondary-button" disabled={previewBusy || preview.index === 0} onClick={() => void showFile(preview.files, preview.index - 1)}>이전 파일</button>
          <span role="status">{previewBusy ? '불러오는 중…' : `${preview.index + 1} / ${preview.files.length}`}</span>
          <button type="button" className="secondary-button" disabled={previewBusy || preview.index === preview.files.length - 1} onClick={() => void showFile(preview.files, preview.index + 1)}>다음 파일</button>
        </footer>
      </>}
    </dialog>
  </>;
}
