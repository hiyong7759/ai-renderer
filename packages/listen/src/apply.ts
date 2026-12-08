/**
 * 요청을 **엔진이** 적용한다 (원칙 4 — 정하는 것은 엔진이다).
 *
 * 두 갈래로 나뉜다.
 * - **곧바로 되는 것**: 크기·빽빽함·되돌리기·다른 씨앗. 모델을 부르지 않는다. 늘 같은 결과다.
 * - **다시 발현해야 하는 것**: 보여달라·빼달라·나눠달라·차례. 그 개체 하나만 다시 부른다.
 *
 * 관문 4 가 재는 것은 **"해당 개체만 바뀌는가"** 이므로, 여기서 건드리는 것도 그 개체뿐이다.
 */
import type { Expression, GenesisConfig } from '@genesis/core';
import type { Ask } from './ask.js';

/** 다시 발현할 때 엔진이 거는 제약. 모델이 지키지 않으면 되돌린다. */
export interface Constraint {
  /** 반드시 걸어야 하는 경로 */
  require: string[];
  /** 걸면 안 되는 경로 */
  forbid: string[];
  /** 되풀이로 나눠야 하는 경로 */
  split: string[];
  /** 차례를 뒤집을 경로 */
  flip: string[];
}

export const emptyConstraint = (): Constraint => ({ require: [], forbid: [], split: [], flip: [] });

export interface Applied {
  /** 모델 없이 바로 된 결과. 없으면 null. */
  expression: Expression | null;
  /** 다시 발현해야 하면 그 제약. 없으면 null. */
  constraint: Constraint | null;
  /** 다른 씨앗으로 가라는 요청이면 그 행위. */
  reseed: boolean;
  /** 되돌리라는 요청인가. */
  undo: boolean;
  /** 사람에게 보여줄 한 줄들. */
  notes: string[];
}

const clamp = (n: number): number => Math.min(1, Math.max(0, Math.round(n * 100) / 100));

/**
 * 곧바로 되는 것부터 적용하고, 남은 것은 제약으로 모은다.
 * 지각 값을 얼마나 움직일지는 설정에서 읽는다(원칙 11).
 */
export function applyAsks(
  cfg: GenesisConfig,
  current: Expression,
  asks: readonly Ask[],
): Applied {
  /**
   * 한 마디는 **사다리 한 칸**을 넘어야 한다(24-35).
   * 전에는 설정에 박힌 0.15 를 썼는데, 사다리가 네 칸이면 한 칸이 0.333 이라
   * **"좀 띄워" 를 한 번 해서는 칸을 못 넘었다.** 화면이 안 바뀌고 사람은 말이 안 듣는다고 느낀다.
   * 그러니 칸 수에서 거꾸로 계산한다 — 폭은 디자인 시스템이 정한 칸 수가 정한다.
   */
  const stepOf = (steps: number): number => 1 / Math.max(1, steps - 1);
  const sizeStep = stepOf(cfg.render.ladder.size_steps);
  const densityStep = stepOf(cfg.render.ladder.density_steps);
  let expr: Expression | null = null;
  const c = emptyConstraint();
  const notes: string[] = [];
  let reseed = false;
  let undo = false;

  for (const a of asks) {
    switch (a.kind) {
      case 'scale': {
        const base: Expression = expr ?? current;
        const now = base.perception.size ?? 0.5;
        expr = { ...base, perception: { ...base.perception, size: clamp(now + sizeStep * a.dir!) } };
        notes.push(a.dir! > 0 ? '크기를 키웠다' : '크기를 줄였다');
        break;
      }
      case 'density': {
        const base: Expression = expr ?? current;
        const now = base.perception.density ?? 0.5;
        expr = {
          ...base,
          perception: { ...base.perception, density: clamp(now + densityStep * a.dir!) },
        };
        notes.push(a.dir! > 0 ? '더 빽빽하게 했다' : '더 성기게 했다');
        break;
      }
      case 'undo':
        undo = true;
        notes.push('한 걸음 되돌렸다');
        break;
      case 'seed':
        reseed = true;
        notes.push('다른 생김새로 바꿔 본다');
        break;
      case 'show':
        c.require.push(a.path!);
        notes.push(`${a.path} 를 보이게 한다`);
        break;
      case 'hide': {
        // **엔진이 바로 뗀다**(24-37). 경로 하나를 떼는 데 모델이 필요 없다.
        // 전에는 모델에게 "걸지 마라" 고 부탁했는데 모델이 그대로 걸어 요청지킴이 떨어졌다.
        // 곧바로 되는 것은 모델을 부르지 않는다(2장).
        const base: Expression = expr ?? current;
        const left = base.bind.filter((b) => b.path !== a.path);
        if (left.length !== base.bind.length) expr = { ...base, bind: left };
        notes.push(`${a.path} 를 뺐다`);
        break;
      }
      case 'split':
        c.split.push(a.path!);
        notes.push(`${a.path} 를 항목마다 나눈다`);
        break;
      case 'order':
        c.flip.push(a.path!);
        notes.push(`${a.path} 의 차례를 바꾼다`);
        break;
    }
  }
  const needsModel =
    c.require.length + c.forbid.length + c.split.length + c.flip.length > 0 || reseed;
  return { expression: expr, constraint: needsModel ? c : null, reseed, undo, notes };
}

/** 모델이 제약을 지켰는지 엔진이 본다. 안 지켰으면 되돌린다. */
export function constraintIssues(
  c: Constraint,
  child: Expression,
): { code: 'ask_unmet'; message: string }[] {
  const paths = new Set(child.bind.map((b) => b.path));
  const missing = c.require.filter((p) => !paths.has(p));
  const kept = c.forbid.filter((p) => paths.has(p));
  const out: { code: 'ask_unmet'; message: string }[] = [];
  if (missing.length > 0)
    out.push({ code: 'ask_unmet', message: `보여달라고 한 것을 안 걸었다: ${missing.join(', ')}` });
  if (kept.length > 0)
    out.push({ code: 'ask_unmet', message: `빼달라고 한 것을 그대로 걸었다: ${kept.join(', ')}` });
  return out;
}

/** 제약을 모델이 읽을 말로. 원문이 아니라 **엔진이 쓴 요구사항**이다. */
export function constraintText(c: Constraint): string {
  const lines: string[] = [];
  if (c.require.length) lines.push(`- 다음 경로는 **반드시** bind 에 건다: ${c.require.join(', ')}`);
  if (c.forbid.length) lines.push(`- 다음 경로는 **절대** 걸지 않는다: ${c.forbid.join(', ')}`);
  if (c.split.length)
    lines.push(`- 다음 경로는 묶어서 하나로 내지 말고 **되풀이되는 자리**에 건다: ${c.split.join(', ')}`);
  if (c.flip.length) lines.push(`- 다음 경로의 차례를 **뒤집는다**: ${c.flip.join(', ')}`);
  return lines.join('\n');
}
