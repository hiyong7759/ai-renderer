/**
 * 배치 (SPEC 4.5). 순수 함수이고 무작위를 쓰지 않는다.
 *
 * - 공간은 무한 좌표다. 화면 크기는 카메라를 맞출 때만 쓴다 (절대원칙 1: 화면 단위 금지).
 * - 새 개체의 처음 자리 = 부모 자리 + 관계 기반 오프셋. 각도는 id 해시로 정한다.
 * - 겹침은 고정 횟수·고정 순서의 반복으로 푼다.
 * - 같은 입력이면 항상 같은 좌표가 나온다.
 */
import { sha256 } from './canonical.js';
import type { Relation } from './types.js';

/** 배치할 덩어리 하나. 크기는 렌더러가 구성안에서 결정적으로 잰다. */
export interface LayoutBox {
  id: string;
  w: number;
  h: number;
}

export interface LayoutOptions {
  /** 덩어리 사이 최소 간격 */
  gap: number;
  /** 한 덩어리의 자리를 찾을 때 훑어볼 후보 수 (고정). 다 쓰면 그 자리에 둔다. */
  probes: number;
  /** 뿌리 개체를 둘러 놓을 때의 반지름 단위 */
  ring: number;
  /** 좌표를 이 자리수로 맞춘다. 떠돌이 오차가 쌓이지 않게 한다. */
  precision: number;
}

export interface Placed extends LayoutBox {
  x: number;
  y: number;
}

/** 보는 창에 내용 전체를 담는 카메라. 잘림이 생기지 않게 한다. */
export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export interface LayoutResult {
  placed: Placed[];
  camera: Camera;
  /** 내용 전체를 감싸는 네모 */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** id 로부터 정해지는 각도(0~2π). 무작위가 아니라 해시다. */
export function angleOf(id: string): number {
  const hex = sha256(id).slice(0, 8);
  return (parseInt(hex, 16) / 0xffffffff) * Math.PI * 2;
}

function round(n: number, precision: number): number {
  const f = 10 ** precision;
  return Math.round(n * f) / f;
}

/** 두 네모가 간격까지 쳐서 겹치는지. */
export function overlaps(a: Placed, b: Placed, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.w + b.w + gap * 2 &&
    Math.abs(a.y - b.y) * 2 < a.h + b.h + gap * 2
  );
}

export function layout(
  boxes: readonly LayoutBox[],
  relations: readonly Relation[],
  opts: LayoutOptions,
): LayoutResult {
  // 고정 순서: id 사전순. 입력 순서가 달라도 결과가 같아야 한다.
  const order = [...boxes].sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(order.map((b) => [b.id, b]));

  // 부모는 관계의 from 쪽. 한 개체에 여러 부모가 오면 id 사전순으로 첫 번째만 쓴다.
  const parentOf = new Map<string, string>();
  for (const r of [...relations].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!byId.has(r.from) || !byId.has(r.to) || r.from === r.to) continue;
    if (!parentOf.has(r.to)) parentOf.set(r.to, r.from);
  }

  // 고리(순환) 끊기: 조상을 따라가다 자기 자신이 나오면 뿌리로 둔다.
  const rootOf = (id: string): boolean => {
    const seen = new Set<string>([id]);
    let cur = parentOf.get(id);
    while (cur !== undefined) {
      if (seen.has(cur)) {
        parentOf.delete(id);
        return true;
      }
      seen.add(cur);
      cur = parentOf.get(cur);
    }
    return parentOf.get(id) === undefined;
  };

  // 딱 맞게만 떼어 놓으면 떠돌이 오차와 좌표 반올림 때문에 다시 겹친 것으로 읽힌다.
  // 반올림 한 칸만큼 여유를 두고 자리를 고른다.
  const slack = 10 ** -opts.precision;

  // 놓는 순서: 뿌리부터 id 사전순, 그 다음 부모가 놓인 자식. 입력 순서와 무관하다.
  const roots = order.filter((b) => rootOf(b.id));
  const placeOrder: LayoutBox[] = [];
  const queued = new Set<string>();
  for (const b of roots) {
    placeOrder.push(b);
    queued.add(b.id);
  }
  for (let i = 0; i < placeOrder.length; i++) {
    for (const b of order) {
      if (queued.has(b.id)) continue;
      if (parentOf.get(b.id) !== placeOrder[i]!.id) continue;
      placeOrder.push(b);
      queued.add(b.id);
    }
  }
  for (const b of order) {
    if (!queued.has(b.id)) {
      placeOrder.push(b);
      queued.add(b.id);
    }
  }

  // 자리 찾기: 기준점에서 해바라기 나선을 따라 훑으며 처음 비는 자리에 놓는다.
  // 황금각은 정해진 상수다(무작위 아님). 반지름이 계속 자라므로 반드시 빈자리가 나온다.
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const placed: Placed[] = [];

  placeOrder.forEach((b, index) => {
    const parent = parentOf.get(b.id);
    const anchorBox = parent === undefined ? undefined : placed.find((p) => p.id === parent);
    const anchor = anchorBox
      ? { x: anchorBox.x, y: anchorBox.y }
      : (() => {
          const r = index === 0 ? 0 : opts.ring * Math.sqrt(index);
          const a = angleOf(b.id);
          return { x: Math.cos(a) * r, y: Math.sin(a) * r };
        })();

    const start = angleOf(b.id);
    const spread = (b.w + b.h) / 2 + opts.gap;
    let chosen = { x: anchor.x, y: anchor.y };
    for (let k = 0; k < Math.max(1, opts.probes); k++) {
      const rad = k === 0 ? 0 : spread * Math.sqrt(k);
      const ang = start + k * GOLDEN;
      const cand: Placed = {
        ...b,
        x: anchor.x + Math.cos(ang) * rad,
        y: anchor.y + Math.sin(ang) * rad,
      };
      if (!placed.some((q) => overlaps(cand, q, opts.gap + slack))) {
        chosen = { x: cand.x, y: cand.y };
        break;
      }
      chosen = { x: cand.x, y: cand.y };
    }
    placed.push({ ...b, ...chosen });
  });

  const rounded: Placed[] = placed.map((p) => ({
    ...p,
    x: round(p.x, opts.precision),
    y: round(p.y, opts.precision),
  }));

  const bounds = rounded.reduce(
    (acc, p) => ({
      minX: Math.min(acc.minX, p.x - p.w / 2),
      minY: Math.min(acc.minY, p.y - p.h / 2),
      maxX: Math.max(acc.maxX, p.x + p.w / 2),
      maxY: Math.max(acc.maxY, p.y + p.h / 2),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );

  return { placed: rounded, camera: { x: 0, y: 0, scale: 1 }, bounds };
}

/** 내용 전체가 보는 창에 들어오도록 카메라를 맞춘다. 잘림을 없앤다. */
export function fitCamera(
  bounds: LayoutResult['bounds'],
  viewport: { w: number; h: number },
  opts: { margin: number; precision: number },
): Camera {
  if (!Number.isFinite(bounds.minX)) return { x: 0, y: 0, scale: 1 };
  const w = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const h = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const usableW = Math.max(viewport.w - opts.margin * 2, 1);
  const usableH = Math.max(viewport.h - opts.margin * 2, 1);
  const scale = round(Math.min(usableW / w, usableH / h, 1), opts.precision);
  return {
    x: round((bounds.minX + bounds.maxX) / 2, opts.precision),
    y: round((bounds.minY + bounds.maxY) / 2, opts.precision),
    scale,
  };
}
