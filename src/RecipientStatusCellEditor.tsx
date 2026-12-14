import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { isDialogBackdropClick } from './lib/modal';
import type { CellChange, ServiceType } from './lib/recipient-year-status';

export type ServiceWorker = { id: string; name: string; birthDate: string; jobTitle: string; enabled: boolean; isDraft: boolean };
export type LinkedWorker = { workerId: string; workerName: string; birthDate: string; serviceType: ServiceType };

// One cell of the 연도별 수급자 현황 table: is the recipient this month's 이 달의 수급자, and which
// caregivers are linked. The table itself shows only ○/△; names appear here, where they are chosen.
// 적용 only stages the change; the screen saves all staged cells together.
export default function RecipientStatusCellEditor({ title, selected, linked, workers, loading, error, onApply, onClose }: {
  title: string; selected: boolean; linked: LinkedWorker[]; workers: ServiceWorker[]; loading: boolean; error: string;
  onApply: (change: CellChange) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(selected), [list, setList] = useState(linked), [adding, setAdding] = useState('');
  // Opened with a key per cell and load state, so the starting values are taken once.
  useEffect(() => { ref.current?.showModal(); }, []);
  const available = workers.filter(worker => !list.some(item => item.workerId === worker.id));
  const add = () => {
    const worker = workers.find(item => item.id === adding);
    if (!worker) return;
    setList(value => [...value, { workerId: worker.id, workerName: worker.name, birthDate: worker.birthDate, serviceType: '방문' }]);
    setAdding('');
  };
  const apply = () => onApply(chosen ? { selected: true, workers: list.map(({ workerId, serviceType }) => ({ workerId, serviceType })) } : { selected: false });

  return <dialog ref={ref} className="year-status-dialog" aria-labelledby="year-status-dialog-title"
    onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (isDialogBackdropClick(event)) onClose(); }}>
    <header><h2 id="year-status-dialog-title">{title}</h2><button type="button" className="icon-button" aria-label="닫기" onClick={onClose}><X size={18} /></button></header>
    {error && <p role="alert" className="work-day-error">{error}</p>}
    {loading ? <p role="status">이 달의 매칭을 불러오는 중입니다.</p> : <>
      <label className="year-status-dialog-check"><input type="checkbox" checked={chosen} onChange={event => setChosen(event.target.checked)} />이 달의 수급자로 선정</label>
      {chosen ? <section aria-label="요양보호사 연결">
        <h3>요양보호사 연결 <small>{list.length ? `${list.length}명 · 표에는 ○` : '없음 · 표에는 △'}</small></h3>
        {list.length > 0 && <ul>{list.map(item => <li key={item.workerId}>
          <span><strong>{item.workerName || '이름 확인 필요'}</strong>{item.birthDate && <small>{item.birthDate}</small>}</span>
          <select aria-label={`${item.workerName} 서비스 구분`} value={item.serviceType}
            onChange={event => setList(value => value.map(row => row.workerId === item.workerId ? { ...row, serviceType: event.target.value as ServiceType } : row))}>
            <option value="방문">방문요양</option><option value="가족">가족요양</option>
          </select>
          <button type="button" className="secondary-button" onClick={() => setList(value => value.filter(row => row.workerId !== item.workerId))}>연결 해제</button>
        </li>)}</ul>}
        <div className="year-status-dialog-add">
          <select aria-label="연결할 요양보호사" value={adding} onChange={event => setAdding(event.target.value)}>
            <option value="">요양보호사 선택</option>
            {available.map(worker => <option key={worker.id} value={worker.id}>{worker.name}{worker.birthDate ? ` · ${worker.birthDate}` : ''}{worker.jobTitle ? ` · ${worker.jobTitle}` : ''}{!worker.enabled ? ' · 비활성' : ''}</option>)}
          </select>
          <button type="button" className="secondary-button" disabled={!adding} onClick={add}><Plus size={15} />연결 추가</button>
        </div>
      </section> : <p className="year-status-dialog-note">선정을 풀면 이 달 표에서 빠집니다. 저장된 요양보호사 연결은 서비스 매칭 화면처럼 지우지 않고 남겨 둡니다.</p>}
      <p className="year-status-dialog-note">적용하면 표에 ‘저장 전’으로 표시됩니다. 아래 막대의 한 번에 저장을 눌러야 서비스 관리·서비스 매칭에 반영됩니다.</p>
    </>}
    <footer>
      <button type="button" className="secondary-button" onClick={onClose}>취소</button>
      <button type="button" className="primary-button" disabled={loading} onClick={apply}>적용</button>
    </footer>
  </dialog>;
}
