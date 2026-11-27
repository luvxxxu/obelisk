# Changelog

이 패키지의 변경 기록입니다. 버전은 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다. 컴포넌트의 props나 모습이 바뀌면 여기에 적고 `package.json`의 `version`을 올립니다.

## 0.4.0 — 2026-11-28

- 이름을 정함: 디자인 시스템은 **Noon**, 패키지는 `obelisk-ui` → `noon-ui`. import와 CSS 경로(`noon-ui/styles.css` 등)를 바꿔야 함
- 빌드된 CSS의 클래스 접두사 `ob-` → `noon-`
- Storybook 이름과 로고를 Noon으로

## 0.3.0 — 2026-11-28

- TaskRow 완료: 제목 글자 위로 선이 왼쪽부터 그어지고(여러 줄이면 줄마다 이어서), 이어서 제목과 메타가 서서히 회색이 됨. 완료·취소 상태의 줄도 같은 선(배경으로 그린 1px)이라 끝날 때 튀지 않음. 앱이 기다릴 시간은 `TASK_ROW_COMPLETE_MS`(600ms)
- `dissolve(elements)`: 요소를 지금 보이는 그대로(글자, 배경, 테두리, 아이콘, 줄) 다시 그려 2px 먼지로 쪼갠 뒤 왼쪽부터 흩날리게 하고, 자리를 접은 다음 끝남. 휴지통의 영구 삭제(하나, 여러 개, 비우기)에 씀. 움직임 줄이기에서는 옅어지며 접히기만 함
- 하우스 룰: 위 두 순간만 일부러 화려하게 둔다고 적음

## 0.2.0 — 2026-11-28

- TaskRow: 앱만의 메타를 넣는 `metaStart`·`metaEnd`와 `TaskRowMetaItem`, 체크박스 대신 상태 표시를 두는 `leading`, 열기 버튼의 `openLabel`·`openIcon`, 동작 칸의 `actionsClassName`. `onOpen`이 없으면 열기 버튼을 그리지 않음
- TaskGroup: 개수 뒤의 짧은 안내 `hint`
- 모아보기·휴지통 화면도 TaskRow·TaskGroup으로 그림 (웹에 따로 있던 행·그룹 스타일 삭제)
- Modal: 열리면 포커스가 안으로 들어가고(autoFocus 입력칸 우선), Tab이 안에서만 돌며, 닫으면 연 자리로 돌아감
- HelpText: 잘못된 입력 아래 문구용 `tone="danger"`
- Switch, Segment: `disabled`일 때 흐려지고 커서가 바뀜
- Select: 화살표가 테마의 `--text-3` 색을 따름 (전에는 두 테마 모두 #71717a)
- Skeleton: 깜빡이지 않음. 되풀이되는 움직임은 Spinner 하나라는 하우스 룰에 맞춤
- Avatar, AvatarStack: 스크린 리더용 이름 `label`. Progress: 이름(`label`·`aria-labelledby`)이 없으면 장식으로 숨김

## 0.1.0 — 2026-11-25

처음 나눈 버전입니다. 웹 앱에 있던 디자인을 그대로 옮겼고, 화면은 바뀌지 않았습니다.

- 토큰과 기본 스타일: `web/src/app/globals.css`에서 `tokens.css`·`base.css`로 옮김
- 기본 컴포넌트: `primitives.tsx`와 `ui.module.css`(클래스 이름을 직접 쓰던 방식)를 컴포넌트별 폴더로 나누고, 클래스로만 쓰던 것(Input, Select, Field, Menu, SegmentedControl, Table, Alert, Heading 등)에 컴포넌트를 만듦. `asChild`로 링크에도 버튼 모양을 씌울 수 있음
- 작업 화면 컴포넌트: TaskRow, Timeline, DatePicker, QuickAdd, Page, Toast, SelectionBar, ContextMenu, ImpactView, 신호 배지(OddsBadge 등), WorkspaceMark, PhotoEditor, CodeBlock을 스토어와 API에서 떼어 props와 콜백만 받게 함
- Storybook 10: 개요, 하우스 룰, 토큰 페이지와 모든 컴포넌트의 스토리. 라이트/다크 전환, 접근성 검사
- 빌드: Vite 라이브러리 모드로 ESM, 타입, `styles.css`·`tokens.css`·`base.css`
