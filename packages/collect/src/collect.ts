/**
 * 여러 군데서 모아 **한 화면이 쓸 수 있는 모양**으로 돌려준다.
 *
 * 못 가져온 곳은 **던지지 않고 까닭을 들고 돌아온다.** 한 군데가 막혔다고 화면 전체가
 * 비면 안 된다 — 가져온 것으로 그리고, 못 가져온 것은 못 가져왔다고 말한다.
 * 차례는 설정에 적힌 그대로다. 같은 설정이면 늘 같은 차례다(원칙 2).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFeed } from './feed.js';
import { netFetcher, type Fetcher, type Gathered, type Source } from './source.js';

export interface Sources {
  version: string;
  sources: Source[];
}

/** 점으로 내려간다. 없으면 undefined — 지어내지 않는다. */
function pickPath(value: unknown, path: string | undefined): unknown {
  if (!path) return value;
  let cur: unknown = value;
  for (const key of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

export async function collectOne(
  src: Source,
  opts: { root: string; fetcher?: Fetcher },
): Promise<Gathered> {
  const fetcher = opts.fetcher ?? netFetcher;
  const limit = src.limit ?? 20;
  if (src.kind === 'hand') {
    const from = src.file ?? '';
    try {
      const raw = readFileSync(join(opts.root, from), 'utf8');
      return { id: src.id, kind: src.kind, data: JSON.parse(raw) as unknown, from, why: null };
    } catch (e) {
      return { id: src.id, kind: src.kind, data: null, from, why: String(e) };
    }
  }
  const url = src.url ?? '';
  const res = await fetcher(url);
  if (!res.ok) {
    // 막힌 곳은 막혔다고 말한다. 0 은 아예 닿지 못한 것이다.
    const why =
      res.status === 0
        ? `닿지 못했다 (${res.body.slice(0, 120)})`
        : `${res.status} 로 돌아왔다`;
    return { id: src.id, kind: src.kind, data: null, from: url, why };
  }
  if (src.kind === 'feed') {
    const items = parseFeed(res.body, limit);
    return {
      id: src.id,
      kind: src.kind,
      data: items.length > 0 ? { items } : null,
      from: url,
      why: items.length > 0 ? null : '읽을 줄기가 없다',
    };
  }
  try {
    const picked = pickPath(JSON.parse(res.body) as unknown, src.pick);
    if (picked === undefined) {
      return { id: src.id, kind: src.kind, data: null, from: url, why: `${src.pick} 가 없다` };
    }
    const data = Array.isArray(picked) ? picked.slice(0, limit) : picked;
    return { id: src.id, kind: src.kind, data, from: url, why: null };
  } catch (e) {
    return { id: src.id, kind: src.kind, data: null, from: url, why: `글이 아니다: ${String(e)}` };
  }
}

export async function collect(
  sources: readonly Source[],
  opts: { root: string; fetcher?: Fetcher },
): Promise<Gathered[]> {
  const out: Gathered[] = [];
  // 한 군데씩 차례로. 한꺼번에 던지면 차례가 흔들린다(원칙 2).
  for (const s of sources) out.push(await collectOne(s, opts));
  return out;
}

/** 화면이 바로 쓰는 모양: id -> 자료. 못 가져온 곳은 아예 들어가지 않는다. */
export function asData(gathered: readonly Gathered[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const g of gathered) if (g.data !== null) out[g.id] = g.data;
  return out;
}
