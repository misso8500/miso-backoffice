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
