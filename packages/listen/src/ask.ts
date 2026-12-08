/**
 * 사람 말 -> 요청 (관문 4 "선택 + 말하기로 해당 개체만 바뀌는가").
 *
 * AI 는 **알아듣기만** 한다(원칙 4, AI 의 일 ③). 무엇을 어떻게 그릴지는 엔진이 정한다.
 * 그래서 갈래는 닫힌 목록이고, 값(숫자·색)은 담을 자리가 아예 없다.
 */
import { z } from 'zod';

export const askKinds = [
  'show',    // 이것도 보여달라
  'hide',    // 이건 빼달라
  'split',   // 묶지 말고 항목마다 나눠달라
  'scale',   // 크게 / 작게
  'density', // 빽빽하게 / 성기게
  'seed',    // 다른 생김새로
  'order',   // 차례를 바꿔달라
  'undo',    // 되돌려달라
] as const;

export const askSchema = z
  .object({
    kind: z.enum(askKinds),
    path: z.string().optional(),
    dir: z.union([z.literal(1), z.literal(-1)]).optional(),
  })
  .strict();

export const heardSchema = z
  .object({
    // 길이로 떨어뜨리지 않는다. 길면 **엔진이 자른다**(24-32).
    // 해석 한 줄이 길다고 답 전체를 버리면 **사람이 한 말까지 같이 잃는다**.
    read: z.string(),
    target: z.string().optional(),
    asks: z.array(askSchema).max(4),
  })
  .strict();

export type Ask = z.infer<typeof askSchema>;
export type Heard = z.infer<typeof heardSchema>;

/** 말 한 마디의 기록. **원문은 고치지 않는다 — 해석은 아래에 덧붙는 한 줄이다**(원칙 8). */
export interface Said {
  /** 사람이 한 말. 그대로. 절대 고쳐 쓰지 않는다. */
  words: string;
  /** 그 아래 덧붙는 해석 한 줄. 틀리면 이 줄만 다시 쓴다. */
  read: string;
  target: string | null;
  asks: Ask[];
  at: string;
}

/** 엔진이 걸러낸 뒤의 요청. 알아들을 수 없던 것은 여기서 빠진다. */
export interface Checked {
  asks: Ask[];
  /** 왜 빠졌는지. 사람에게 그대로 보여준다 — 조용히 버리지 않는다. */
  dropped: { ask: Ask; why: string }[];
}

/**
 * 엔진이 요청을 검사한다. 모델이 지어낸 경로는 여기서 떨어진다(원칙 5).
 * 떨어뜨린 것은 숨기지 않고 돌려준다 — 말한 사람이 왜 안 됐는지 알아야 한다.
 */
export function checkAsks(asks: readonly Ask[], binds: readonly string[]): Checked {
  const needPath = new Set(['show', 'hide', 'split', 'order']);
  const needDir = new Set(['scale', 'density']);
  const out: Ask[] = [];
  const dropped: { ask: Ask; why: string }[] = [];
  for (const a of asks) {
    if (needPath.has(a.kind)) {
      if (!a.path) {
        dropped.push({ ask: a, why: '무엇을 두고 하는 말인지가 없다' });
        continue;
      }
      if (!binds.includes(a.path)) {
        dropped.push({ ask: a, why: `자료에 ${a.path} 가 없다` });
        continue;
      }
    }
    if (needDir.has(a.kind) && a.dir !== 1 && a.dir !== -1) {
      dropped.push({ ask: a, why: '키우라는 건지 줄이라는 건지가 없다' });
      continue;
    }
    out.push(a);
  }
  return { asks: out, dropped };
}
