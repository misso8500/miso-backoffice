import { advancePayrollRequest, type PayrollRequest } from './lib/payroll';
import { StatusChip } from './design/StatusChip';
import './design/payroll-requests.css';

const won = (value: number) => value.toLocaleString('ko-KR') + '원';

export default function PayrollRequests({ requests, busy, onChange, onError }: {
  requests: PayrollRequest[]; busy: boolean; onChange: (next: PayrollRequest) => void; onError: (message: string) => void;
}) {
  if (!requests.length) return null;
  async function advance(request: PayrollRequest, status: 'applied' | 'checked') {
    try { onChange(await advancePayrollRequest(request, status)); }
    catch (cause) { onError(cause instanceof Error ? cause.message : '상태를 바꾸지 못했습니다.'); }
  }
  return <section className="payroll-requests" aria-label="급여 적용 요청">
    <h3 className="payroll-requests-heading">적용 요청 {requests.length}건</h3>
    <ul>{requests.map(request => <li key={request.id}>
      <span className="payroll-requests-text"><strong>{request.workerName}</strong> {request.item}{request.amount !== null ? ` ${won(request.amount)}` : ''}
        {request.note && <small>{request.note}</small>}</span>
      {request.status === 'requested' && <><StatusChip tone="warn" label="반영 전"/>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void advance(request, 'applied')}>반영함</button></>}
      {request.status === 'applied' && <><StatusChip tone="todo" label="반영함"/>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void advance(request, 'checked')}>점검함</button></>}
      {request.status === 'checked' && <StatusChip tone="done" label="점검함"/>}
    </li>)}</ul>
  </section>;
}
