// 사용자 점검표: 파일을 받아 올리는 업무마다 처음 맡은 근무자가 혼자 끝낼 수 있는지 개발자가 판정한다.
// 데이터 원본은 docs/guides/guides.json (게시용 페이지와 같은 파일).

export type Shot = { label: string; image: string; caption: string };
export type Step = { id: string; checks: string[]; good?: string[]; obs?: string[]; shots: Shot[] };
export type GuideFile = { name: string; path: string[] | null; shape: string };
export type Guide = { id: string; group: string; title: string; where: string; files: GuideFile[]; steps: Step[] };
export type Verdict = '통과' | '안내 필요' | '막힘' | '미검증';
export type Judgement = { verdict?: Verdict; note?: string };
export type StepEdit = { checks: string[]; good: string[]; obs: string[]; captions: string[] };
export type GuideEdit = { where?: string; files?: GuideFile[]; steps?: Record<string, StepEdit> };

export const VERDICTS: Verdict[] = ['통과', '안내 필요', '막힘', '미검증'];
export const STEP_TITLES: Record<string, string> = { prepare: '준비', upload: '올리기와 결과 확인', failure: '안 될 때', recommend: '근무자에게 권할 수 있는가' };
const RECOMMEND: Step = { id: 'recommend', checks: ['이 화면만 주고 근무자에게 맡길 수 있는가', '맡긴다면 옆에서 무엇을 알려 줘야 하는가(메모에 적기)'], shots: [] };

export const verdictKey = (guideId: string, stepId: string) => guideId + '-' + stepId;
export const stepsOf = (guide: Guide): Step[] => [...guide.steps, RECOMMEND];
export const pathText = (path: string[] | null) => path ? path.join(' › ') : '';
export function parsePath(text: string): string[] | null {
  const parts = text.split('›').map(part => part.trim()).filter(Boolean);
  return parts.length ? parts : null;
}
export const lines = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean);

/** 개발자가 편집한 내용을 기본값 위에 덮어쓴 새 목록. 원본은 건드리지 않는다. */
export function applyContent(guides: Guide[], edits: Record<string, GuideEdit>): Guide[] {
  return guides.map(original => {
    const guide: Guide = structuredClone(original), edit = edits[guide.id];
    if (!edit) return guide;
    if (edit.where !== undefined) guide.where = edit.where;
    if (edit.files) guide.files = edit.files;
    for (const step of guide.steps) {
      const change = edit.steps?.[step.id];
      if (!change) continue;
      step.checks = change.checks; step.good = change.good; step.obs = change.obs;
      step.shots.forEach((shot, index) => { if (change.captions[index] !== undefined) shot.caption = change.captions[index]; });
    }
    return guide;
  });
}

export function worstVerdict(guide: Guide, state: Record<string, Judgement>): Verdict | '' {
  const verdicts = stepsOf(guide).map(step => state[verdictKey(guide.id, step.id)]?.verdict);
  return (['막힘', '안내 필요', '통과'] as const).find(v => verdicts.includes(v)) ?? '';
}

export type SummaryItem = { guideId: string; label: string; verdict: Verdict; note: string };
/** 막힘·안내 필요로 판정한 단계 = 개발 티켓 후보 */
export function summarize(guides: Guide[], state: Record<string, Judgement>): SummaryItem[] {
  return guides.flatMap(guide => stepsOf(guide).flatMap(step => {
    const judged = state[verdictKey(guide.id, step.id)];
    if (judged?.verdict !== '막힘' && judged?.verdict !== '안내 필요') return [];
    return [{ guideId: guide.id, label: guide.title + ' › ' + STEP_TITLES[step.id], verdict: judged.verdict, note: judged.note ?? '' }];
  }));
}
