/**
 * 개체가 차지하는 네모를 결정적으로 잰다.
 * 같은 구성안이면 늘 같은 크기가 나온다 (무작위·시각 의존 없음).
 */
import type { Expression, LayoutBox, RenderConfig } from '@genesis/core';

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
export function measure(expr: Expression, cfg: RenderConfig): { w: number; h: number } {
  const b = cfg.box;
  const size = unit(expr.perception as Record<string, number | undefined>, 'size');
  const grown = (b.base + expr.form.length * b.per_item) * (1 + size * b.size_gain);
  const side = clamp(grown, b.min, b.max);
  // 가로세로는 density 로 갈린다. 빽빽할수록 세로로 길어진다.
  const density = unit(expr.perception as Record<string, number | undefined>, 'density');
  const w = clamp(side * (1.15 - density * 0.3), b.min, b.max);
  const h = clamp(side * (0.85 + density * 0.3), b.min, b.max);
  return { w: Math.round(w), h: Math.round(h) };
}

/** 여러 개체를 배치에 넘길 네모 목록으로 바꾼다. */
export function measureAll(
  entities: readonly { id: string; expression: Expression }[],
  cfg: RenderConfig,
): LayoutBox[] {
  return entities.map((e) => ({ id: e.id, ...measure(e.expression, cfg) }));
}
