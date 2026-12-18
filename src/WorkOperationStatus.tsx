import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import './WorkOperationStatus.css';

export const workOperationEvent = 'miso-work-operation';
export type WorkOperation = { id: string; phase: 'start' | 'success' | 'error'; read?: boolean };

export default function WorkOperationStatus() {
  const [writePhase, setPhase] = useState<'hidden' | 'busy' | 'success' | 'error'>('hidden');
  const [reading, setReading] = useState(false);
  const phase = writePhase === 'hidden' && reading ? 'busy' : writePhase;
  const [leaving, setLeaving] = useState(false);
  const indicator = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = indicator.current;
    if (node && phase !== 'hidden') {
      if (node.matches(':popover-open')) node.hidePopover();
      node.showPopover();
    }
  }, [phase]);
  useEffect(() => {
    const active = new Set<string>();
    // Time each read separately. A cache hit or short request never shows a spinner.
    const reads = new Map<string, ReturnType<typeof setTimeout>>();
    const visibleReads = new Set<string>();
    let failed = false;
    let started = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    function later(action: () => void, delay: number) { const timer = setTimeout(() => { timers.delete(timer); action(); }, delay); timers.add(timer); }
    function clear() { for (const timer of timers) clearTimeout(timer); timers.clear(); }
    function update(event: Event) {
      const operation = (event as CustomEvent<WorkOperation>).detail;
      if (operation.read) {
        if (operation.phase === 'start') {
          reads.set(operation.id, setTimeout(() => {
            visibleReads.add(operation.id);
            setReading(true);
          }, 300));
        } else {
          clearTimeout(reads.get(operation.id));
          reads.delete(operation.id);
          if (visibleReads.delete(operation.id)) setReading(visibleReads.size > 0);
        }
        return;
      }
      if (operation.phase === 'start') {
        clear();
        if (!active.size) { failed = false; started = Date.now(); }
        active.add(operation.id); setLeaving(false); setPhase('busy');
      } else {
        if (!active.delete(operation.id)) return;
        failed ||= operation.phase === 'error';
        if (!active.size) later(() => {
          setPhase(failed ? 'error' : 'success');
          later(() => { setLeaving(true); later(() => setPhase('hidden'), 260); }, failed ? 1800 : 1000);
        }, Math.max(0, 350 - (Date.now() - started)));
      }
    }
    window.addEventListener(workOperationEvent, update);
    return () => {
      clear();
      for (const timer of reads.values()) clearTimeout(timer);
      window.removeEventListener(workOperationEvent, update);
    };
  }, []);
  if (phase === 'hidden') return null;
  const readOnly = writePhase === 'hidden';
  const label = readOnly ? '불러오는 중' : phase === 'busy' ? '처리 중' : phase === 'success' ? '완료' : '처리 실패';
  return <div ref={indicator} popover="manual" className={`work-operation-status is-${phase} ${leaving && !readOnly ? 'is-leaving' : ''}`} role="status" aria-live="polite">
    <span className="work-operation-icons" aria-hidden="true"><RefreshCw className="work-operation-spinner" size={23}/><Check className="work-operation-check" size={25}/><X className="work-operation-error" size={23}/></span>
    <span>{label}</span>
  </div>;
}
