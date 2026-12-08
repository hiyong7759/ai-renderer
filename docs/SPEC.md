# AI 랜더러 구현 명세 v0.3 (2026-12-08 정리판)

> **1막 구현 기준만 적는다.** 왜 이렇게 정했는지는 `docs/DECISIONS.md`, 지금 무엇이 어디까지 됐는지는
> `docs/MAP.md`. 충돌하면 DECISIONS 가 우선이다. 2막 데이터 모델은 13장에 뼈대만 둔다.

## 1. 한 줄 요약
수집한 자료와 환경을 받아 엔진이 **씨앗(또는 부모)** 을 고르고, 모델이 **구성안**(개선안)을 내고,
엔진이 검사·자리잡기·번역을 해서 **보통 UI** 로 그린다. 사람이 말하면 **말 알아듣기**가 요청 갈래로 바꾸고
엔진이 그 개체만 고친다.

## 2. 저장소 구조
```
config/      이상향·원소·씨앗·원리·번역 표·수집 출처·디자인 시스템 사본 (버전 필드 포함)
schema/      expression.schema.json, ask.schema.json
fixtures/    고정 평가 세트(자료 + 요청), portal/(포털 시안), say/(말 시험)
packages/
  core/      타입, zod 스키마, 검사, 씨앗 고르기, 해시 체인(2막용 뼈대)
  collect/   수집(입구): 공개 피드 / 공개 API / 손으로 넣은 파일
  express/   모델 호출: 프롬프트 조립, 도구 스키마, 검사·되돌림·엔진 고침, 상속
  render/    구성안 → HTML/CSS. 디자인 시스템 사본을 읽는다
  listen/    사람 말 → 요청 갈래. 엔진 적용. 되돌리기 걸음
  eval/      자(평가·관문 스크립트)
docs/        MAP · DECISIONS · SPEC · SCENARIO · reference/(레퍼런스 원본)
```
- 서버·저장소·클라이언트 껍데기는 아직 없다. 1막은 스크립트로 돌리고 결과 HTML 을 연다.
- 설계 초안의 `client/`·`engine/` 과 폴더 이름이 다르다(DECISIONS 24-9, MAP 8절).

## 3. 구성안 (`schema/expression.schema.json`)

```
Expression {
  act            행위 (elements.yaml 의 acts)
  why            존재 이유 한 줄
  form[]         { id, slot, parent?, must?, shape?, anchor?, perception? }
  perception     { size, density, warmth, opening }   0~1
  bind[]         { primitive_id, path, channel }      channel: text|size|warmth|density|opening
  relations[]    { from, to, kind }                   kind: elements.yaml 의 relations
  interactions[] { primitive_id, gesture, effect }
  genes_used[]   물려받은 유전자
}
```
- **자리(slot) 16개**가 생김새와 글자 층을 정한다: ground·edge·head·over·name·note·value·tag·sign·face·count·here·track·fill·grip·rule.
- **값은 참조로만** — `bind.path` 로 자료 경로를 건다. 모델 출력에 값을 쓰지 않는다.
- `primitive_id` 는 `form[].id` 를 가리키는 열쇠 이름이다(옛 이름이 남은 것, 뜻은 "그 자리의 id").

## 4. 처리 흐름

```
수집 → 자료 생김새 세기 → 씨앗/부모 고르기 → 모델 호출 → 검사(되돌림·엔진 고침)
     → 자리잡기 → 번역(HTML) → [말] → 말 알아듣기 → 엔진 적용 → 그 개체만 다시 그림
```

### 4.1 자료 생김새와 씨앗 고르기 (`core/seeds.ts`)
- 자료를 세어 생김새를 붙인다: repeats(되풀이) · text · quantity · time · state · bounded(되풀이되는 숫자).
- 씨앗은 `fits`(기기·공간 여유·시야 거리·자료 생김새)가 맞는 것만 후보. 순서: 생김새가 구체적인 것 → 비용 낮은 것 → id.
- 기후대 이름이 없으면 까닭을 적어 던진다.

### 4.2 모델 호출 (`express/`)
- 시스템: `config/ideal.md` + 원소 + `config/output_rules.md`.
- 사용자 메시지: 자료 구조·요약(값 없음), 걸 수 있는 경로, 환경, 부모 형태, 적응할 축, 요청(선택).
- 도구 하나(`emit_expression`)로 구조화 출력, 강제 선택. **샘플링 파라미터를 싣지 않는다.** 모델 ID·프롬프트 버전은 `config/principles.yaml`.

### 4.3 검사와 되돌림 (`core/expression.ts`, `express/express.ts`)
- 걸리면 다시 부른다(오류 문장 포함, 한 번). 다시 걸리면 부모 형태를 쓴다(`fallback_parent`).
  - 양식(zod) · 경로 존재 · 값 직접 쓰기
  - `empty_must` — 반드시 채울 자리에 그려질 것이 없다
  - `flat_compare` — 견줄 게 없는 견줌
  - `text_lost` — 글자를 그리지 않는 자리(here·track·fill·rule)에 글을 걸었다
  - `wrong_channel` — 참거짓을 온도로 (식별자 글자는 되돌리지 않고 엔진이 걷어낸다)
  - `bar_alone` — 막대에 양을 걸고 같은 묶음에 값 자리가 없다
  - `nameless` — 이름 자리(머리글·윗글·주글)에 사람이 읽는 글이 없다
  - `row_unnamed` — 되풀이 숫자를 글로 걸고 같은 되풀이 안의 이름 글을 안 걸었다
  - `thin` — 빈 카드: 글로 서는 읽을 거리가 `meaning.min_shown` 보다 적다(잡기·기다리기는 묻지 않는다). 의미 자와 같은 기준
  - `inert` — 적응할 축을 받고도 부모와 똑같다
- 엔진이 고친 것은 `repairs` 에 문장으로 남긴다(원칙 3): 살아남은 개체의 관계·동작 옮겨 적기,
  막대 곁 값을 막대 경로에 맞추기, 자리에 맞는 경로 걸기(식별자는 고르지 않는다), 빈 부모 표기(`parent: ""`) 지우기.
- 손 동작의 대상(`interactions[].effect.bind`)은 잎뿐 아니라 잎을 품은 묶음 경로(`items`)도 받는다.
- 금칙어(`elements.yaml` 의 `forbidden`)는 검출 지표일 뿐 되돌리지 않는다.

### 4.4 자리잡기와 번역 (`render/`)
- 되풀이마다 한 줄(줄 짝짓기). 줄 높이 56/72/88(`size-line-1/2/3`). 한 줄은 넷까지(`render.yaml` 의 `limits.row_items`).
- 차례는 관계가 정한다. 견줌은 같은 바닥선에.
- 자리 → 부품(`.rw-*`)과 글자 층은 `render.yaml` 의 `slot` 표.
- 지각 → 사다리: size 5칸(`data-size`), density 4칸(`data-density`).
- 상태: 온도가 주의 문턱을 넘으면 `bad`, 지금여기가 있으면 `on`.
- 자리 아래 둔 자리는 **같은 줄에 나란히** 선다(길은 채움만, 쥘자리는 제 글만 품는다). 글 없는 딱지는 세우지 않는다.
- 숫자는 단위로 줄여 글자로 찍는다(`render.yaml` 의 `label`). 숫자 글자에는 자료 이름(경로 끝 이름)을 단다("안 읽음 7", "분 30"). 개수알림만 숫자 하나.
- 표식(sign)은 글을 담지 않는다. 얼굴(face)은 첫 글자 하나만.
- 줄에 다 안 들어가면 다음 행으로 넘긴다. 글과 값이 같이 선 줄의 막대는 늘 아래 행(디자인 시스템 v17).
- 막대 길이는 두 길에서만: ① 되풀이되는 숫자의 범위 ② 채움에 값 하나 · 그 길에 한도 하나 → 값 / 한도.
- 같은 입력이면 같은 HTML. 값은 디자인 시스템 사본(`config/design/`)에서만.

### 4.5 중요 표시
- 중요 표시된 개체는 마지막 구성안을 저장해 그대로 다시 그린다(원칙 7 예외). 나머지는 다시 발현한다.

## 5. 말 알아듣기 (`listen/`)

```
Heard { read, target?, asks: Ask[] }        AI 가 내는 것. 이게 전부다
Ask   { kind: show|hide|split|scale|density|seed|order|undo, path?, dir? }
Said  { words, read, target, asks, at }     words 는 사람 말 그대로
```
- **AI 는 알아듣기만 한다.** 크기·색 값을 담을 칸이 스키마에 없다.
- **원문은 고치지 않는다.** `read` 는 그 아래 덧붙는 해석 한 줄이다. 길면 `say.read_max` 로 자른다.
- 알아들을 수 없으면 `asks` 를 비운다. 지어내지 않는다.
- **엔진이 적용한다.** hide·scale·density·undo 는 모델을 부르지 않는다. 사다리 한 칸 = 한 마디.
  show·split·seed·order 는 제약을 붙여 그 개체만 다시 발현하고, 지켰는지 검사한다(`ask_unmet`).
- 되돌리기는 개체마다 따로 쌓는다(`past.ts`, `say.history` 걸음).
- 설정: `config/ask_rules.md`, `schema/ask.schema.json`, `principles.yaml` 의 `say`.

## 6. 수집 (`collect/`)

```
Source   { id, kind: feed|json|hand, url?, pick?, file?, limit? }
Gathered { id, kind, data | null, from, why | null }
```
- `feed` 공개 피드 — 제목·주소·때·요약만. `json` 공개 API — `pick`·`limit`. `hand` 손으로 넣은 파일.
- **막힌 곳은 던지지 않는다.** 까닭을 들고 돌아오고 그 묶음만 없는 것으로 둔다.
- 가져오는 손(`Fetcher`)은 갈아끼운다. 설정: `config/sources.yaml`.

## 7. 화면 (출구)
- 1차 구현체: HTML/CSS 문서 하나(`documentHtml`). 보는 창은 넓이 하나(폰·데스크톱 2종).
- 고정 도구 4개(자리·입·손·표시)는 디자인 시스템이 생김새를 가진다.
- 렌더러는 교체 가능한 인터페이스 뒤에 둔다.

## 8. 자 (`eval/`)

| 명령 | 재는 것 | 관문 |
|---|---|---|
| `pnpm eval:gen` | 양식 유효율 · 금칙어 검출 | 1 |
| `pnpm eval:inherit` | 상속 연속성 — 자식이 부모 곁에 머무는가 (`principles.yaml` 의 `inherit.gates`) | 1 |
| `pnpm eval:seed` | 관계 이어받음 · 데이터에 닿음 · 되돌림 없음 · 행위 덮음 | 씨앗 |
| `pnpm eval:render` | 그릇 — 가로 넘침 0 · 글자 잘림 0 · HTML 재현 · 전부 그려짐 · 2종 창. 합성 구성안 + **실제 포털 출력**(도장 확인) | 2 |
| `pnpm eval:meaning` | 뜻 — 이름 · 막대 곁 값 · 막대=값 · 헛글 0 · 숫자뿐인 줄 0 · 빈 카드 0 (문턱). 기록 도장이 지금 코드와 다르면 미달, 드러남 (진단). 저장된 구성안을 다시 번역, 모델 안 부름 | 2 |
| `pnpm say` | 원문보존 · 알아들음 · 고침 · 그개체만(문서 전체 글자 비교) · 안밀림(브라우저 실측) · 요청지킴 | 4 |
| `pnpm eval:again` | 다시 열면 중요 표시 글자 그대로 · 나머지 행위·경로·자리 유지 | 5 |
| `pnpm portal` | 포털 시안 한 장 | 제품 |
| `pnpm eval:why` | 저장된 결과 재분석 (모델 안 부름) | — |

- 결과는 `out/eval/latest-*.json`. **`out/eval/latest.json` 은 커밋하지 않는다.**
- 반복 일치율은 진단용이다. 안정성은 상속으로 잰다.

## 9. 관문 (DECISIONS 12장)
| | 무엇 | 1막 |
|---|---|---|
| 1 | 생성 | 통과 |
| 2 | 렌더 | 통과 — 그릇(`eval:render`)·뜻(`eval:meaning`) |
| 3 | 차이 | 2막 |
| 4 | 대화형 수정 | 통과 |
| 5 | 재현 | 통과 |
| 6 | 유전 | 2막 |

## 10. 2막 데이터 모델 (뼈대)
- **World** `{ id, parent_world_id, ideal_version, element_version, head_hash }` — 세계 = 저장소.
- **Entity** `{ id, world_id, act, genes, variation, why, meta, state, important, last_form, born_cause_id }`
  — state: awake / dormant / receded / removed. 삭제는 실체가 사라질 때만.
- **Gene** `{ id(form 정규화 해시), act, form_spec, env_range, cost, held_count, active, status, origin }`.
- **Cause** — 추가 전용 해시 체인 `{ seq, prev_hash, hash, type, target, payload, ts }`. 뼈대: `core/cause.ts`.
- **Lineage** `{ entity_id, cause_id, kind: birth|growth, birth_group, generation, parents, mutations, principles, model_id, prompt_version }`.
- 원리 6개의 계산식, 적합도(⑧⑨⑩)의 데이터 모델은 2막에 이 장에서 정한다. 파라미터 초안은 `config/principles.yaml`.

## 11. 범위 밖
세계 만남(병합), 다중 사용자 동기화, 음성 입력, Canvas/WebGPU 구현체, 로그인이 필요한 수집, 직접 모델 서빙.
