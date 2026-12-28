import { useEffect, useRef, useState } from 'react';
import companySeal from '../docs/prototypes/assets/copay-company-seal.png?url';
import type { LedgerLine } from '../shared/payroll-rules.mjs';
import { downloadBlob } from './lib/payroll-export';
import { correctionSlipData, correctionSlipFileName, loadImage, renderSlipPng, slipData, slipFileName, type SlipData } from './lib/payroll-slip';
import { correctionOrder, isAdjustCorrection, type PayrollCorrection } from './lib/payroll';

const won = (value: number) => value.toLocaleString('ko-KR');

/** 3단계: 확정·가져온 달의 사람별 명세서 이미지. 브라우저에서 그려 내려받기만 하고 어디에도 남기지 않는다. */
/** institution: null이면 기관명을 불러오지 못한 것(빈 칸 안내 대신 불러오기 오류를 보인다). */
export default function PayrollSlips({ month, lines, payDate, institution, notes, corrections = [] }: {
  month: string; lines: LedgerLine[]; payDate: string; institution: string | null; notes: string; corrections?: PayrollCorrection[];
}) {
  const [working, setWorking] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null);
  const seal = useRef<Promise<HTMLImageElement> | null>(null);
  const sorted = [...lines].sort((a, b) => a.workerName.localeCompare(b.workerName, 'ko') || (a.birth ?? '').localeCompare(b.birth ?? ''));
  // 기관명을 못 불러왔으면 빈 기관명으로 된 명세서를 내려받지 않게 막는다.
  const noInstitution = institution === null;
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const fixes = corrections.filter(isAdjustCorrection).map(item => {
    const n = correctionOrder(corrections, item.id), line = lines.find(l => l.workerKey === item.workerKey);
    return { item, n, name: correctionSlipFileName(month, item.workerName, n),
      data: () => correctionSlipData(month, n, item, line, item.transferDate ?? '이체 전', institution ?? '') };
  });
  function draw(data: SlipData) {
    seal.current ??= loadImage(companySeal).catch(cause => { seal.current = null; throw cause; });
    return seal.current.then(image => renderSlipPng(data, image));
  }
  const render = (line: LedgerLine) => draw(slipData(month, line, payDate, institution ?? '', notes));
  async function run(label: string, job: () => Promise<void>) {
    setWorking(label); setError('');
    try { await job(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '명세서 이미지를 만들지 못했습니다.'); }
    finally { setWorking(''); }
  }
  const downloadOne = (line: LedgerLine) => run(line.workerKey, async () => downloadBlob(await render(line), slipFileName(month, line.workerName)));
  const showPreview = (line: LedgerLine) => run(line.workerKey, async () => {
    const url = URL.createObjectURL(await render(line));
    setPreview({ name: line.workerName, url });
  });
  const downloadAll = () => run('all', async () => {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip(), used = new Set<string>();
    for (const [index, line] of sorted.entries()) {
      setProgress(`${index + 1} / ${sorted.length} 만드는 중…`);
      // 같은 이름이 둘이면 파일이 덮어써지지 않게 번호를 붙인다.
      let name = slipFileName(month, line.workerName);
      for (let n = 2; used.has(name); n++) name = slipFileName(month, `${line.workerName}_${n}`);
      used.add(name);
      zip.file(name, await render(line));
    }
    for (const fix of fixes) { let name = fix.name; for (let n = 2; used.has(name); n++) name = fix.name.replace(/\.png$/, `_${n}.png`); used.add(name); zip.file(name, await draw(fix.data())); }
    setProgress('zip 묶는 중…');
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `급여명세서-${month}.zip`);
  }).finally(() => setProgress(''));

  return <section className="payroll-hours" aria-labelledby="payroll-slips-title">
    <header className="payroll-stage-heading">
      <h2 id="payroll-slips-title">3 명세서</h2>
      <div className="payroll-hours-counts"><span>{sorted.length}명 · 지급일 {payDate}</span>
        {institution === '' && <span className="is-warning">기관명이 비어 있습니다 — 본인부담금 화면의 기관 공통정보에 적으면 명세서에 들어갑니다.</span>}</div>
    </header>
    <div className="payroll-list-tools">
      <button type="button" className="primary-button" disabled={Boolean(working) || !sorted.length || noInstitution} onClick={() => void downloadAll()}>
        {working === 'all' ? progress || '만드는 중…' : '전체 이미지 내려받기(zip)'}</button>
      <span>이미지는 이 브라우저에서 만들어 내려받기만 합니다. 서버에 남지 않습니다.</span>
    </div>
    {institution === null && <p role="alert" className="error-banner">기관명을 불러오지 못했습니다 — 다시 조회해 주세요.</p>}
    {error && <p role="alert" className="error-banner">{error}</p>}
    <div className="payroll-table payroll-compact"><table>
      <caption className="payroll-visually-hidden">{month} 명세서</caption>
      <thead><tr><th scope="col">성명</th><th scope="col">실지급액</th><th scope="col">명세서</th></tr></thead>
      <tbody>{sorted.map(line => <tr key={line.workerKey} data-slip>
        <th scope="row">{line.workerName}</th>
        <td>{won(line.net)}원</td>
        <td><div className="payroll-slip-actions">
          <button type="button" className="secondary-button" disabled={Boolean(working)} onClick={() => void showPreview(line)}>미리보기</button>
          <button type="button" className="secondary-button" disabled={Boolean(working) || noInstitution} onClick={() => void downloadOne(line)}>이미지 내려받기</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>
    {!!fixes.length && <div className="payroll-table payroll-compact"><table>
      <caption className="payroll-visually-hidden">{month} 정정 명세서</caption>
      <thead><tr><th scope="col">정정</th><th scope="col">차액</th><th scope="col">명세서</th></tr></thead>
      <tbody>{fixes.map(fix => <tr key={fix.item.id} data-correction-slip>
        <th scope="row">{fix.item.workerName} {fix.n}차</th>
        <td>{fix.item.direction === 'pay' ? '' : '-'}{won(fix.item.diff)}원</td>
        <td><div className="payroll-slip-actions">
          <button type="button" className="secondary-button" disabled={Boolean(working) || noInstitution}
            onClick={() => void run(fix.item.id, async () => downloadBlob(await draw(fix.data()), fix.name))}>이미지 내려받기</button>
        </div></td>
      </tr>)}</tbody>
    </table></div>}
    {preview && <dialog className="payroll-detail-dialog payroll-slip-preview" ref={node => { if (node && !node.open) node.showModal(); }}
      aria-labelledby="payroll-slip-preview-title" onCancel={() => setPreview(null)}>
      <div className="payroll-stage-heading"><h3 id="payroll-slip-preview-title">{preview.name} 명세서</h3>
        <button type="button" className="secondary-button" onClick={() => setPreview(null)}>닫기</button></div>
      <img src={preview.url} alt={`${preview.name} ${month} 급여명세서`} />
    </dialog>}
  </section>;
}
