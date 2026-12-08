/**
 * bind 풀기: 데이터 경로를 읽어 결(channel)로 쓸 값으로 바꾼다.
 *
 * 구성안에는 데이터 값이 없다. 경로만 있다 (절대원칙 5).
 * 그 경로를 실제 데이터에 맞춰 읽고 0~1 로 고르는 것이 렌더러의 일이다.
 * 값이 여럿인 경로(items[].amount)는 그 수만큼 되풀이해 그린다 —
 * 양과 변화를 숫자 없이 가늠하게 하는 길이다 (ideal.md 5).
 */
import type { DataShapeLike, Expression } from './shape-types.js';

/** 경로 하나를 읽어 값 목록으로. 배열 경로면 원소 수만큼 나온다. */
export function readPath(data: unknown, path: string): unknown[] {
  const parts = path.split('.');
  let cursor: unknown[] = [data];
  for (const raw of parts) {
    const isArray = raw.endsWith('[]');
    const key = isArray ? raw.slice(0, -2) : raw;
    const next: unknown[] = [];
    for (const node of cursor) {
      if (node === null || typeof node !== 'object') continue;
      const v = key === '' ? node : (node as Record<string, unknown>)[key];
      if (v === undefined) continue;
      if (isArray) {
        if (Array.isArray(v)) next.push(...v);
      } else {
        next.push(v);
      }
    }
    cursor = next;
  }
  return cursor;
}

export interface Bound {
  channel: string;
  /** 0~1 로 고른 값. 글자 결이면 비어 있다. */
  levels: number[];
  /** 글자 결일 때 보여줄 값. */
  labels: string[];
  /** 그 글자가 숫자에서 나왔는가. 디자인 시스템에서 이름과 값은 꼴이 다르다. */
  numeric?: boolean;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * 숫자를 0~1 로 고른다. 폭이 없으면(값이 하나뿐) 가운데로 둔다.
 * 기준은 데이터 구조 요약의 min/max 다. 렌더러가 제 맘대로 정하지 않는다.
 */
export function levelsOf(values: unknown[], node: { min?: number; max?: number } | undefined): number[] {
  // 참·거짓은 그대로 1 과 0 으로 본다. 그래야 "고정인지 아닌지" 가 형태로 드러난다.
  const nums = values
    .map((v) => (typeof v === 'boolean' ? (v ? 1 : 0) : v))
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return [];
  // 참·거짓만 있는 경로는 구조 요약의 min/max 와 무관하게 0~1 그대로 쓴다.
  if (values.every((v) => typeof v === 'boolean')) return nums;
  const lo = node?.min ?? Math.min(...nums);
  const hi = node?.max ?? Math.max(...nums);
  const span = hi - lo;
  // **한도가 없으면 길이가 없다.** 폭이 0이면 그 숫자가 "얼마나" 인지 알 길이 없는데
  // 전에는 0.5 를 돌려주었다. 그러면 막대가 정확히 절반 차서 사람은 "반쯤 썼다" 로
  // 읽는다. 아무 뜻 없는 눈금은 틀린 눈금보다 나쁘지 않다 — 똑같이 나쁘다.
  // (원칙 13 문턱: 정확한 값 읽기는 타협 없다. 24-32)
  if (!Number.isFinite(span) || span <= 0) return [];
  return nums.map((v) => clamp01((v - lo) / span));
}

/** 숫자를 읽기 좋게 줄여 쓴다. 649800000 -> "6.5억". 단위는 설정에서 읽는다. */
export function formatNumber(v: number, units: [string, number][], decimals: number): string {
  const neg = v < 0;
  const a = Math.abs(v);
  for (const [suffix, step] of units) {
    if (a >= step) {
      const q = a / step;
      // 정수로 떨어지면 소수점을 붙이지 않는다.
      const body = Number.isInteger(q) ? String(q) : q.toFixed(decimals).replace(/\.0+$/, '');
      return `${neg ? '-' : ''}${body}${suffix}`;
    }
  }
  const body = Number.isInteger(a) ? String(a) : a.toFixed(decimals).replace(/\.0+$/, '');
  return `${neg ? '-' : ''}${body}`;
}

/**
 * 글자로 보여줄 값. 길면 자른다.
 *
 * DECISIONS 21장: "글자·숫자는 지도의 지명처럼 또렷한 글자 층으로 별도 유지
 * (정확한 값 읽기 보장)". 그러므로 **숫자도 글자로 찍는다.**
 * 이상향 5번("숫자를 읽지 않아도 가늠된다")은 숫자를 지우라는 뜻이 아니라
 * 숫자 없이도 가늠되게 하라는 뜻이다. 둘 다여야 한다. (24-11 되돌림)
 *
 * 참·거짓만은 글자로 찍지 않는다. true/false 자체는 사람에게 뜻이 없고,
 * 21장이 말한 "글자·숫자" 에 들지 않는다. 그것은 결로 드러낸다.
 */
function labelsOf(values: unknown[], opts: LabelOpts): string[] {
  // 값이 비었어도 자리를 비워 둔다. 걸러내면 줄 수가 어긋나서
  // "오류 없는 서버" 자리에 다음 서버의 오류가 올라붙는다.
  const out = values.map((v) => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return formatNumber(v, opts.units, opts.decimals);
    return '';
  });
  // 하나도 글자가 되지 않으면 글자 결이 아니다 (참·거짓만 있는 경로 등).
  if (out.every((s) => s === '')) return [];
  return out.map((s) => (s.length > opts.maxLen ? `${s.slice(0, opts.maxLen)}…` : s));
}

const NAME_SLOTS = new Set(['head', 'over', 'name']);

/** 경로 끝 이름을 사람이 읽게. "지금_기온" -> "지금 기온". */
export function keyName(path: string): string {
  const last = path.split('.').pop() ?? path;
  return last.replace(/\[\]/g, '').replace(/_/g, ' ');
}

export interface LabelOpts {
  maxLen: number;
  units: [string, number][];
  decimals: number;
}

/**
 * 구성안의 bind 를 풀어 "어느 형태 항목에 어떤 결로 무슨 값" 으로 바꾼다.
 * 같은 데이터·같은 구성안이면 늘 같은 결과가 나온다.
 */
export function resolveBinds(
  expr: Expression,
  data: unknown,
  shape: DataShapeLike | undefined,
  opts: { maxRepeat: number; maxLabel: number; units: [string, number][]; decimals: number },
): Map<string, Bound[]> {
  const nodeByPath = new Map((shape?.nodes ?? []).map((n) => [n.path, n]));
  const out = new Map<string, Bound[]>();
  // 고정 순서: 경로·결 사전순. 입력 순서가 달라도 같은 그림이 나온다.
  const ordered = [...expr.bind].sort((a, b) =>
    `${a.primitive_id}|${a.channel}|${a.path}`.localeCompare(`${b.primitive_id}|${b.channel}|${b.path}`),
  );
  for (const b of ordered) {
    const values = readPath(data, b.path).slice(0, opts.maxRepeat);
    if (values.length === 0) continue;
    let bound: Bound;
    if (b.channel === 'text') {
      const labels = labelsOf(values, {
        maxLen: opts.maxLabel,
        units: opts.units,
        decimals: opts.decimals,
      });
      // 참·거짓만 남은 경로는 글자가 되지 않는다. 그때만 크기로 돌린다.
      const numeric = values.some((v) => typeof v === 'number' && Number.isFinite(v));
      // **홀로 선 숫자에는 이름을 붙인다**(24-39). "7" 만 서면 무엇의 7인지 모른다.
      // 되풀이되지 않는 숫자 하나는 자료의 이름(경로 끝 이름)을 앞에 단다 — "안 읽음 7".
      // 값이 아니라 자료의 **구조**에서 오므로 원칙 5(값은 참조로만)에 걸리지 않는다.
      // 되풀이되는 숫자는 줄의 다른 글이 이름 노릇을 한다.
      // 이름 자리(머리글·윗글·주글)에 선 숫자도 마찬가지다 — 되풀이되어도 "36" 은 이름이 아니다.
      const slot = expr.form.find((f) => f.id === b.primitive_id)?.slot ?? '';
      const allNum = values.every((v) => typeof v === 'number' && Number.isFinite(v));
      // 되풀이되는 숫자인데 같은 되풀이 안에 **글 이름이 하나도 걸리지 않았으면** 이것도 이름을 단다.
      // 자료에 글 이름이 아예 없는 목록(주별 평균)은 검사가 물을 곳이 없다 — 번역기가 맡는다.
      const arr = b.path.includes('[]') ? b.path.slice(0, b.path.lastIndexOf('[]') + 2) : null;
      const rowNamed =
        arr !== null &&
        expr.bind.some(
          (x) =>
            x !== b &&
            x.channel === 'text' &&
            x.path.startsWith(arr) &&
            readPath(data, x.path).some((v) => typeof v === 'string'),
        );
      const lone =
        labels.length > 0 &&
        allNum &&
        ((labels.length === 1 && !b.path.includes('[]')) ||
          NAME_SLOTS.has(slot) ||
          (arr !== null && !rowNamed));
      const named = lone ? labels.map((l) => `${keyName(b.path)} ${l}`) : labels;
      bound =
        labels.length > 0
          ? { channel: 'text', levels: levelsOf(values, nodeByPath.get(b.path)), labels: named, numeric }
          : { channel: 'size', levels: levelsOf(values, nodeByPath.get(b.path)), labels: [] };
    } else {
      bound = { channel: b.channel, levels: levelsOf(values, nodeByPath.get(b.path)), labels: [] };
    }
    if (bound.levels.length === 0 && bound.labels.length === 0) continue;
    const list = out.get(b.primitive_id) ?? [];
    list.push(bound);
    out.set(b.primitive_id, list);
  }
  // **한 값을 그 한도에 대어 그린다**(24-39). 채움에 값 하나, 그 길에 한도 하나가 걸렸으면
  // 길이 = 값 / 한도. 되풀이되지 않는 숫자도 한도가 있으면 "얼마나" 를 말할 수 있다.
  // 이미 다른 길이(되풀이)가 있으면 건드리지 않는다.
  const single = (id: string): number | null => {
    const b = expr.bind.find((x) => x.primitive_id === id && x.channel !== 'text');
    if (!b) return null;
    const v = readPath(data, b.path);
    return v.length === 1 && typeof v[0] === 'number' && Number.isFinite(v[0]) ? v[0] : null;
  };
  for (const f of expr.form) {
    if (f.slot !== 'fill' || f.parent === undefined) continue;
    const track = expr.form.find((x) => x.id === f.parent && x.slot === 'track');
    if (!track) continue;
    const has = (out.get(f.id) ?? []).some((b) => b.channel !== 'text' && b.levels.length > 0);
    if (has) continue;
    const value = single(f.id);
    const limit = single(track.id);
    if (value === null || limit === null || limit <= 0) continue;
    const list = (out.get(f.id) ?? []).filter((b) => b.channel === 'text');
    list.push({ channel: 'size', levels: [clamp01(value / limit)], labels: [] });
    out.set(f.id, list);
    // 길 자신은 한도라서 따로 길이를 갖지 않는다.
    out.set(track.id, (out.get(track.id) ?? []).filter((b) => b.channel === 'text'));
  }
  return out;
}

/** 그 항목을 몇 번 되풀이해 그릴지. 결에 걸린 값이 많은 쪽을 따른다. */
export function repeatCount(bounds: readonly Bound[] | undefined): number {
  if (!bounds || bounds.length === 0) return 1;
  return Math.max(1, ...bounds.map((b) => Math.max(b.levels.length, b.labels.length)));
}

/** i 번째 되풀이에서 그 결의 값. 값이 모자라면 마지막 것을 쓴다. */
export function levelAt(bounds: readonly Bound[] | undefined, channel: string, i: number): number | null {
  const b = bounds?.find((x) => x.channel === channel);
  if (!b || b.levels.length === 0) return null;
  return b.levels[Math.min(i, b.levels.length - 1)]!;
}

export function labelAt(bounds: readonly Bound[] | undefined, i: number): string | null {
  const b = bounds?.find((x) => x.channel === 'text');
  if (!b || b.labels.length === 0) return null;
  // 자리는 지키되 빈 값은 그리지 않는다.
  return b.labels[Math.min(i, b.labels.length - 1)] || null;
}
