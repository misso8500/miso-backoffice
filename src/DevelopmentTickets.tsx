import tickets from '../development-tickets.json';
import PageHeading from './PageHeading';
import './DevelopmentTickets.css';

export default function DevelopmentTickets() {
  const completed = tickets.filter(ticket => ticket.status === '완료').length;
  return <section className="development-tickets">
    <PageHeading title="개발 티켓" description="수급자 관리와 청구 업무의 반복 입력을 줄이기 위한 개발 순서입니다." />
    <div className="ticket-summary">
      <h2>수급자 관리 자동화</h2>
      <span>전체 {tickets.length}건 중 {completed}건 완료</span>
    </div>
    <ol>
      {tickets.map(({ title, description, status }, index) =>
        <li key={title}>
          <span className="ticket-order" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <h3>{title}</h3>
          <span className="ticket-status" data-status={status}>{status}</span>
          <p>{description}</p>
        </li>
      )}
    </ol>
  </section>;
}
