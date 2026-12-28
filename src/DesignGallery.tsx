import { useRef, useState } from 'react';
import type { ViewId } from './lib/navigation';
import { StatusChip } from './design/StatusChip';
import { MaterialLine } from './design/MaterialLine';
import { EmptyForm } from './design/EmptyForm';
import { SidePanel, PanelLayout } from './design/SidePanel';
import { GridBoard, type GridCell } from './design/GridBoard';
import { CalendarBoard } from './design/CalendarBoard';
import { PostitCard } from './design/PostitCard';
import { GuideSlide } from './design/GuideSlide';
import { PrintBundleButton } from './design/PrintBundle';
import { CopyButton } from './design/CopyButton';
import { FileDrop } from './design/FileDrop';
import { bundleMarkup } from './lib/print-bundle';
import type { StatusTone } from './design/status';
import PageHeading from './PageHeading';
import './DesignGallery.css';

const TONES: StatusTone[] = ['late', 'warn', 'done', 'todo', 'pending'];
const LONG_LABEL = '가나다라마바사아자차카타파하'.repeat(3).slice(0, 40);
const TOKEN_COLORS = ['--ink', '--ink-muted', '--surface', '--canvas', '--surface-sunken', '--line', '--line-strong', '--brand', '--brand-soft', '--brand-line', '--brand-bar', '--state-danger', '--state-warning', '--state-success'];
const TEXT_SIZES = ['--text-caption', '--text-small', '--text-body', '--text-emphasis'];
const ROWS = [{ id: 'r1', label: '가나다' }, { id: 'r2', label: '라마바' }, { id: 'r3', label: '사아자' }];
const COLS = [{ id: 'q1', label: '1분기' }, { id: 'q2', label: '2분기' }, { id: 'q3', label: '3분기' }, { id: 'q4', label: '4분기' }];
const GRID: Record<string, GridCell | null> = {
  'r1:q1': { tone: 'done' }, 'r1:q2': { tone: 'done' }, 'r1:q3': { tone: 'warn', text: '임박' }, 'r1:q4': null,
  'r2:q1': { tone: 'done' }, 'r2:q2': { tone: 'late' }, 'r2:q3': { tone: 'todo' }, 'r2:q4': null,
  'r3:q1': { tone: 'pending' }, 'r3:q2': null, 'r3:q3': null, 'r3:q4': null,
};
const DAYS: Record<string, { text?: string; tone?: StatusTone }> = {
  '2026-12-03': { tone: 'done' }, '2026-12-10': { tone: 'warn', text: '임박' }, '2026-12-17': { text: '방문' }, '2026-12-24': { tone: 'late' },
};

export default function DesignGallery({ userId, navigate }: { userId: string; navigate: (view: ViewId) => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(['2026-12-10']);
  const [lastCell, setLastCell] = useState('');
  const [selectedNote, setSelectedNote] = useState(true);
  const [dropped, setDropped] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const panel = (
    <SidePanel open={open} title="견본 패널" onClose={() => setOpen(false)}>
      <p>가나다 님의 가상 기록입니다.</p>
      <EmptyForm fields={[{ label: '이름', value: '가나다' }, { label: '연락처' }]} />
    </SidePanel>
  );

  return (
    <div className="design-gallery" id="design-gallery">
      <PageHeading guide="designGallery" title="디자인 견본" description="공용 부품을 가상 자료로 한 화면에 모았습니다.">
        <button ref={opener} type="button" className="secondary-button" onClick={() => setOpen(true)}>패널 열기</button>
      </PageHeading>
      <PanelLayout panel={panel}>
        <div className="dg-sections">
          <section className="dg-section" aria-labelledby="dg-tokens">
            <h2 id="dg-tokens">토큰 견본</h2>
            <div className="dg-swatches">
              {TOKEN_COLORS.map(name => (
                <div className="dg-swatch" key={name}>
                  <span className="dg-swatch-chip" style={{ background: `var(${name})` }} />
                  <code>{name}</code>
                </div>
              ))}
            </div>
            <div className="dg-type">
              {TEXT_SIZES.map(name => <p key={name} style={{ fontSize: `var(${name})` }}>{name} 가나다라마바사 ABC 123</p>)}
            </div>
          </section>

          <section className="dg-section" aria-labelledby="dg-chips">
            <h2 id="dg-chips">상태 칩</h2>
            <div className="dg-row">
              {TONES.map(tone => <StatusChip key={tone} tone={tone} />)}
            </div>
            <div className="dg-long-chip"><StatusChip tone="warn" label={LONG_LABEL} title={LONG_LABEL} /></div>
          </section>

          <section className="dg-section" aria-labelledby="dg-material">
            <h2 id="dg-material">재료 줄</h2>
            <MaterialLine missing="가나다 근로계약서" enables="급여 계산" action={{ label: '올리기', onClick: () => setLastCell('올리기') }} />
          </section>

          <section className="dg-section" aria-labelledby="dg-file-drop">
            <h2 id="dg-file-drop">파일 칸</h2>
            <div className="dg-sections">
              <FileDrop label="급여제공 달력" status={dropped === null ? '아직 안 올림' : `${dropped}개 받음`} accept=".xlsx,.xls" multiple onFiles={files => setDropped(files.length)} />
              <FileDrop label="급여 명세서" status="올림 · 2026-12" done accept=".xlsx,.xls" onFiles={() => undefined} />
              <FileDrop label="급여 기록" status="먼저 달력을 올려 주세요" disabled accept=".xlsx,.xls" onFiles={() => undefined} />
            </div>
          </section>

          <section className="dg-section" aria-labelledby="dg-bundle">
            <h2 id="dg-bundle">인쇄 묶음</h2>
            <PrintBundleButton label="견본 인쇄" build={async () => ({ title: '견본 묶음', css: '', markup: bundleMarkup({ title: '견본 묶음', month: '2026-12', createdAt: '2026-12-28', sections: [{ id: 'a', title: '가나다 명세서', html: '<p>견본</p>' }], excluded: ['라마바(명부 미연결)'] }) })} />
          </section>

          <section className="dg-section" aria-labelledby="dg-copy">
            <h2 id="dg-copy">복사 버튼</h2>
            <CopyButton text="전남 함평군 함평읍" label="견본 복사" />
          </section>

          <section className="dg-section" aria-labelledby="dg-form">
            <h2 id="dg-form">빈 서식</h2>
            <EmptyForm fields={[
              { label: '이름', value: '라마바' },
              { label: '입사일', source: { label: '계약서에서 가져오기', onClick: () => setLastCell('가져오기') } },
              { label: '연락처' },
            ]} />
          </section>

          <section className="dg-section" aria-labelledby="dg-grid">
            <h2 id="dg-grid">격자판</h2>
            <GridBoard rows={ROWS} columns={COLS} cell={(r, c) => GRID[`${r}:${c}`] ?? null} onCellClick={(r, c) => setLastCell(`${r}:${c}`)} selected={lastCell ? { rowId: lastCell.split(':')[0], colId: lastCell.split(':')[1] } : null} />
            <p className="dg-note" aria-live="polite">{lastCell ? `누른 칸 ${lastCell}` : '칸을 눌러 보세요.'}</p>
          </section>

          <section className="dg-section" aria-labelledby="dg-cal">
            <h2 id="dg-cal">달력판</h2>
            <CalendarBoard month="2026-12" day={d => DAYS[d] ?? null} selected={picked} onSelect={setPicked} />
          </section>

          <section className="dg-section" aria-labelledby="dg-postit">
            <h2 id="dg-postit">포스트잇</h2>
            <div className="dg-row">
              <PostitCard title="가나다 계약 확인" meta="12/27 마감" />
              <PostitCard title="라마바 교육 안내" meta="12/30 마감" selected={selectedNote} pressed={selectedNote} onClick={() => setSelectedNote(v => !v)} />
              <PostitCard title="사아자 서류 정리" meta="완료" dimmed badge="완료" />
            </div>
          </section>

          <section className="dg-section" aria-labelledby="dg-guide">
            <h2 id="dg-guide">슬라이드 안내</h2>
            <p className="dg-note">오른쪽 아래 안내 카드가 이 화면의 안내입니다.</p>
          </section>

        </div>
      </PanelLayout>
      <GuideSlide view="designGallery" userId={userId} onOpenManual={() => navigate('userManual')} />
    </div>
  );
}
