# 레퍼런스 원본 — 애플 HIG · 구글 머티리얼

**이 폴더는 원본이다. 고치지 않는다.** 우리가 쓰는 값은 `config/design/` 의 사본이고,
그 사본의 근거가 여기다.

## 무엇을 가져왔나

| 어디서 | 무엇을 | 몇 개 | 어디에 |
|---|---|---|---|
| 애플 HIG | 부품 설명 전문 | 64편 | `apple-hig/*.md` |
| 애플 HIG | 기초(글자·배치·색·재질·움직임·접근성 등) | 22편 | `apple-hig/기초/*.md` |
| 머티리얼 | 부품별 **자리 목록**(anatomy) | 30편 | `material/anatomy/*.md` |
| 머티리얼 | 부품별 **토큰 전부** | 84부품 / 3,160개 | `material/부품토큰.json` |
| 머티리얼 | 시스템 값(반경·들림·겹·글자 층·움직임) | 5종 | `material/시스템값.md` |

## 어떻게 가져왔나 (다시 받는 법)

- 애플: `developer.apple.com/tutorials/data/design/human-interface-guidelines/<이름>.json`
  — 공식 문서가 쓰는 구조화 원문. 사람 읽는 글로 풀어서 저장했다. **볼드는 원문의 규칙 문장**이다(1,116개).
- 머티리얼: 본 사이트(`m3.material.io`)는 이 환경에서 막혀 있다. 대신
  `@material/web` 2.5.0 패키지(공식 구현)의 `tokens/versions/v0_192/` 와
  `material-components-android` 저장소의 `docs/components/`.
  **구현 원본이라 수치가 글이 아니라 값으로 들어 있다.**

## 쓰는 법

**이름이 아니라 해법을 가져온다**(원칙 9). `card`·`button` 같은 이름은 쓰지 않고,
그 부품이 들고 있는 **자리·층·수치·상태·규칙**을 우리 어휘로 옮긴다.

뜯어본 결과는 `docs/reference/뜯어본결과.md`.

## 라이선스

- 애플 HIG 글: Copyright © Apple Inc. 참고용으로만 둔다.
- 머티리얼: Apache-2.0 (Google LLC).
