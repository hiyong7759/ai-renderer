/**
 * 관문 2의 나머지 절반 — **의미 있게 그리는가** (DECISIONS 12장 2번, 24-39).
 *
 * "의미" 를 취향으로 재지 않는다. 사람이 화면에서 **뜻을 읽을 수 있는가** 를
 * 기계로 셀 수 있는 넷으로만 잰다. 앞의 셋은 문턱(하나라도 어기면 미달, 원칙 13),
 * 넷째는 진단(문턱 없음 — 얼마를 넘어야 하는지 근거가 아직 없다).
 *
 *   ① 이름   묶음마다 사람이 읽을 글(머리글·윗글·주글)이 하나는 있다. 숫자만 있는 글은 이름이 아니다
 *   ② 막대   그려진 막대가 있는 줄에는 값 글자가 같이 있다(정확한 값 읽기, 원칙 13 문턱)
 *   ③ 헛글   뜻 없는 글자가 화면에 없다 — true/false/null/undefined/NaN, 식별자 값
 *   ④ 드러남 자료의 읽을 거리(식별자·참거짓 뺀 잎) 가운데 글자로 걸린 비율 — 진단
 *
 * 모델을 부르지 않는다. 저장된 구성안(씨앗 자·포털)을 그대로 번역해 HTML 을 본다.
 */
import type { Expression } from '@genesis/core';

export interface MeaningRow {
  key: string;
  act: string;
  named: boolean;
  bars: number;
  bars_with_value: number;
  junk: string[];
  /** 숫자만 든 글자 조각 수 — 무엇의 숫자인지 말하는 글이 없다 */
  bare: number;
  /** 막대가 보는 경로와 곁 값의 경로가 다른 막대 수 — "막대와 숫자가 다른 말" */
  bars_mismatch: string[];
  readable: number;
  shown: number;
}

const JUNK = new Set(['true', 'false', 'null', 'undefined', 'NaN']);

/** 식별자 경로: 마지막 이름이 id 이거나 _id 로 끝난다. */
export function isIdPath(p: string): boolean {
  const last = p.replace(/\[\]/g, '').split('.').pop() ?? '';
  return last === 'id' || last.endsWith('_id');
}

function readAll(data: unknown, path: string): unknown[] {
  const parts = path.split('.');
  let cur: unknown[] = [data];
  for (const raw of parts) {
    const arr = raw.endsWith('[]');
    const key = arr ? raw.slice(0, -2) : raw;
    const next: unknown[] = [];
    for (const c of cur) {
      if (c === null || typeof c !== 'object') continue;
      const v = key === '' ? c : (c as Record<string, unknown>)[key];
      if (arr) {
        if (Array.isArray(v)) next.push(...v);
      } else if (v !== undefined) next.push(v);
    }
    cur = next;
  }
  return cur;
}

/** 태그 사이 글자들. 속성·스타일은 보지 않는다. */
function texts(html: string): string[] {
  const body = html.includes('<body') ? html.slice(html.indexOf('<body')) : html;
  return [...body.replace(/<style[\s\S]*?<\/style>/g, '').matchAll(/>([^<]+)</g)]
    .map((m) => m[1]!.trim())
    .filter((s) => s !== '');
}

/**
 * 묶음 하나의 HTML 을 잰다. `html` 은 그 묶음만의 조각이어야 한다.
 * 포털이 붙이는 묶음 제목(`<h2 class="rw-head">`)은 모델이 낸 것이 아니므로 이름으로 치지 않는다.
 */
export function measureMeaning(
  key: string,
  html: string,
  expression: Expression,
  data: unknown,
  readablePaths: readonly string[],
): MeaningRow {
  // ① 이름: data-id 가 붙은(구성안에서 온) 머리글·윗글·주글 가운데 글자가 든 것
  const named = [...html.matchAll(/class="rw-(?:name|head|over)[^"]*"[^>]*data-id="[^"]*"[^>]*>([^<]*)</g)]
    .map((m) => m[1]!.trim())
    // 숫자 하나("4", "260만")는 이름이 아니다. 날짜·시각처럼 읽히는 글은 이름이 된다.
    .some((t) => t !== '' && !/^[-+]?[\d.,]+\s*[\p{L}%]?$/u.test(t));

  // ② 막대: 끝을 모르는 기다림(waiting)은 양을 말하지 않으므로 빼고 센다.
  //    줄(rw-line) 단위로 끊어, 막대가 있는 줄에 값 글자가 있는지 본다.
  const lines = html.split(/(?=<div class="rw-line)/);
  let bars = 0;
  let withValue = 0;
  for (const seg of lines) {
    const n = [...seg.matchAll(/class="rw-meter(?![^"]*waiting)[^"]*"/g)].length;
    if (n === 0) continue;
    bars += n;
    if (/class="rw-value[^"]*"[^>]*>[^<]*\d/.test(seg)) withValue += n;
  }

  // ⑤ 이름 없는 숫자: 숫자만 든 **글자 조각**을 센다(5차 검증 — 줄 단위로는 "0 … 0.8" 을 놓쳤다).
  //    개수알림(rw-count)은 이름 곁의 알약이라 숫자 하나가 그 뜻이므로 뺀다.
  //    번역기가 숫자에 자료 이름을 먼저 붙이므로, 이 칸은 "번역기가 아직 안 고장 났다" 를 재는 그물이다.
  const isNum = (s: string): boolean => /^[-+]?[\d.,]+\s*[\p{L}%]?$/u.test(s);
  const bare = [...html.matchAll(/class="rw-(?!count)[a-z]+[^"]*"[^>]*>([^<]+)</g)]
    .map((m) => m[1]!.trim())
    .filter((s) => s !== '' && isNum(s)).length;

  // ③ 헛글
  const ids = new Set<string>();
  const idPaths = expression.bind.map((b) => b.path).filter(isIdPath);
  for (const p of idPaths) for (const v of readAll(data, p)) if (typeof v === 'string') ids.add(v);
  const junk = texts(html).filter((t) => JUNK.has(t) || ids.has(t));

  // ④ 드러남 — **화면에 실제로 글이 선** 읽을 거리의 수. 걸어만 두고 안 그려진 것은 세지 않는다.
  // 묶음의 이름은 묶음(section) 바로 안의 머리글(h3)로 선다 — 그 머리글은 data-id 를 따로 갖지 않으므로 묶음 쪽 id 로 센다.
  const drawnIds = new Set([
    ...[...html.matchAll(/data-id="([^"]+)"[^>]*>([^<]+)</g)].filter((m) => m[2]!.trim() !== '').map((m) => m[1]!),
    ...[...html.matchAll(/data-id="([^"]+)"[^>]*><h3 class="rw-head">([^<]+)</g)]
      .filter((m) => m[2]!.trim() !== '')
      .map((m) => m[1]!),
  ]);
  const shownPaths = new Set(
    expression.bind.filter((b) => b.channel === 'text' && drawnIds.has(b.primitive_id)).map((b) => b.path),
  );
  const shown = readablePaths.filter((p) => shownPaths.has(p)).length;

  // ⑥ 막대와 곁 값이 같은 것을 말하나 — 막대가 보는 경로(채움, 없으면 길)와 같은 묶음의 값 경로를 견준다.
  //    발현 때 엔진(repairMeter)이 맞추지만, 자는 그 엔진이 고장 나도 알아야 한다(4차 검증).
  const base = (p: string): string => p.replace(/\[\]/g, '');

  const sized = (id: string): string | undefined =>
    expression.bind.find((b) => b.primitive_id === id && b.channel !== 'text')?.path;
  const mismatch: string[] = [];
  for (const f of expression.form) {
    if (f.slot !== 'track') continue;
    const fill = expression.form.find((k) => k.parent === f.id && k.slot === 'fill' && sized(k.id));
    const barPath = fill ? sized(fill.id) : sized(f.id);
    if (!barPath || !drawnIds.has(f.id) && !html.includes(`data-id="${f.id}"`)) continue;
    const values = expression.form
      .filter((k) => k.slot === 'value' && (k.parent === f.parent || k.parent === f.id))
      .flatMap((k) => expression.bind.filter((b) => b.primitive_id === k.id && b.channel === 'text').map((b) => b.path));
    if (values.length > 0 && !values.some((v) => base(v) === base(barPath))) mismatch.push(`${f.id}: 막대 ${barPath} / 값 ${values.join(',')}`);
  }

  return {
    key, act: expression.act, named, bars, bars_with_value: withValue, junk, bare, bars_mismatch: mismatch,
    readable: readablePaths.length, shown,
  };
}

/** 자료의 읽을 거리: 걸 수 있는 잎 가운데 식별자·참거짓을 뺀 것. */
export function readableOf(binds: readonly string[], data: unknown): string[] {
  return binds.filter((p) => {
    if (isIdPath(p)) return false;
    const vs = readAll(data, p);
    return vs.length > 0 && !vs.every((v) => typeof v === 'boolean');
  });
}
