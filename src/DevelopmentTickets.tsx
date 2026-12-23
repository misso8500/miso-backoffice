import tickets from '../development-tickets.json';
import PageHeading from './PageHeading';
import './DevelopmentTickets.css';

const development = tickets.filter(ticket => !ticket.qaId);
const qa = tickets.filter(ticket => ticket.qaId);

function TicketList({ title, items }: { title: string; items: typeof tickets }) {
  const completed = items.filter(ticket => ticket.status === '완료').length;
  return <>
    <div className="ticket-summary">
      <h2>{title}</h2>
      <span>전체 {items.length}건 중 {completed}건 완료</span>
    </div>
    <ol aria-label={title}>
      {items.map(({ qaId, title, description, status, expected }, index) =>
        <li key={qaId ?? title}>
          <span className="ticket-order">{qaId ?? String(index + 1).padStart(2, '0')}</span>
          <h3>{title}</h3>
          <span className="ticket-status" data-status={status}>{status}</span>
          {expected ? <details>
            <summary>테스트 절차와 통과 기준</summary>
            <p>{description}</p>
            <p><strong>통과 기준</strong> {expected}</p>
          </details> : <p>{description}</p>}
        </li>
      )}
    </ol>
  </>;
}

export default function DevelopmentTickets() {
  return <section className="development-tickets">
    <PageHeading title="개발 티켓" description="QA 번호는 같은 번호의 개발 티켓을 가리킵니다. 테스트용 자료로 기능별 검증을 마친 뒤 통합 흐름을 확인합니다." />
    <TicketList title="QA · 개발 01~13 검증" items={qa} />
    <TicketList title="수급자 관리 자동화" items={development} />
  </section>;
}
