/**
 * 데이터 구조 요약: 모델에는 값 대신 구조와 요약 통계만 넘긴다 (SPEC 5.2).
 * 동시에 bind 로 쓸 수 있는 데이터 경로 목록을 만든다.
 */

export type ShapeType = 'object' | 'array' | 'number' | 'string' | 'boolean' | 'null' | 'mixed';

export interface ShapeNode {
  path: string;
  type: ShapeType;
  /** 그 경로에서 관측된 값의 개수 (배열이면 원소 수) */
  count: number;
  min?: number;
  max?: number;
  mean?: number;
  /** 숫자 분포 모양 */
  spread?: 'even' | 'few_large' | 'few_small' | 'two_groups' | 'single';
  /** 문자열의 서로 다른 값 개수 */
  distinct?: number;
  /** 시간 순서가 있는 경로인지 */
  ordered?: boolean;
  /** 값이 없는 비율 (0~1) */
  empty_ratio?: number;
}

export interface DataShape {
  root: ShapeType;
  nodes: ShapeNode[];
  truncated: boolean;
}

export interface ShapeOptions {
  maxPaths: number;
  maxDepth: number;
  scanArrayItems: number;
}

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ].*)?$/;

function typeOf(v: unknown): ShapeType {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return 'array';
  switch (typeof v) {
    case 'number':
      return 'number';
    case 'string':
      return 'string';
    case 'boolean':
      return 'boolean';
    default:
      return 'object';
  }
}

function spreadOf(values: number[]): ShapeNode['spread'] {
  if (values.length <= 1) return 'single';
  const s = [...values].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  if (sum === 0) return 'even';
  const top = s.slice(Math.ceil(s.length * 0.8)).reduce((a, b) => a + b, 0);
  const bottom = s.slice(0, Math.floor(s.length * 0.2)).reduce((a, b) => a + b, 0);
  const topShare = top / sum;
  const bottomShare = bottom / sum;
  if (topShare > 0.45) return 'few_large';
  if (bottomShare > 0.0 && topShare < 0.22 && bottomShare > 0.18) return 'few_small';
  const mid = s[Math.floor(s.length / 2)]!;
  const lo = s.filter((v) => v < mid);
  const hi = s.filter((v) => v > mid);
  if (lo.length > 0 && hi.length > 0) {
    const loMean = lo.reduce((a, b) => a + b, 0) / lo.length;
    const hiMean = hi.reduce((a, b) => a + b, 0) / hi.length;
    const range = s[s.length - 1]! - s[0]!;
    if (range > 0 && hiMean - loMean > range * 0.6) return 'two_groups';
  }
  return 'even';
}

/** 경로의 값들을 모아 통계 노드로 만든다. 개별 값은 담지 않는다. */
function summarize(path: string, values: unknown[]): ShapeNode {
  const present = values.filter((v) => v !== null && v !== undefined);
  const kinds = new Set(present.map(typeOf));
  const type: ShapeType =
    kinds.size === 0 ? 'null' : kinds.size === 1 ? [...kinds][0]! : 'mixed';
  const node: ShapeNode = { path, type, count: values.length };
  if (values.length > 0 && present.length < values.length) {
    node.empty_ratio = round((values.length - present.length) / values.length);
  }
  if (type === 'number') {
    const nums = present as number[];
    node.min = round(Math.min(...nums));
    node.max = round(Math.max(...nums));
    node.mean = round(nums.reduce((a, b) => a + b, 0) / nums.length);
    node.spread = spreadOf(nums);
  } else if (type === 'string') {
    const strs = present as string[];
    node.distinct = new Set(strs).size;
    if (strs.every((s) => DATE_RE.test(s))) {
      node.ordered = strs.every((s, i) => i === 0 || strs[i - 1]! <= s);
    }
  } else if (type === 'boolean') {
    const t = (present as boolean[]).filter(Boolean).length;
    node.mean = round(t / Math.max(1, present.length));
  } else if (type === 'array') {
    const lens = (present as unknown[][]).map((a) => a.length);
    node.min = Math.min(...lens);
    node.max = Math.max(...lens);
  }
  return node;
}

function round(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 1000) / 1000;
}

/**
 * 경로별로 값을 모은다. 배열은 `path[]` 하나로 접어 원소들의 통계를 합친다.
 * (같은 구조의 원소 20개 → 경로 20개가 아니라 경로 1개 + 개수 20)
 */
export function describe(data: unknown, opts: ShapeOptions): DataShape {
  const buckets = new Map<string, unknown[]>();
  const order: string[] = [];
  let truncated = false;

  const push = (path: string, value: unknown) => {
    let b = buckets.get(path);
    if (!b) {
      if (order.length >= opts.maxPaths) {
        truncated = true;
        return null;
      }
      b = [];
      buckets.set(path, b);
      order.push(path);
    }
    b.push(value);
    return b;
  };

  const walk = (value: unknown, path: string, depth: number): void => {
    if (Array.isArray(value)) {
      if (push(path, value) === null) return;
      if (depth >= opts.maxDepth) return;
      const scanned = value.slice(0, opts.scanArrayItems);
      if (scanned.length < value.length) truncated = true;
      for (const item of scanned) walk(item, `${path}[]`, depth + 1);
      return;
    }
    if (value && typeof value === 'object') {
      if (depth >= opts.maxDepth) {
        truncated = true;
        return;
      }
      for (const key of Object.keys(value as Record<string, unknown>)) {
        walk((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, depth + 1);
      }
      return;
    }
    push(path, value);
  };

  walk(data, '', 0);
  buckets.delete('');
  const nodes = order.filter((p) => p !== '').map((p) => summarize(p, buckets.get(p)!));
  return { root: typeOf(data), nodes, truncated };
}

/** bind 에 쓸 수 있는 경로: 잎 노드(스칼라)만. 배열·객체 자체는 묶을 수 없다. */
export function bindPaths(shape: DataShape): string[] {
  return shape.nodes
    .filter((n) => n.type === 'number' || n.type === 'string' || n.type === 'boolean')
    .map((n) => n.path);
}
