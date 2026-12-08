# AI 랜더러 구현 명세 v0.2

> **[2026-12-08 갱신]** 1막이 끝났다. 이 문서는 설계 당시의 그림이고, 그 뒤로 방향이 두 번
> 바뀌었다(백지 창조 → 기성 형태 위의 진화, 그리고 1막/2막 나눔). **충돌하면
> `docs/DECISIONS.md` 의 뒤쪽 장이 우선이다.** 지금 무엇이 있고 어디까지 됐는지는
> `docs/MAP.md` 를 본다.

## 1. 한 줄 요약
데이터가 들어오거나 사용자가 보거나 말하면 **원인(Cause)**이 생기고, 엔진이 **원리 6개**로 영향받는 **개체(Entity)**와 **부모 유전자(Gene)**를 결정하며, 모델이 **이상향**에 따라 **구성안(Expression)**을 만들고, 엔진이 이를 **공간(Space)** 좌표에 배치해 **시야(View)**에 그린다. 모든 과정은 **족보(Lineage)**에 남는다.

## 2. 저장소 구조
```
genesis/
  CLAUDE.md
  config/                 # 이상향·원소·원리·모델 설정 (버전 필드 포함)
  schema/                 # expression.schema.json
  fixtures/               # 고정 평가 세트(데이터 + 요청)
  packages/
    core/                 # 타입, zod 스키마, 씨앗, 배치(layout), 해시 체인
    express/              # 모델 호출: 프롬프트 조립, tool 스키마, 검증, 대체 구성안
    render/               # 구성안 -> 세계 안 부품(.rw-*). 디자인 시스템 사본을 읽는다
    listen/               # 사람 말 -> 요청 갈래. 되돌리기 걸음
    collect/              # 수집(입구): 공개 피드 / 공개 API / 손으로 넣은 파일
    eval/                 # 평가·관문 스크립트
```

**[2026-12-08 실제와 다른 것]**
- `store/`·`engine/`·`client/`·`server/` 는 **아직 없다.** 1막은 평가 스크립트로 돌린다.
  배치는 `core/layout.ts`, 번역은 `render/` 에 있다 (24-9 위반 기록 참고).
- `sim/`(가상 관찰자)은 **폐기**했다. 사용자가 없으면 아무것도 하지 않는다 (10·13장, 24-18).
- `render/`·`listen/`·`collect/` 는 설계 당시 없던 것이다. 입구(수집)와 출구(번역)를
  갈아끼울 수 있게 가른 결과다 (24-30).

## 3. 개념 → 데이터 모델

### 3.1 World (세계 = 저장소)
| 필드 | 설명 |
|---|---|
| id | 문자열 |
| parent_world_id | 분기 원본 (창세면 null) |
| ideal_version | config/ideal.md 버전 |
| element_version | config/elements.yaml 버전 |
| head_hash | 원인 체인 마지막 해시 |
| created_at | |

### 3.2 Reality (실체)
데이터 원본에 대한 참조. 값은 데이터 소스에서 읽고 모델에 복사 저장하지 않는다.
| 필드 | 설명 |
|---|---|
| id | |
| world_id | |
| source | 데이터셋 이름 |
| path | JSON 경로 (예: `expenses.food.amount`) |
| removed_at | 실체 소멸 시각 (있으면 개체 소멸) |

### 3.3 Entity (개체)
| 필드 | 설명 |
|---|---|
| id | |
| world_id | |
| reality_ids | 연결된 실체들 |
| act | 행위 (원소 목록 중 하나, 예: compare) |
| genes | 보유 유전자 id 배열 |
| variation | 유전자 대비 변이분(JSON patch) |
| why | 존재 이유 문장 |
| meta | 개체 속성: amount, change_rate, importance, relation_density, age, observe_freq |
| pos | 공간 좌표 {x, y, scale} (엔진이 결정) |
| state | awake / dormant / receded / removed |
| important | 중요 표시 여부 |
| last_form | important일 때만 마지막 구성안 저장 |
| born_cause_id | 탄생 원인 |

### 3.4 Relation
`{ id, world_id, from, to, kind, strength(0~1) }` — kind는 원소 설정에서 읽음(초기: contain, order, compare, cause).

### 3.5 Gene (유전자 = 행위에 대한 형태 해법)
| 필드 | 설명 |
|---|---|
| id | form_spec 정규화 JSON의 SHA-256 앞 16자 |
| world_id | |
| act | 대상 행위 |
| form_spec | 형태 해법(지각 단위 파라미터와 프리미티브 조합) |
| env_range | 잘 맞는 환경 범위 {축: [min,max]} |
| cost | 공간·관심 점유 (0~1) |
| compat | 함께 쓰일 수 있는 유전자 id 목록(관측으로 누적) |
| held_count | 보유 개체 수 |
| active | 활성도 (0~1, 망각으로 감소) |
| last_expressed_at | |
| status | active / dormant / extinct |
| origin | genesis / inherited / proposed (모델이 새로 제안) |

### 3.6 Cause (원인, 추가 전용 해시 체인)
| 필드 | 설명 |
|---|---|
| id | |
| world_id | |
| seq | 세계 내 순번 |
| prev_hash / hash | hash = sha256(prev_hash + canonical(payload) + type + ts) |
| type | genesis / data_change / cycle / relation / user_move / observe / interaction / model_version |
| target | 대상 개체·실체·시야 (선택) |
| payload | 타입별 내용 |
| ts | 논리 시각(재생 시 사용) |

### 3.7 Lineage (족보)
| 필드 | 설명 |
|---|---|
| entity_id | |
| cause_id | |
| kind | birth(번식) / growth(성장: 같은 개체의 변화) |
| birth_group | 같은 탄생 사건(원인)에서 함께 태어난 개체 묶음 id. 같은 값 = 같은 배 형제 |
| generation | 세대 번호 (부모 최대값 + 1, 창세 = 0) |
| parents | 부모 개체 id 배열 (창세는 빈 배열) |
| inherited_genes | |
| mutations | [{gene, axis, from, to, env_diff}] |
| principles | 작용한 원리와 입력값 기록 [{name, inputs, result}] |
| model_id / prompt_version / ideal_version | |

### 3.7.1 성장과 형제의 구분
- 성장: 개체 id 유지, 모습만 변함(데이터 값 변화, 시간 흐름, 환경 변화). 의지와 무관한 자연스러운 변화. 족보에 kind=growth로 누적되며 새 개체를 만들지 않음. 성장 중 생긴 변이는 그 개체가 부모가 될 때 자손에게 상속.
- 변형 요청("이거 바꿔줘"): 성장이 아니라 번식. 원래 개체를 부모로 같은 실체를 공유하는 형제를 낳음. 같은 실체를 두고 형제가 경쟁(원리 2)하여 시야에는 하나만 전면에 서고 다른 쪽은 후퇴. 사용자가 계속 쓰는 쪽이 이후 부모가 되고, 쓰이지 않는 쪽은 휴면. 원래 모습은 덮어쓰지 않으므로 되돌리기도 자연스러움.
- 번식: 새 개체 id 생성, kind=birth. 부모 유전자 상속 + 자기 데이터·환경에 따른 변이.
- 형제: 같은 부모를 가진 개체. 같은 birth_group = 한 번에 태어난 형제(예: 식비를 열어 배달·장보기·외식이 함께 탄생), 다른 birth_group = 다른 시점에 태어난 형제(예: 이번 달 식비와 지난달에서 갈라진 다른 개체).
- 형제는 같은 부모에서 출발했으므로, 이후 각자의 성장과 자손 수 차이로 어떤 변이가 환경에 맞았는지 자연스럽게 비교됨(별도 판정 없음).

### 3.8 View (시야) / Environment
- View: `{ user_id, world_id, camera:{x,y,zoom}, device }`
- Environment 벡터(정규화 0~1): `space_room, view_distance, device(phone=0, tablet=.5, desktop=1), cycle_phase, purpose, data_kind`
- 관측자 종류: human / virtual (규칙상 동등, 기록만 구분)

### 3.9 PendingCause
시야 밖 영향권 개체에 쌓이는 보류 원인 `{ entity_id, cause_id, seq }`. 관측(시야 진입) 시 seq 순서대로 적용.

## 4. 처리 파이프라인 (엔진)

```
원인 발생 → 체인에 기록 → 영향 대상 계산(시야 + 영향권) →
  시야 안: 즉시 처리 / 시야 밖 영향권: PendingCause 적재
처리 = 원리 계산(적응·경쟁·전파·상속·변이·망각) →
  발현 필요한 개체만 모델 호출 → 검증 → 배치 → 렌더 → 족보 기록
```

### 4.1 영향 대상
- 시야 안 개체: 카메라 사각형과 교차하는 개체
- 영향권: 시야 안 개체에서 관계를 따라 전파. `influence = Σ strength^hops * decay^hops`, `influence >= influence_threshold`인 개체 (최대 hops = config)

### 4.2 원리 6개 (packages/core/principles, 순수 함수)
파라미터는 `config/principles.yaml`.
1. **적응** `adapt(gene, env) = 1 - mean_axis(dist(env[a], gene.env_range[a]))` (범위 안이면 거리 0)
2. **경쟁** 시야 내 `Σ(cost × scale) > capacity(device)`이면 `contribution = importance × observe_freq × adapt` / `cost` 오름차순으로 scale 축소 → 하한 이하면 state=receded(묶이거나 멀어짐). 삭제하지 않음
3. **전파** 개체 변화량 `Δ`가 이웃에 `Δ × strength × decay`로 전달, threshold 미만이면 중단
4. **상속** 부모 후보 = 같은 세계 awake/dormant 개체 중 `act` 동일 우선, `score = w_env·(1-envDist) + w_rel·relStrength`. 동점 → held 자손 수 많은 순 → 최근 발현 순 → id 사전순
5. **변이** 부모 탄생 환경과 현재 환경의 축별 차이 `|Δ| > mutation_threshold`인 축 목록을 모델에 "적응 대상"으로 전달. 사용자 발화(interaction)도 변이 근거
6. **망각** `active ← active × exp(-Δt / tau)`, 발현 시 `active ← min(1, active + boost)`. `active < extinct_threshold`가 `extinct_after` 동안 지속 → extinct. held_count>0이면 dormant(휴면) 유지, 재발현 시 active 복귀

### 4.3 발현이 필요한 경우
- 탄생(새 실체가 시야/영향권에 등장, 또는 interaction이 새 개체 요구)
- 성장(연결 실체 값 변화, 변이 축 발생, interaction 대상)
- important 개체는 last_form 재사용, 데이터 바인딩만 갱신(모델 호출 없음)
- 그 외에는 캐시: `hash(genes + variation + env 구간 + reality 구조)` 동일하면 재사용

### 4.4 창세
- 빈 유전자 풀. 첫 데이터 유입 시 Cause(type=genesis) 기록
- 부모 없이 이상향 + 원소 + 데이터 구조만으로 모델이 원시 개체를 생성, 모델이 낸 형태는 Gene(origin=genesis)로 등록
- 기존 UI 패턴 주입 없음. 여러 세계 동시 창세 가능(config의 ideal 변형별)

### 4.5 배치(layout)
- 공간은 무한 좌표. 새 개체 초기 위치 = 부모 위치 + 관계 기반 오프셋(결정적: id 해시로 각도)
- 관계 기반 결정적 반복 배치(고정 반복 횟수, 고정 순서) → 겹침 해소
- 같은 입력(개체, 관계, 구성안, 기기)이면 항상 같은 좌표 (테스트로 보장)

## 5. 구성안(Expression)과 모델 호출

### 5.1 구성안 구조 (schema/expression.schema.json)
- `act`: 행위
- `form`: 프리미티브 조합 (region, mark, path, glyph, handle, flow) — 웹 컴포넌트가 아닌 그리기 단위
- `perception`: 지각 단위 값 (size, distance, density, motion, texture, warmth, emphasis, opening)
- `bind`: 프리미티브 ↔ 데이터 경로
- `genes_used`: 사용한 부모 유전자 id
- `proposal`: (선택) 새 원소·원리 제안 {kind, name, reason}

### 5.2 프롬프트 조립 (packages/express)
시스템: `config/ideal.md` + 원소 목록 + 금지 어휘 + 출력 규칙
사용자 메시지(JSON):
```
{ "act_hint", "data_shape"(값 없이 구조·통계 요약), "binds"(사용 가능한 경로),
  "environment", "parents":[{gene form_spec}], "adapt_axes":[...],
  "utterance"(선택), "selected"(선택) }
```
- tool `emit_expression`의 input_schema = expression.schema.json, `tool_choice` 강제
- 샘플링 파라미터(temperature 등)는 요청에 싣지 않는다. model_id / prompt_version은 config에서
- 데이터 값 대신 구조와 요약 통계(개수, 최소·최대, 분포 모양)만 전달

### 5.3 검증과 대체
- zod 검증 → bind 경로 존재 검사 → 프리미티브 수 상한
- 실패 시 1회 재시도(오류 메시지 포함) → 다시 실패하면 부모 유전자 그대로 발현(변이 없음), 족보에 fallback 기록

## 6. 클라이언트
- 렌더러 인터페이스: `mount(root)`, `render(entities, layout, view)`, `patch(entityId, expression)`, `hitTest(point)`. 엔진과 상호작용 코드는 이 인터페이스에만 의존
- 1차 구현체: HTML/CSS. 공간 = 하나의 컨테이너에 CSS transform(translate/scale)으로 카메라 이동·확대, 개체 = 절대 배치 요소, 프리미티브 → 요소+CSS 매핑표(렌더러 내부)
- AI는 HTML/CSS를 만들지 않음. 구성안 → HTML/CSS 번역은 렌더러가 결정적으로 수행
- 이후 구현체 후보: Canvas 2D, WebGPU(공간형·물리 필요 시). 같은 구성안·배치로 렌더러만 교체
- 상호작용 2개만: **선택**(탭/클릭으로 개체 선택) + **말하기**(하단 텍스트 입력, 이후 음성)
- 말하기는 첫 요청과 수정 요청 모두 처리: 선택 개체가 있으면 interaction(target=개체), 없으면 interaction(target=세계)
- 카메라 이동 종료 시 observe 원인 전송(디바운스)
- 중요 표시: 선택 후 "고정" 말하기 또는 길게 누르기


### 6.1 기본 입력 인터페이스 (보존 영역: 진화하지 않음, 엔진 제공)
- 말하기: 하단 고정 입력창(텍스트, 이후 음성). 항상 같은 자리. 선택 개체가 있으면 interaction(target=개체), 없으면 interaction(target=세계).
- 선택: 탭 = 개체 선택(테두리 표시), 빈 곳 탭 = 해제, 길게 누르기 = 중요 표시(고정).
- 공간 조작: 드래그 = 이동, 핀치·두 번 탭 = 확대/축소. 엔진이 처리, 모델 호출 없음.
- 값 입력 두 경로:
  - 말로 입력: "점심 만원 썼어" → 모델이 구조화 추출(별도 tool 스키마) → data_change 원인.
  - 형태 속 손잡이: 구성안의 handle 프리미티브에 `input: {kind: number|text|date|choice, bind}`가 있으면 렌더러는 개체 안에 손잡이(탭 지점)만 그리고, 탭하면 Dock 입력 상태가 열려 브라우저 기본 입력 요소(키보드, 한글 조합, 접근성)로 입력. 입력은 항상 Dock에서. 손잡이의 위치·재질은 진화.
- 인터페이스 상세 흐름: docs/SCENARIO.md
- 되돌리기·형제 전환: 말하기로 처리("아까 게 나았어" → 휴면 형제 전면 복귀).

## 7. 서버 API (Hono)
| 메서드 | 경로 | 내용 |
|---|---|---|
| POST | /worlds | 창세 또는 분기 {parent_world_id?} |
| POST | /worlds/:id/data | 데이터 업로드(JSON) → data_change 원인 |
| POST | /worlds/:id/causes | observe / interaction / user_move 원인 |
| GET | /worlds/:id/state?view= | 시야+영향권 개체·구성안·좌표 |
| GET | /worlds/:id/lineage/:entityId | 족보 |
| GET | /worlds/:id/genes | 유전자 풀(보유·활성) |
| GET | /worlds/:id/metrics | 지표 |

## 8. ~~시뮬레이터 (packages/sim)~~ — 폐기 (2026-12-08)

**가상 관찰자를 폐기했다.** 가짜 평가는 측정이 아니다. 사용자가 없으면 아무것도 하지 않는다.
첫 사용자에게는 우리가 레퍼런스에서 뽑은 **씨앗**을 이상향으로 제공한다.
근거: DECISIONS 10·13장, 24-18.

## 9. 평가·리플레이 (packages/eval)
- `pnpm eval:gen` 고정 세트로 생성 품질 측정 (스키마 유효율, 금지 어휘)
- `pnpm eval:inherit` 부모를 낳고 환경을 바꿔 자식을 낳아 **상속 연속성**(유지율) 측정
- `pnpm eval:why` 저장된 결과로 흔들림의 자리를 따짐 (모델 호출 없음)
- `pnpm replay --config A --config B` 같은 원인 기록을 두 설정으로 재생해 지표 비교
- 지표: 스키마 유효율, 상속 연속성(행위·데이터 경로·그리기 단위·포함 관계 유지율), 동일 입력 반복 일치율(진단용, 통과 기준 아님), 재현율(important), 시야 왕복 유사도, 원인 기록 커버리지(원인이 model_version뿐인 비율 포함), 동점 빈도, 유전자 보유/활성 수, 변이 원인 분포, 기존 패턴 유사도(금지 어휘·구조 탐지)

## 10. 마일스톤과 통과 기준
| M | 내용 | 통과 기준(초안, 시행착오로 조정) |
|---|---|---|
| M0 | 저장소 골격, config 로더, 해시 체인, 타입 | 체인 검증 테스트 통과 |
| M1 생성 | express 패키지, fixtures 25건 | 스키마 유효율 ≥95%, 금지 어휘 0, **상속 연속성**: 부모를 물려받은 자식의 유지율(행위·데이터 경로·그리기 단위·포함 관계)과, 환경이 달라졌는데 아무것도 바꾸지 않은 자식의 비율. 문턱값은 `config/principles.yaml` 의 `inherit.gates` 와 `inherit.max_inert_share` |
| M2 렌더 | HTML/CSS 렌더러, 결정적 배치 | 겹침·잘림 0, 같은 입력 좌표 100% 동일, 폰·데스크톱 2종 |
| M3 차이 | ~~요청 3종 → 고정 화면과 블라인드 비교~~ → **세대가 갈수록 적합도가 올라가는가** | 1세대가 검증된 기성 형태이므로 기준선이 따로 없다. **2막** (24-16, 12장 3번) |
| M4 수정 | 선택+말하기 → 해당 개체만 변화 | **[2026-12-08 통과]** `pnpm say`. ~~사람 판정~~ 대신 **글자 단위 비교** — 말한 개체 말고 HTML 이 글자 하나라도 다르면 미달. 원문보존 8/8 · 알아들음 8/8 · 그개체만 8/8 · 요청지킴 8/8 (24-29) |
| M5 재현 | important 재현 | **[2026-12-08 통과]** `pnpm eval:again`. 중요표시 글자 그대로 같음 2/2, 나머지는 행위·경로·자리 유지율로 잰다 (24-31) |
| M6 유전 | 원리 6개, 족보, 시뮬레이터 | 모든 발현에 원인·족보 존재, 세대 진행 시 재사용률 추이 관찰 |

M1 안정성 기준을 바꾼 까닭: 같은 입력에 모델을 여러 번 부르는 일은 이 설계에서 일어나지 않는다.
한 번 나온 모습은 유전자로 남고 다음에는 물려받는다(절대원칙 3·4). 반복 일치율은 상속을 꺼 놓고
(`parents: []`) 모델에게 혼자 결정적이 되라고 요구하는 지표였고, 모델은 그럴 수 없다(샘플링
파라미터도 쓸 수 없다 — 5.2 참고). 실제로 지켜야 할 것은 "세계가 갑자기 딴판이 되지 않는 것"이고,
그것은 부모를 물려받은 자식이 부모 곁에 머무는가로 잰다. 반복 일치율은 모델이 얼마나 흔들리는지
보는 진단 지표로 남긴다. 모델이 적응을 건너뛰는 흔들림은 엔진이 흡수한다: adapt_axes 가 있는데 부모와 똑같이 내면
양식 위반과 같은 급으로 보고 다시 부른다(5.3).

중단 기준: M3에서 선호가 고정 화면보다 낮으면 생명 모델(M6) 진행 전에 이상향·원소 재설계.

### 10.1 지금까지 (2026-12-08)

| 쓰는 말 | 무엇을 재나 | 결과 |
|---|---|---|
| `pnpm eval:gen` | 생성 품질 (스키마 유효율·금지 어휘) | 통과 |
| `pnpm eval:inherit` | 상속 연속성 (M1 안정성) | 통과 |
| `pnpm eval:render` | M2 렌더 — 가로 넘침 0 · 글자 잘림 0 · 최소 터치 · 재현 · 2종 창 | 통과 |
| `pnpm eval:seed` | 씨앗 — 관계 이어받음 · 데이터에 닿음 · 되돌림 없음 · 행위 덮음 | 통과 (24-28) |
| `pnpm say` | 관문 4 — 말로 고치기 | 통과 (24-29) |
| `pnpm eval:again` | 관문 5 — 재현 | 통과 (24-31) |
| `pnpm portal` | 1막의 제품. 한 사람의 하루를 한 화면으로 | 됨 (24-25) |
| `pnpm eval:why` | 저장된 결과 재분석 (모델 호출 없음) | 됨 |

## 11. 수집 (입구) — 2026-12-08 신설

가운데는 하나로 만들고 **입구와 출구만 갈아끼운다**(2장). 입구가 수집이다.

```
Source { id, kind: feed|json|hand, url?, pick?, file?, limit? }
Gathered { id, kind, data | null, from, why | null }
```

- `feed` 공개 피드(RSS·Atom) — 제목·주소·때·한 줄 요약만 꺼낸다. 라이브러리를 쓰지 않는다
- `json` 공개 API — `pick` 으로 쓸 가지를 고르고 `limit` 으로 자른다
- `hand` 사람이 직접 넣은 파일 — 그물이 막혀도 늘 된다
- **막힌 곳은 던지지 않는다.** 까닭을 들고 돌아오고 그 묶음만 없는 것으로 둔다
- 가져오는 손(`Fetcher`)은 갈아끼운다 — 그물도, 파일도, 시험용 가짜도 같은 자리에 꽂힌다
- 설정: `config/sources.yaml`

## 12. 말 알아듣기 (관문 4) — 2026-12-08 신설

```
Heard { read, target?, asks: Ask[] }            // AI 가 내는 것. 이게 전부다
Ask   { kind: show|hide|split|scale|density|seed|order|undo, path?, dir? }
Said  { words, read, target, asks, at }         // words 는 사람 말 그대로
```

- **AI 는 알아듣기만 한다.** 크기·색 값을 담을 칸이 스키마에 **아예 없다**(원칙 4)
- **원문은 고치지 않는다.** `read` 는 그 아래 덧붙는 해석 한 줄이다(원칙 8)
- 알아들을 수 없으면 `asks` 를 비워 돌려준다. **지어내지 않는 것이 통과 조건의 하나다**
- 엔진이 적용한다: 개체를 고르고(목록에 있는 것만), 경로를 거르고(자료에 있는 것만),
  크기·빽빽함을 움직이고(`principles.yaml` 의 `say.step`), 되돌리고,
  다시 발현할 제약을 쓰고, 모델이 제약을 지켰는지 검사한다(`ask_unmet`)
- **곧바로 되는 것은 모델을 부르지 않는다**: 크기·빽빽함·되돌리기
- **되돌리기는 걸음을 개체마다 따로 쌓는다**(`Past<T>`). 판 전체를 되감으면 말하지 않은
  개체까지 돌아간다
- 설정: `config/ask_rules.md`, `schema/ask.schema.json`

## 13. 1차 범위 밖 (기록만)
세계 만남(병합)·이상향 번역, 다중 사용자 동기화, 음성 입력, WebGPU, 2단계 공간형, 직접 모델 서빙(증류). 단, 데이터 모델은 이를 막지 않게 유지(world_id, parent_world_id, 해시 체인).
