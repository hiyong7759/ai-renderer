/**
 * 개체가 차지하는 네모를 결정적으로 잰다.
 * 같은 구성안이면 늘 같은 크기가 나온다 (무작위·시각 의존 없음).
 */
import type { Expression, LayoutBox, RenderConfig } from '@genesis/core';
import { repeatCount, resolveBinds, type Bound } from './bind.js';
import type { DataShapeLike } from './shape-types.js';

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 지각 값 하나를 0~1 로 읽는다. 없으면 가운데(0.5). */
export function unit(perception: Record<string, number | undefined>, name: string): number {
  const v = perception[name];
  return typeof v === 'number' ? clamp(v, 0, 1) : 0.5;
}

/**
 * 네모 크기 = 기본 + 형태 항목 수 + 지각 size.
 * 항목이 많을수록, size 가 클수록 커진다. 상·하한으로 잘라 한없이 커지지 않게 한다.
 */
/**
 * 실제로 그려질 조각 수. bind 로 값이 여럿 걸린 항목은 그 수만큼 되풀이되므로
 * 형태 항목 수만 세면 모자란다. 그러면 개체 안에서 넘쳐 잘린다.
 */
export function countUnits(expr: Expression, bounds?: Map<string, Bound[]>): number {
  if (!bounds || bounds.size === 0) return expr.form.length;
  return expr.form.reduce((sum, item) => sum + repeatCount(bounds.get(item.id)), 0);
}

export function measure(
  expr: Expression,
  cfg: RenderConfig,
  bounds?: Map<string, Bound[]>,
): { w: number; h: number } {
  const b = cfg.box;
  const size = unit(expr.perception as Record<string, number | undefined>, 'size');
  // 조각 수는 넓이로 늘어나므로 한 변은 제곱근에 따라 커진다.
  const units = countUnits(expr, bounds);
  const grown = (b.base + Math.sqrt(units) * b.per_item) * (1 + size * b.size_gain);
  const side = clamp(grown, b.min, b.max);
  // 가로세로는 density 로 갈린다. 빽빽할수록 세로로 길어진다.
  const density = unit(expr.perception as Record<string, number | undefined>, 'density');
  // 빽빽할수록 가로가 줄고 세로가 는다. 수치는 설정에서 읽는다(원칙 11).
  const w = clamp(side * (b.wide - density * b.squeeze), b.min, b.max);
  const h = clamp(side * (b.tall + density * b.squeeze), b.min, b.max);
  return { w: Math.round(w), h: Math.round(h) };
}

/** 여러 개체를 배치에 넘길 네모 목록으로 바꾼다. */
/** 배치에 넘길 네모 목록. 데이터를 주면 되풀이되는 조각까지 쳐서 잰다. */
export function measureAll(
  entities: readonly { id: string; expression: Expression }[],
  cfg: RenderConfig,
  ctx?: { data?: unknown; shape?: DataShapeLike },
): LayoutBox[] {
  return entities.map((e) => ({
    id: e.id,
    ...measure(e.expression, cfg, boundsFor(e.expression, cfg, ctx)),
  }));
}

/** 그 구성안의 bind 를 푼 결과. 데이터가 없으면 아무것도 걸리지 않는다. */
export function boundsFor(
  expr: Expression,
  cfg: RenderConfig,
  ctx?: { data?: unknown; shape?: DataShapeLike },
): Map<string, Bound[]> {
  if (!ctx || ctx.data === undefined) return new Map();
  return resolveBinds(expr, ctx.data, ctx.shape, {
    maxRepeat: cfg.bind.max_repeat,
    maxLabel: cfg.bind.max_label,
    units: cfg.label.number_units,
    decimals: cfg.label.decimals,
  });
}
