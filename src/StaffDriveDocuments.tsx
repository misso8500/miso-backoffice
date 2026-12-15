import { useCallback, useEffect, useState } from 'react';
import { requestDocument } from './RecipientDocuments';
import StaffDocumentViewer from './StaffDocumentViewer';

const categories = [
  { id: 'contract', label: '근로계약서', expected: '1~3부' },
  { id: 'certificate', label: '요양보호사 자격증', expected: '1부' },
  { id: 'health', label: '채용검진확인서', expected: '1~3부 · 선택' },
  { id: 'criminal', label: '범죄경력회보서' },
  { id: 'disabilityAbuse', label: '장애인학대회신서' },
  { id: 'elderAbuse', label: '노인학대회신서' }
];

type DriveFile = { id: string; name: string; path: string; mimeType: string; kind: string };
type Listing = { folderName: string; files: DriveFile[] };

export default function StaffDriveDocuments({ staffId, folder, savedFolder, onFolderChange }: {
  staffId: string;
  folder: string;
  savedFolder: string;
  onFolderChange: (value: string) => void;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const base = `/api/work/staff-directory/${encodeURIComponent(staffId)}/documents`;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const data = await (await requestDocument(base, { signal })).json() as Listing;
      if (!signal?.aborted) setListing(data);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Drive 서류를 불러오지 못했습니다.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    if (!staffId) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [staffId, savedFolder, load]);
  const renderFiles = (files: DriveFile[]) => <StaffDocumentViewer staffId={staffId} files={files} />;

  const uncategorized = listing?.files.filter(file => !file.kind) ?? [];
  return <section className="recognition-preview" aria-label="직원 Drive 서류">
    <div className="section-title-row"><h3>Google Drive 서류</h3>
      {staffId && <button type="button" className="secondary-button" disabled={loading} onClick={() => void load()}>Drive 다시 확인</button>}
    </div>
    <label>직원별 Drive 폴더 링크<input type="text" value={folder} onChange={event => onFolderChange(event.target.value)} placeholder="https://drive.google.com/drive/folders/…" /></label>
    {(!savedFolder || folder !== savedFolder) && <p className="contract-attachment-note">직원 이름으로 폴더를 찾습니다. 경로를 직접 지정하려면 폴더 링크를 입력하고 직원 정보를 저장하세요.</p>}
    {loading && <p role="status">Drive 서류 확인 중…</p>}
    {error && <p role="alert">{error}</p>}
    {listing && !listing.folderName && <p>직원 이름과 일치하는 Drive 폴더를 찾지 못했습니다.</p>}
    {listing?.folderName && <>
      <p className="contract-attachment-note">{listing.folderName} · 이미지 및 PDF {listing.files.length}개</p>
      {categories.map(category => {
        const files = listing.files.filter(file => file.kind === category.id);
        return <section className="document-images" key={category.id}>
          <div className="section-title-row"><h4>{category.label}</h4><span>{category.expected && `${category.expected} · `}{files.length}개 확인</span></div>
          {files.length ? renderFiles(files) : <p className="contract-attachment-note">찾은 파일이 없습니다.</p>}
        </section>;
      })}
      {uncategorized.length > 0 && <details><summary>종류를 확인할 파일 {uncategorized.length}개</summary>{renderFiles(uncategorized)}</details>}
    </>}
  </section>;
}
