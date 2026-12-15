import { useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import StaffDocumentViewer from './StaffDocumentViewer';
import { isDialogBackdropClick } from './lib/modal';
import type { DocColumn, PersonDocs } from './lib/staff-year-roster';

// One 서류 칸 of the 근무자 명단: what the rule asks for, what is in the Drive folder, the folder
// link and the files themselves.
export const docColumns: { id: DocColumn; label: string; rule: string }[] = [
  { id: 'certificate', label: '자격증', rule: '1장 이상' },
  { id: 'health', label: '건강검진', rule: '1~4장' },
  { id: 'criminal', label: '범죄조회', rule: '범죄경력·장애인학대·노인학대 각 1장' },
  { id: 'contract', label: '근로계약서', rule: '3장' },
];
const criminalKinds = [['criminal', '범죄경력'], ['disabilityAbuse', '장애인학대'], ['elderAbuse', '노인학대']] as const;

export default function RosterDocumentDialog({ person, year, column, docs, onClose }: {
  person: { name: string; profileId: string | null };
  year: number;
  column: DocColumn;
  docs: PersonDocs;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const info = docColumns.find(item => item.id === column)!;
  const title = `${person.name} ${year}년 ${info.label}`;
  const folder = column === 'certificate' ? '공통' : String(year);

  let body;
  if (docs.status !== 'ok') {
    body = <p className={docs.status === 'error' ? 'roster-doc-dialog-warning' : undefined}>{docs.status === 'error'
      ? `드라이브를 읽지 못했습니다${docs.message ? `: ${docs.message}` : ''}. 잠시 뒤 [새로 확인]을 눌러 주세요.`
      : '연결된 드라이브 폴더가 없습니다. 직원 기초정보에서 폴더를 연결해 주세요.'}</p>;
  } else {
    const cell = docs[column];
    const now = column === 'criminal' && cell.counts
      ? criminalKinds.map(([kind, label]) => `${label} ${cell.counts![kind]}장`).join(', ')
      : `${cell.files.length}장`;
    const link = column === 'certificate' ? docs.folderUrl : docs.yearFolderUrl ?? docs.folderUrl;
    body = <>
      <p className="roster-doc-dialog-rule">기준 {info.rule} · 현재 {now}
        <span className={cell.ok ? 'roster-doc-ok' : 'roster-doc-missing'}>{cell.ok ? '✓ 기준 충족' : cell.label}</span></p>
      {cell.unassigned > 0 && <p className="roster-doc-dialog-warning">연도 폴더 밖에 있는 {info.label} 파일 {cell.unassigned}개는 세지 않았습니다. {year}/ 폴더로 옮겨 주세요.</p>}
      {docs.unclassified > 0 && <p className="roster-doc-dialog-note">파일 이름으로 종류를 알 수 없는 파일 {docs.unclassified}개가 있습니다(분류 안 됨).</p>}
      <p className="roster-doc-dialog-link">
        <a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />드라이브 폴더 열기</a>
        {column !== 'certificate' && !docs.yearFolderUrl && <span>{year} 폴더가 아직 없어 직원 폴더를 엽니다.</span>}
      </p>
      {!cell.files.length
        ? <p className="roster-doc-dialog-empty">파일이 없습니다. 직원 폴더/{folder}/에 넣어 주세요.</p>
        : person.profileId
          ? <StaffDocumentViewer staffId={person.profileId} files={cell.files} showPath={false} />
          : <ul className="roster-doc-dialog-files">{cell.files.map(file => <li key={file.id}>{file.name}</li>)}</ul>}
    </>;
  }

  return <dialog ref={ref} className="roster-doc-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (isDialogBackdropClick(event)) onClose(); }}>
    <header>
      <h2>{person.name} <small>{year}년 · {info.label}</small></h2>
      <button type="button" className="secondary-button" onClick={onClose}>닫기</button>
    </header>
    {body}
  </dialog>;
}
