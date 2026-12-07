# genesis — AI 랜더러

설계 문서: `docs/SPEC.md`, `docs/DECISIONS.md`. 작업 규칙: `CLAUDE.md`.

## 돌리기

```bash
pnpm install
pnpm test        # 단위 테스트 (모델 호출 없음)
pnpm typecheck
pnpm eval:gen    # M1 생성 안정성 평가 (모델 호출. ANTHROPIC_API_KEY 필요)
```

`pnpm eval:gen` 선택지:

| 선택지 | 기본값 | 뜻 |
|---|---|---|
| `--biomes` | `phone_quick` | 기후대, 쉼표로 여럿 (`phone_quick,desktop_deep,extreme`) |
| `--repeat` | `5` | 같은 입력을 몇 번 돌릴지 (반복 일치율 측정용) |
| `--cases` | 전부 | fixture 이름, 쉼표로 여럿 (`01-spend,05-servers`) |
| `--concurrency` | `4` | 동시 호출 수 |
| `--out` | `out/eval` | 기록 위치 |

결과는 `out/eval/latest.json` 과 시각별 파일로 남는다. M1 기준(스키마 유효율 95%, 반복 일치율 80%, 금지 어휘 0)을 못 넘기면 종료 코드 1.

## 패키지

| 패키지 | 내용 |
|---|---|
| `packages/core` | 타입, 설정 로더, 구성안 검증(zod), 원인 해시 체인 |
| `packages/express` | 구조 요약, 프롬프트 조립, 모델 호출, 검증·재시도·부모 형태 대체 |
| `packages/eval` | 고정 세트 평가(`eval:gen`) |

## 설정

파라미터·어휘·프롬프트·모델 ID는 코드가 아니라 `config/` 에 있다. 바꾼 뒤 `pnpm eval:gen` 으로 전후를 비교한다.
