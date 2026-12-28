# 디자인 변경 이력

디자인 토큰(`src/design/tokens.css`)의 `--design-version`과 맞춰 쓴다. 기준 스크린샷을 바꾸는 변경은 여기에 항목을 먼저 추가한다. 규칙은 [디자인원칙서](ui-style-conventions.md#디자인-v1)에 있다.

## v1 · 2026-12-27

기준 페이지: https://claude.ai/artifact/9y6L5FKDopwuSzHYqqG9cE (비공개, 가상 데이터만)

- **보라 글자 제거.** 글자는 본문(`--ink`)과 보조(`--ink-muted`) 두 가지만 쓴다. 보라 글자는 링크와 버튼에만 남기고, 나머지 보라는 면과 선으로 옮겼다.
- **굵기 두 단계.** 새 CSS는 400(`--weight-regular`)과 600(`--weight-strong`)만 쓴다. 기존 CSS의 500·650·700·800 선언은 `LIMITS.fontWeights`(235) 아래에서 차례로 옮긴다. 인쇄물은 예전 값을 유지한다.
- **상태 색 고정.** 빨강은 늦음·오류, 노랑은 재료 부족·확인 필요, 초록은 완료로만 쓴다. 색과 함께 ● ○ ✓ 기호나 짧은 글자를 붙인다.
- **공통 뼈대 토큰화.** 내비게이션 탭, 페이지 제목, 모바일 하단 바, 개발 사이드바의 색·크기·굵기를 변수로 바꿨다. 이 파일들은 `TOKEN_ONLY` 검사를 받는다.
- **공통 부품과 견본 화면 추가.** `StatusChip`, `MaterialLine`, `EmptyForm`, `SidePanel`, `GridBoard`, `CalendarBoard`, `PostitCard`, `GuideSlide`. 견본 화면과 기준 스크린샷(PC·모바일)을 검사에 넣었다.
- **대비 검사.** 토큰 조합의 글자 대비가 4.5:1 이상인지 자동으로 확인한다.
- **병합 전 v1 보정(최종 검토 반영).** 선택·현재 상태는 다시 브랜드 색(`--brand`/`--brand-soft`)으로 표시한다. hover용 `--surface-sunken-strong`(#e4e6ea)을 더했다. 격자판 선택 칸 표시, 달력 날짜 읽기 이름(`12월 10일 목요일 · 임박`), 브랜드로 칠한 버튼·탭의 안쪽 흰 초점선, 재료 버튼 44px, DEV 표시와 겹치지 않게 올린 안내 카드. 기준 스크린샷을 이 변경으로 다시 찍었다(기준 Mac 전용).

## v1 보강 · R6 (2026-12-28)

- **인쇄 묶음 부품 추가.** `PrintBundleButton`과 `bundleMarkup`(표지·목차·섹션마다 새 쪽). 견본 화면에 "인쇄 묶음" 칸을 넣어 기준 스크린샷(PC·모바일)을 다시 찍었다. 토큰 값은 바뀌지 않았다.

## v1 보강 · R7a (2026-12-28)

- **복사 버튼 부품 추가.** `CopyButton`(누르면 클립보드에 쓰고 "✓ 복사됨", 이력 기록은 `onCopied`). 견본 화면에 칸을 넣어 기준 스크린샷(PC·모바일)을 다시 찍었다. 토큰 값은 바뀌지 않았다.

## R0 이후로 미룬 과제 (R1 착수 전 확인)

- Task 2: minor (deferred): font shorthand not scanned for weight; fontWeights counts all decls not only non-token; dev-sidebar.css:418/421 spacing.
- Task 2: minor (deferred): duplicate hex regex tests/design-tokens.test.mjs:188; print pin test lacks selector/weight checks; print overrides rely on source order.
- Task 3: minor (deferred): ellipsis/title untested in unit (covered by T7 UI check); .ds-material-action min-height uses --tabbar-height; EmptyForm empty dd for screen readers + key by label; chip inline style color.
- Task 4: minor (deferred): GridBoard roving tabindex fixed at (0,0)/no Home/End; calendar day labels lack weekday; keyboard range select; MOBILE_QUERY duplicated JS/CSS.
- Task 4: minor (deferred): touch pan-y ends cross-week drag (tap/Shift alternatives exist); check in T7.
- Task 5: minor (deferred): aria-pressed always on clickable cards; shadow flatter than old board; no behavior tests for badge/selected.
- Task 5: minor (deferred): dimmed title/meta ~2.8:1 (intentional de-emphasis, moved card disappears); focus halo same color as brand.
- Task 6: minor (deferred): no RED evidence for Task 6; --brand-bar as 4px border nearly invisible; T7/R-next caller must wire onOpenManual → userManual.
- Task 6: minor (deferred): closedKey single slot when storage blocked; no render-level test.
- Task 7: minor (deferred): DEV badge overlaps guide close; .ds-guide z 30→8; lenient sticky assert; gallery note sentences; selected postit stretches full width in gallery; material action button tall (--tabbar-height min-height).
- Task 8: minor (deferred): TOKEN_ONLY described as "새 CSS" but also includes 4 shell files; 550 weight omitted from legacy list.
- Shift+Space로 달력 기간 선택 시 keyup click이 덮어쓸 수 있음 (R2에서 확인)
