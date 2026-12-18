import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import PageHeading from './PageHeading';
import { indicators } from './lib/evaluation2026';
import './EvaluationAnalysis.css';

const areas = ['전체', ...new Set(indicators.map(item => item.area))];
const normalize = (value: string) => value.replace(/\s/g, '').toLowerCase();
const total = (items: typeof indicators) => items.reduce((sum, item) => sum + item.points, 0);

export default function EvaluationAnalysis() {
  const [area, setArea] = useState('전체');
  const [query, setQuery] = useState('');
  const [linked, setLinked] = useState(false);
  const keyword = normalize(query);
  const results = indicators.filter(item => {
    if (area !== '전체' && item.area !== area) return false;
    if (linked && !item.caution.includes('연동')) return false;
    if (/^\d+번?$/.test(keyword)) return item.id === parseInt(keyword, 10);
    return normalize([item.title, item.area, item.when, item.task, item.fields, item.evidence,
      item.caution, ...Object.keys(item.criteria)].join(' ')).includes(keyword);
  });

  return <section className="evaluation">
    <PageHeading title="평가지표 분석" guide="evaluation"
      description="2026년 방문요양 평가매뉴얼(안) · 2025년 9월 작성본 기준입니다. 확정본에서 적용 시점과 기준을 확인하세요."/>
    <div className="eval-areas" role="group" aria-label="평가 영역">
      {areas.map(name => {
        const items = indicators.filter(item => name === '전체' || item.area === name);
        return <button key={name} aria-pressed={area === name} onClick={() => setArea(name)}>
          {name}<span>{items.length}개 · {total(items)}점</span>
        </button>;
      })}
    </div>
    <div className="eval-tools">
      <label><Search size={18}/><input type="search" aria-label="평가지표 검색"
        placeholder="지표 번호, 업무, 증빙 검색" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label><input type="checkbox" checked={linked} onChange={event => setLinked(event.target.checked)}/>연동 지표만 보기</label>
    </div>
    {linked && <p>앞 기준이 미충족되면 연결된 기준도 인정되지 않습니다. 아래 배점은 각 지표의 전체 배점입니다.</p>}
    <div className="eval-count">
      <strong role="status">{results.length}개 지표 · 배점 {total(results)}점</strong>
      <button onClick={() => { setArea('전체'); setQuery(''); setLinked(false); }}>필터 초기화</button>
    </div>
    {!results.length && <p>조건에 맞는 지표가 없습니다. 다른 검색어나 영역을 선택하세요.</p>}
    <div className="eval-list">
      {results.map(item => <details key={item.id}>
        <summary>
          <span className="eval-number">{String(item.id).padStart(2,'0')}</span>
          <span><strong>{item.title}</strong><small>{item.area} · {item.when}</small></span>
          <b>{item.points}점</b><ChevronDown size={18}/>
        </summary>
        <div className="eval-body">
          <ol aria-label="세부 배점">{Object.entries(item.criteria).map(([label, score], index) =>
            <li key={label}>{String.fromCharCode(9312 + index)} {label} <b>{score}점</b></li>)}</ol>
          <dl>
            <dt>할 일</dt><dd>{item.task}</dd>
            <dt>증빙·확인 방법</dt><dd>{item.evidence}</dd>
            <dt>기재·확인 항목</dt><dd>{item.fields}</dd>
            <dt>주의사항</dt><dd>{item.caution}</dd>
          </dl>
          <small>평가매뉴얼(안) PDF {item.pages}쪽 · 담당 배분과 기록 예시는 실무 권고입니다.</small>
        </div>
      </details>)}
    </div>
  </section>;
}
