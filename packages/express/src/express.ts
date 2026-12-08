import {
  canonical,
  sha256,
  validateExpression,
  type Expression,
  type GenesisConfig,
  type ValidationIssue,
} from '@genesis/core';
import { buildSystemPrompt, buildUserMessage, type ExpressRequest, type ParentForm } from './prompt.js';
import type { ModelCaller } from './client.js';
import type { DataShape } from './shape.js';

export interface Attempt {
  kind: 'model' | 'retry';
  raw: unknown;
  issues: ValidationIssue[];
  error?: string;
  usage: { input_tokens: number; output_tokens: number } | null;
  /** 엔진이 이 출력을 손본 내역. **말없이 고치지 않는다**(원칙 3, 24-36). */
  repairs?: string[];
}

export type ExpressSource = 'model' | 'retry' | 'fallback_parent' | 'none';

export interface ExpressOutcome {
  ok: boolean;
  expression: Expression | null;
  source: ExpressSource;
  attempts: Attempt[];
  /** 족보에 남길 환경 원인 */
  model_id: string;
  prompt_version: string;
  ideal_version: string;
  element_version: string;
  fallback: 'parent_form' | null;
  /** 엔진이 손본 내역. 비어 있으면 모델 출력 그대로다. */
  repairs: string[];
}

function maxPrimitives(cfg: GenesisConfig): number {
  const form = (cfg.expressionSchema['properties'] as Record<string, any> | undefined)?.['form'];
  return typeof form?.maxItems === 'number' ? form.maxItems : 24;
}

function issueText(issues: ValidationIssue[]): string {
  return issues.map((i) => `- [${i.code}] ${i.message}`).join('\n');
}

/** `parent: ""` 는 "부모 없음" 의 다른 표기다. 지우고 그 사실을 남긴다(원칙 3). */
function tidyParents(raw: unknown): { raw: unknown; notes: string[] } {
  if (typeof raw !== 'object' || raw === null) return { raw, notes: [] };
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.form)) return { raw, notes: [] };
  const fixed: string[] = [];
  const form = r.form.map((f) => {
    if (typeof f !== 'object' || f === null) return f;
    const item = f as Record<string, unknown>;
    if (item.parent !== '') return f;
    fixed.push(String(item.id));
    const { parent: _drop, ...rest } = item;
    void _drop;
    return rest;
  });
  if (fixed.length === 0) return { raw, notes: [] };
  return { raw: { ...r, form }, notes: [`빈 부모 표기를 지웠다: ${fixed.join(', ')}`] };
}

/** 식별자 경로에 건 글자 줄을 뺀다. 뺀 사실을 남긴다(원칙 3). */
function dropIdText(e: Expression): { expression: Expression; notes: string[] } {
  const gone = e.bind.filter((b) => b.channel === 'text' && isIdPath(b.path));
  if (gone.length === 0) return { expression: e, notes: [] };
  return {
    expression: { ...e, bind: e.bind.filter((b) => !gone.includes(b)) },
    notes: [`식별자 글자를 걷어냈다: ${gone.map((b) => `${b.primitive_id}<-${b.path}`).join(', ')}`],
  };
}

/**
 * **빠뜨린 관계·손 동작을 엔진이 물려준다**(24-37). 되돌리지 않는다.
 *
 * 전에는 되돌려 다시 불렀다(`droppedIssues`). 그런데 CLAUDE.md 작업 방식이 바로 이것을 말한다 —
 * "흔들림이 보이면 프롬프트를 더 조이기 전에 상속·엔진 쪽에서 흡수할 수 있는지 먼저 본다."
 * 조각 id 가 그대로 남아 있으면 부모의 관계·동작을 옮겨 적는 것은 **규칙이지 판단이 아니다.**
 * 모델을 다시 부를 까닭이 없다. 옮긴 것은 `repairs` 에 남긴다(원칙 3).
 */
function carryOver(
  req: ExpressRequest,
  child: Expression,
): { expression: Expression; notes: string[] } {
  if (req.parents.length === 0) return { expression: child, notes: [] };
  const ids = new Set(child.form.map((f) => f.id));
  const rels = [...(child.relations ?? [])];
  const acts = [...(child.interactions ?? [])];
  const notes: string[] = [];
  for (const parent of req.parents) {
    const v = validateParentSpec(parent);
    if (!v) continue;
    for (const r of v.relations ?? []) {
      if (!ids.has(r.from) || !ids.has(r.to)) continue;
      if (rels.some((x) => x.kind === r.kind && x.from === r.from && x.to === r.to)) continue;
      rels.push(r);
      notes.push(`관계 ${r.from}-${r.to}(${r.kind}) 를 부모에게서 물려줬다`);
    }
    for (const x of v.interactions ?? []) {
      if (!ids.has(x.primitive_id)) continue;
      if (acts.some((y) => y.primitive_id === x.primitive_id)) continue;
      acts.push(x);
      notes.push(`손 동작 ${x.primitive_id}(${x.gesture}) 를 부모에게서 물려줬다`);
    }
  }
  if (notes.length === 0) return { expression: child, notes };
  return {
    expression: { ...child, relations: rels, ...(acts.length > 0 ? { interactions: acts } : {}) },
    notes,
  };
}

/**
 * **반드시 채울 자리가 비었는지** 본다 (24-28).
 *
 * 기성 부품은 자리마다 "여기는 비면 안 된다" 가 정해져 있다. 메일 줄에 보낸이만 있고
 * 제목이 없으면 그 줄은 쓸모가 없다. 전에는 모델이 bind 를 몇 개 걸든 통과했고,
 * 그래서 그려진 것이 빈약했다. 자리를 지웠거나 비워 두었으면 엔진이 되돌린다(원칙 4).
 */
/**
 * 그 연결이 **정말로 그려질 것을 가져오나** (24-35).
 *
 * 전에는 "bind 가 적혀 있나" 만 봤다. 그래서 한도 없는 숫자를 막대에 걸면
 * **검사는 통과하고 화면에서는 사라지는 길**이 열렸다 — 날씨 카드에 도시 이름만 남았다.
 *
 * 발현은 자료 값을 받지 않는다(원칙 5). 그래서 **구조 요약으로 미리 안다**:
 * 길이는 폭에서 나오므로, 폭이 없는 숫자(min=max 이거나 되풀이가 하나)는 **길이가 없다.**
 */
function willDraw(b: Expression['bind'][number], shape: DataShape): boolean {
  if (b.channel === 'text') return true;
  const n = shape.nodes.find((x) => x.path === b.path);
  if (!n) return false;
  if ((n.count ?? 0) > 1) return true; // 되풀이되는 값들끼리 서로 척도가 된다
  if (typeof n.min === 'number' && typeof n.max === 'number' && n.max > n.min) return true;
  if (n.type === 'boolean') return true; // 참·거짓은 0과 1 그대로
  return false;
}

function emptyMustIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  if (req.parents.length === 0) return [];
  const bound = new Set(
    child.bind.filter((b) => willDraw(b, req.data_shape)).map((b) => b.primitive_id),
  );
  // 한 값을 그 한도에 대어 그리는 막대(24-39): 채움에 숫자 하나, 그 길에 숫자 하나.
  const oneNumber = (id: string): boolean =>
    child.bind.some((b) => {
      if (b.primitive_id !== id || b.channel === 'text') return false;
      const n = req.data_shape.nodes.find((x) => x.path === b.path);
      return n !== undefined && n.type === 'number' && (n.count ?? 1) <= 1;
    });
  for (const f of child.form) {
    if (f.slot !== 'fill' || f.parent === undefined) continue;
    const track = child.form.find((x) => x.id === f.parent && x.slot === 'track');
    if (track && oneNumber(f.id) && oneNumber(track.id)) {
      bound.add(f.id);
      bound.add(track.id);
    }
  }
  const bySlot = new Map<string, { id: string }[]>();
  for (const f of child.form) {
    const list = bySlot.get(f.slot) ?? [];
    list.push(f);
    bySlot.set(f.slot, list);
  }
  for (const parent of req.parents) {
    const v = validateParentSpec(parent);
    if (!v) continue;
    const owed = v.form.filter((f) => f.must === true);
    const empty = owed.filter((f) => {
      // 자리를 통째로 지웠거나, 남겼는데 아무것도 걸지 않았으면 빈 것이다.
      const kin = bySlot.get(f.slot) ?? [];
      if (kin.length === 0) return true;
      return !kin.some((k) => bound.has(k.id));
    });
    if (empty.length > 0) {
      return [
        {
          code: 'empty_must',
          message:
            `반드시 채워야 하는 자리에 **그려질 것이 없다**: ` +
            empty.map((f) => `${f.id}(${f.slot})`).join(', ') +
            `. 글 자리라면 그 자리에 text 결로 경로를 건다. ` +
            `막대 자리(fill·track)라면 경로를 적는 것만으로는 안 된다 — 길이는 폭에서 나오므로 ` +
            `되풀이되는 숫자를 걸거나, 채움에 값 하나·그 길에 한도 하나를 건다. 걸 것이 없으면 그 자리를 쓰지 않는 형태로 바꾼다.`,
        },
      ];
    }
  }
  return [];
}

/**
 * **견줌인데 견줄 것이 하나뿐인** 자식을 걸러낸다 (24-28).
 *
 * 씨앗이 `{from: 줄, to: 줄, kind: compare}` 를 들고 있다는 것은 "그 줄들끼리 견준다"는 뜻이다.
 * 그런데 채움(fill)을 되풀이되지 않는 경로에 걸면 막대가 한 줄에만 차고 나머지는 숫자만 남는다.
 * 그러면 같은 자로 나란히 세운 것이 아니다 — 견줌이 아니다.
 * 프롬프트로 달래는 대신 엔진이 되돌린다(원칙 4).
 */
function flatCompareIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  if (req.parents.length === 0) return [];
  const wantsCompare = req.parents.some((p) => {
    const v = validateParentSpec(p);
    return (v?.relations ?? []).some((r) => r.kind === 'compare' && r.from === r.to);
  });
  if (!wantsCompare) return [];
  const fills = new Set(child.form.filter((f) => f.slot === 'fill').map((f) => f.id));
  if (fills.size === 0) return [];
  const bound = child.bind.filter((b) => fills.has(b.primitive_id));
  if (bound.length === 0) return [];
  // 되풀이되는 경로는 `[]` 를 지나간다. 하나도 없으면 견줄 것이 하나뿐이다.
  if (bound.some((b) => b.path.includes('[]'))) return [];
  return [
    {
      code: 'flat_compare',
      message:
        `견주기로 해놓고 채움을 되풀이되지 않는 경로(${bound
          .map((b) => b.path)
          .join(', ')})에 걸었다. ` +
        `그러면 막대가 한 줄에만 찬다. 되풀이되는 경로(\`[]\` 가 들어간 것)에 건다.`,
    },
  ];
}

/**
 * **글이 조용히 사라지는** 자식을 걸러낸다 (24-34).
 *
 * 자리마다 그리는 것이 다르다. 지금여기·길·채움·구분선은 **글을 그리지 않는다.**
 * 거기에 글을 걸면 자료는 걸렸는데 화면에는 없다 — 모델도 사람도 그걸 모른다.
 * 실제로 메일의 제목이 그렇게 사라졌다. 걸린 것은 **반드시 보여야 한다.**
 */
// 표식(sign)은 "글 아닌 표시" 다(디자인 시스템 Slots). 20px 원에 "법무" 가 찌그러졌다(24-39, 5차 검증).
const TEXTLESS = new Set(['here', 'track', 'fill', 'rule', 'sign']);

/**
 * **참·거짓을 온도에 거는 것**과 **식별자를 글자로 거는 것**을 막는다 (24-36).
 *
 * 온도(`warmth`)는 "주의" 라는 **뜻을 입히는 결**이다. 그런데 참·거짓은 그 자체로
 * 좋고 나쁨이 없다 — 자료만 보고는 `참` 이 다행인지 큰일인지 알 수 없다.
 * 실제로 일정의 `끝남: true` 가 온도에 걸려 **끝난 일이 빨간 오류로 칠해졌다.**
 * 정확히 거꾸로였고, 사람이 화면에서 가장 먼저 보는 흠이었다.
 *
 * 식별자(`id`)는 사람에게 아무 뜻이 없다. 화면에 `e1 e2 e3` 가 찍혔다.
 */
/** 식별자 경로: 마지막 이름이 id 이거나 _id 로 끝난다. 사람에게 뜻이 없다. */
function isIdPath(p: string): boolean {
  const last = p.replace(/\[\]/g, '').split('.').pop() ?? '';
  return /^id$/i.test(last) || /_id$/i.test(last);
}

/**
 * **막대 곁에는 값이 있다**(원칙 13 문턱: 정확한 값 읽기). 길이만 있고 숫자가 없으면
 * 사람은 "얼마" 를 읽을 수 없다 — 열 줄짜리 막대에 숫자가 하나도 없었다(24-39).
 * 같은 줄 = 막대(길)의 형제이거나 길 아래. 경로가 어긋난 것은 엔진이 맞춘다(repairMeter).
 */
function barAloneIssues(child: Expression): ValidationIssue[] {
  const bound = new Set(child.bind.filter((b) => b.channel !== 'text').map((b) => b.primitive_id));
  const valueBound = new Set(
    child.bind.filter((b) => b.channel === 'text').map((b) => b.primitive_id),
  );
  const byId = new Map(child.form.map((f) => [f.id, f]));
  const alone: string[] = [];
  for (const f of child.form) {
    if (f.slot !== 'track' && f.slot !== 'fill') continue;
    // 채움이 걸린 길은 그 채움이 대표한다. 길 아래의 채움은 길의 줄을 본다.
    if (f.slot === 'track' && child.form.some((k) => k.parent === f.id && k.slot === 'fill' && bound.has(k.id)))
      continue;
    if (!bound.has(f.id)) continue;
    const bar = f.slot === 'fill' && f.parent && byId.get(f.parent)?.slot === 'track' ? byId.get(f.parent)! : f;
    const near = child.form.filter(
      (k) => k.slot === 'value' && valueBound.has(k.id) && (k.parent === bar.parent || k.parent === bar.id),
    );
    if (near.length === 0) alone.push(bar.id);
  }
  if (alone.length === 0) return [];
  return [
    {
      code: 'bar_alone',
      message:
        `막대 곁에 값이 없다: ${[...new Set(alone)].join(', ')}. 길이만으로는 "얼마" 를 읽을 수 없다. ` +
        `막대와 같은 묶음 안에 value 자리를 두고 막대와 **같은 경로**를 text 로 건다.`,
    },
  ];
}

/**
 * **되풀이되는 숫자 줄에는 그 줄의 이름이 있다**(24-39). 걸음 수만 89줄 서면 어느 날의 걸음인지 모른다.
 * 되풀이 숫자를 글로 걸었으면, 같은 되풀이(같은 배열) 안의 글 경로도 하나는 글로 건다.
 * 그런 글이 자료에 없으면 묻지 않는다.
 */
function rowUnnamedIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  const typeOf = new Map(req.data_shape.nodes.map((n) => [n.path, n.type]));
  const arr = (p: string): string | null => (p.includes('[]') ? p.slice(0, p.lastIndexOf('[]') + 2) : null);
  const texts = child.bind.filter((b) => b.channel === 'text');
  const lonely = new Set<string>();
  for (const b of texts) {
    const a = arr(b.path);
    if (a === null || typeOf.get(b.path) !== 'number') continue;
    const words = req.binds.filter((p) => p.startsWith(a) && typeOf.get(p) === 'string' && !isIdPath(p));
    if (words.length === 0) continue;
    const named = texts.some((x) => x.path.startsWith(a) && typeOf.get(x.path) === 'string' && !isIdPath(x.path));
    if (!named) lonely.add(`${b.path} (이름 후보: ${words.slice(0, 4).join(', ')})`);
  }
  if (lonely.size === 0) return [];
  return [
    {
      code: 'row_unnamed',
      message:
        `되풀이되는 숫자에 그 줄의 이름이 없다: ${[...lonely].join('; ')}. ` +
        `숫자만 줄줄이 서면 어느 것의 숫자인지 모른다. 같은 줄에 이름 후보 가운데 하나를 text 로 건다.`,
    },
  ];
}

/**
 * **빈 카드는 되돌린다**(24-39). 의미 자의 빈 카드 문턱과 같은 기준을 발현 때도 쓴다 —
 * 자와 엔진이 다른 기준을 쓰면 엔진을 통과한 것이 자에서 떨어진다.
 * 글을 그리는 자리에 걸린 사람이 읽는 경로가 `meaning.min_shown` 보다 적으면(자료가 그만큼 있는데) 어긋난 것이다.
 * 글 하나가 그 부품의 전부인 행위(`meaning.single_text_acts`)는 묻지 않는다.
 */
function thinIssues(cfg: GenesisConfig, req: ExpressRequest, child: Expression): ValidationIssue[] {
  const m = cfg.principles.meaning;
  if (m.single_text_acts.includes(child.act)) return [];
  const typeOf = new Map(req.data_shape.nodes.map((n) => [n.path, n.type]));
  const readable = req.binds.filter(
    (p) => !isIdPath(p) && (typeOf.get(p) === 'string' || typeOf.get(p) === 'number'),
  );
  const need = Math.min(m.min_shown, readable.length);
  const slotOf = new Map(child.form.map((f) => [f.id, f.slot]));
  const drawn = new Set(
    child.bind
      .filter((b) => {
        const s = slotOf.get(b.primitive_id) ?? '';
        return b.channel === 'text' && !TEXTLESS.has(s) && !isIdPath(b.path) && readable.includes(b.path);
      })
      .map((b) => b.path),
  );
  if (drawn.size >= need) return [];
  return [
    {
      code: 'thin',
      message:
        `글로 서는 읽을 거리가 ${drawn.size}개뿐이다(${need}개 이상). 무엇인지 하나와 그것에 대해 하나는 있어야 정보가 된다. ` +
        `다음 가운데서 더 건다: ${readable.filter((p) => !drawn.has(p)).slice(0, 6).join(', ')}.`,
    },
  ];
}

/**
 * **이름은 글이다**(24-39). 머리글·윗글·주글 자리가 있으면 그 가운데 하나는 사람이 읽는
 * 글(식별자 아닌 글자 경로)을 건다. 주글에 "8천" 만 서면 무엇의 8천인지 모른다.
 * 자료에 그런 글이 아예 없으면 묻지 않는다.
 */
function namelessIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  const typeOf = new Map(req.data_shape.nodes.map((n) => [n.path, n.type]));
  const words = req.binds.filter((p) => typeOf.get(p) === 'string' && !isIdPath(p));
  if (words.length === 0) return [];
  const NAMES = new Set(['head', 'over', 'name']);
  const slots = child.form.filter((f) => NAMES.has(f.slot));
  if (slots.length === 0) return [];
  const ok = child.bind.some(
    (b) =>
      b.channel === 'text' &&
      slots.some((s) => s.id === b.primitive_id) &&
      typeOf.get(b.path) === 'string' &&
      !isIdPath(b.path),
  );
  if (ok) return [];
  return [
    {
      code: 'nameless',
      message:
        `이름 자리(${slots.map((s) => `${s.id}(${s.slot})`).join(', ')})에 사람이 읽는 글이 없다. ` +
        `숫자만 서면 무엇의 숫자인지 모른다. 이 가운데 하나에 글 경로를 건다: ${words.slice(0, 6).join(', ')}.`,
    },
  ];
}

function wrongChannelIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  const typeOf = new Map(req.data_shape.nodes.map((n) => [n.path, n.type]));
  const out: ValidationIssue[] = [];
  const hot = child.bind.filter(
    (b) => b.channel === 'warmth' && typeOf.get(b.path) === 'boolean',
  );
  if (hot.length > 0) {
    out.push({
      code: 'wrong_channel',
      message:
        `참·거짓을 온도에 걸었다: ${hot.map((b) => b.path).join(', ')}. ` +
        `온도는 "주의" 라는 뜻을 입히는 결인데 참·거짓은 그 자체로 좋고 나쁨이 없다. ` +
        `끝났다는 것이 빨갛게 칠해진다. 글(text)이나 열림(opening)에 건다.`,
    });
  }
  const ids = child.bind.filter((b) => b.channel === 'text' && isIdPath(b.path));
  if (ids.length > 0) {
    out.push({
      code: 'wrong_channel',
      message:
        `식별자를 글자로 걸었다: ${ids.map((b) => b.path).join(', ')}. ` +
        `사람에게 아무 뜻이 없는 글자가 화면에 찍힌다. 사람이 읽는 경로를 건다.`,
    });
  }
  return out;
}

function textLostIssues(child: Expression): ValidationIssue[] {
  const slotOf = new Map(child.form.map((f) => [f.id, f.slot]));
  const lost = child.bind.filter(
    (b) => b.channel === 'text' && TEXTLESS.has(slotOf.get(b.primitive_id) ?? ''),
  );
  if (lost.length === 0) return [];
  return [
    {
      code: 'text_lost',
      message:
        `글을 그리지 않는 자리에 글을 걸었다: ` +
        lost.map((b) => `${b.primitive_id}(${slotOf.get(b.primitive_id)}) <- ${b.path}`).join(', ') +
        `. 그 글은 화면에 안 나온다. name·note·value·over·tag·head 가운데 하나에 건다.`,
    },
  ];
}

/**
 * **막대 옆 숫자가 그 막대의 값이 아닌** 자식을 걸러낸다 (24-33).
 *
 * 디자인 시스템 Meter 의 규칙: "막대만 두지 않는다. 숫자도 같이 둔다."
 * 그 둘은 **같은 것의 두 표현**이다. 막대는 무게를 재는데 옆 숫자는 남은 날을 적으면,
 * 보는 사람은 그 숫자가 막대의 값인 줄 읽는다. 틀린 눈금을 두는 것과 같다(원칙 13 문턱).
 */
function meterMismatch(child: Expression): { bars: string[]; values: string[] } | null {
  const slotOf = new Map(child.form.map((f) => [f.id, f.slot]));
  const parentOf = new Map(child.form.map((f) => [f.id, f.parent]));
  const pathOf = new Map<string, string>();
  for (const b of child.bind) if (!pathOf.has(b.primitive_id)) pathOf.set(b.primitive_id, b.path);
  // 길/채움이 보는 경로
  const bars: string[] = [];
  // 채움이 걸린 길은 **한도**다(24-39). 막대가 말하는 값은 채움의 경로이므로 길은 빼고 본다.
  const sized = new Set(child.bind.filter((b) => b.channel !== 'text').map((b) => b.primitive_id));
  const limits = new Set(
    child.form
      .filter((f) => f.slot === 'fill' && f.parent !== undefined && sized.has(f.id))
      .map((f) => f.parent!),
  );
  for (const f of child.form) {
    if (f.slot !== 'fill' && f.slot !== 'track') continue;
    if (limits.has(f.id)) continue;
    const own = pathOf.get(f.id);
    const up = f.parent !== undefined && slotOf.get(f.parent) === 'track' ? pathOf.get(f.parent) : undefined;
    const p = own ?? up;
    if (p) bars.push(p);
  }
  if (bars.length === 0) return null;
  const values = child.form
    .filter((f) => f.slot === 'value')
    .map((f) => pathOf.get(f.id))
    .filter((p): p is string => p !== undefined);
  if (values.length === 0) return null;
  // 값 자리 가운데 하나라도 막대와 같은 경로를 보면 된다.
  const base = (p: string): string => p.replace(/\[\]/g, '');
  if (values.some((v) => bars.some((b) => base(v) === base(b)))) return null;
  void parentOf;
  return { bars, values };
}

/**
 * 어긋났으면 **엔진이 고친다. 되돌리지 않는다**(24-33).
 *
 * 처음엔 되돌려 다시 부르게 했는데 모델이 두 번 다 같은 선택을 해서 매번 부모로 떨어졌다.
 * 이건 모델이 모자라서가 아니라 **엔진이 정할 일**이기 때문이다(원칙 4) — 막대 옆 숫자가
 * 막대의 값이어야 한다는 것은 취향이 아니라 규칙이다. 그러니 엔진이 숫자의 경로를
 * 막대에 맞추고, 모델이 고른 쪽은 **보조 글 자리로 옮겨** 버리지 않는다.
 */
function repairMeter(child: Expression): { expression: Expression; note: string | null } {
  const bad = meterMismatch(child);
  if (!bad) return { expression: child, note: null };
  const bar = bad.bars[0]!;
  // 빈 보조 글 자리들. **한 자리에 두 번 걸지 않는다**(24-36).
  const spares = child.form
    .filter((f) => f.slot === 'note' && !child.bind.some((x) => x.primitive_id === f.id))
    .map((f) => f.id);
  const bind: Expression['bind'] = [];
  const form = [...child.form];
  const moved: string[] = [];
  let made: string | null = null;
  let fixedOne = false;
  for (const b of child.bind) {
    const own = child.form.find((f) => f.id === b.primitive_id && f.slot === 'value');
    // **값 자리 하나만 막대에 맞춘다.** 전부 덮으면 같은 숫자가 여러 번 나온다.
    if (!own || b.path === bar || fixedOne) {
      bind.push(b);
      continue;
    }
    fixedOne = true;
    moved.push(b.path);
    bind.push({ ...b, path: bar });
    // 원래 걸려 있던 것은 **버리지 않는다** — 그 줄의 이름(날짜 등)일 수 있다(24-39).
    // 빈 보조 글 자리가 없으면 값 자리 곁에 보조 글 자리를 하나 둔다.
    let spare = spares.shift();
    if (!spare) {
      spare = `${own.id}_note`;
      while (form.some((f) => f.id === spare)) spare += '_';
      form.push({ id: spare, slot: 'note', ...(own.parent === undefined ? {} : { parent: own.parent }) });
      made = spare;
    }
    bind.push({ primitive_id: spare, path: b.path, channel: 'text' });
  }
  return {
    expression: { ...child, form, bind },
    note:
      moved.length === 0
        ? null
        : `막대 옆 숫자를 ${moved.join(', ')} 에서 ${bar} 로 맞췄다. 원래 것은 보조 글로 옮겼다` +
          (made ? ` (보조 글 자리 ${made} 를 새로 두었다)` : ''),
  };
}

/**
 * 환경이 달라졌는데 부모와 완전히 똑같이 낸 자식을 걸러낸다.
 *
 * adapt_axes 가 비어 있지 않다는 것은 엔진이 "이 축들이 이만큼 달라졌다" 고 알려준 것이다.
 * 그런데 구조도 지각도 그대로면 이어받은 것이 아니라 베낀 것이다. 양식 위반과 같은 급으로
 * 다루어 다시 부른다. 모델이 어떤 호출에서는 적응하고 어떤 호출에서는 안 하는 흔들림을
 * 엔진이 결정적으로 흡수한다 (절대원칙 4).
 */
function inertIssues(req: ExpressRequest, child: Expression): ValidationIssue[] {
  if (req.adapt_axes.length === 0 || req.parents.length === 0) return [];
  for (const parent of req.parents) {
    const v = validateParentSpec(parent);
    if (!v) continue;
    const sameCore = coreFingerprint(child) === coreFingerprint(v);
    const samePerception = canonical(child.perception) === canonical(v.perception);
    if (sameCore && samePerception) {
      const moved = req.adapt_axes.map((a) => `${a.axis} ${a.from}→${a.to}`).join(', ');
      return [
        {
          code: 'inert',
          message: `환경이 달라졌는데(${moved}) 부모와 똑같이 냈다. 달라진 축이 드러나도록 지각 값을 바꾼다.`,
        },
      ];
    }
  }
  return [];
}

/** 부모 유전자를 구성안으로 읽는다. 읽히지 않으면 비교하지 않는다. */
function validateParentSpec(parent: ParentForm): Expression | null {
  const spec = (parent.form_spec ?? {}) as Record<string, unknown>;
  const form = spec['form'];
  const perception = spec['perception'];
  if (!Array.isArray(form) || !perception || typeof perception !== 'object') return null;
  return {
    act: (spec['act'] as string | undefined) ?? parent.act,
    form: form as Expression['form'],
    perception: perception as Expression['perception'],
    bind: (Array.isArray(spec['bind']) ? spec['bind'] : []) as Expression['bind'],
    // 관계와 동작도 부모에게서 온다. 빠져 있으면 물려줄 수가 없다 (24-24).
    relations: (Array.isArray(spec['relations']) ? spec['relations'] : []) as Expression['relations'],
    interactions: (Array.isArray(spec['interactions'])
      ? spec['interactions']
      : []) as Expression['interactions'],
    genes_used: [],
  };
}

/** 부모 유전자 그대로 발현 (변이 없음). SPEC 4.3 */
/**
 * 모델이 두 번 다 틀리면 부모 형태를 그대로 쓴다. 그런데 **씨앗에는 bind 가 없다**(원칙 5).
 * 그대로 두면 데이터가 하나도 안 걸린 빈 껍데기가 그려진다.
 * 그래서 엔진이 자리에 맞는 경로를 **정해진 규칙으로** 건다 — 모델을 다시 부르지 않는다(원칙 4).
 *
 * 자리마다 받는 결이 정해져 있다: 글 자리는 글, 값 자리는 숫자, 채움은 양.
 * 고르는 순서는 주어진 경로 차례 그대로다. 같은 입력이면 늘 같은 결과다(원칙 2).
 */
function bindBySlot(
  form: { id: string; slot?: string; must?: boolean }[],
  shape: DataShape,
  binds: readonly string[],
): { primitive_id: string; path: string; channel: string }[] {
  const typeOf = new Map(shape.nodes.map((n) => [n.path, n.type]));
  // 식별자는 사람에게 뜻이 없다. 엔진이 고를 때도 걸지 않는다(24-39).
  const pool = (want: 'string' | 'number'): string[] =>
    binds.filter((b) => typeOf.get(b) === want && !isIdPath(b));
  const texts = pool('string');
  const nums = pool('number');
  const taken = new Set<string>();
  const next = (xs: string[]): string | undefined => xs.find((x) => !taken.has(x));
  // 막대(채움·길)를 먼저 건다. 값 자리는 **막대와 같은 경로**를 건다 — 다른 숫자를 걸면 막대와 값이
  // 다른 말을 한다(24-39). 그다음 반드시 채울 자리, 나머지 글 자리.
  const rank = (f: { slot?: string; must?: boolean }): number =>
    f.slot === 'fill' || f.slot === 'track' ? 0 : f.slot === 'value' ? 1 : f.must ? 2 : 3;
  const order = [...form].sort((a, b) => rank(a) - rank(b));
  let barPath: string | undefined;
  const out: { primitive_id: string; path: string; channel: string }[] = [];
  for (const f of order) {
    const slot = f.slot ?? '';
    let path: string | undefined;
    let channel = 'text';
    if (slot === 'name' || slot === 'note' || slot === 'over' || slot === 'head') {
      path = next(texts) ?? next(nums);
    } else if (slot === 'value' && barPath !== undefined) {
      path = barPath;
      channel = 'text';
    } else if (slot === 'value' || slot === 'tag' || slot === 'count') {
      path = next(nums) ?? next(texts);
    } else if (slot === 'fill' || slot === 'track') {
      // 곁에 값 자리가 없는 막대에는 양을 걸지 않는다 — 숫자 없는 길이가 된다(24-39).
      // 끝을 모르는 기다림(wait.pulse)은 그대로 오가는 길로 남는다.
      if (!form.some((x) => x.slot === 'value')) continue;
      // 채움이 있으면 길에는 걸지 않는다 — 막대 하나에 경로 하나.
      if (slot === 'track' && form.some((x) => x.slot === 'fill')) continue;
      path = barPath ?? next(nums);
      barPath = path;
      channel = 'size';
    }
    if (!path) continue;
    taken.add(path);
    out.push({ primitive_id: f.id, path, channel });
  }
  return out;
}

function parentFallback(parent: ParentForm, req: ExpressRequest): unknown {
  const spec = (parent.form_spec ?? {}) as Record<string, unknown>;
  const form = Array.isArray(spec['form'])
    ? (spec['form'] as { id: string; slot?: string; must?: boolean }[])
    : [];
  const had = Array.isArray(spec['bind']) ? (spec['bind'] as unknown[]) : [];
  const bind = had.length > 0 ? had : bindBySlot(form, req.data_shape, req.binds);
  return { ...spec, act: spec['act'] ?? parent.act, bind, genes_used: [parent.gene_id] };
}

export async function express(
  cfg: GenesisConfig,
  caller: ModelCaller,
  req: ExpressRequest,
): Promise<ExpressOutcome> {
  const ctx = { elements: cfg.elements, binds: req.binds, maxPrimitives: maxPrimitives(cfg) };
  const system = buildSystemPrompt(cfg);
  const base = buildUserMessage(req);
  const attempts: Attempt[] = [];
  const retries = cfg.principles.model.max_retries;

  for (let i = 0; i <= retries; i++) {
    const kind = i === 0 ? 'model' : 'retry';
    const content =
      i === 0
        ? base
        : `${base}\n\n이전 출력에서 아래가 어긋났다. 같은 조건으로 다시 낸다.\n${issueText(
            attempts[i - 1]!.issues,
          )}`;
    let raw: unknown = null;
    let usage: Attempt['usage'] = null;
    try {
      const res = await caller({ system, messages: [{ role: 'user', content }] });
      raw = res.tool_input;
      usage = res.usage;
      // 출력 길이 한도에 걸려 잘린 출력은 양식 미달로만 보이면 까닭을 모른다. 까닭을 적는다(원칙 3).
      if (res.stop_reason === 'max_tokens') {
        attempts.push({
          kind,
          raw,
          issues: [{ code: 'schema', message: '출력이 길이 한도(max_output_tokens)에 걸려 잘렸다' }],
          usage,
        });
        continue;
      }
    } catch (e) {
      attempts.push({ kind, raw: null, issues: [], error: String(e), usage: null });
      continue;
    }
    // 표기만 어긋난 것은 엔진이 맞춘다: 부모 없음을 빈 글자(parent: "")로 적은 것(24-39).
    const tidy = tidyParents(raw);
    raw = tidy.raw;
    const v0 = validateExpression(raw, ctx);
    // 식별자를 글자로 건 줄은 엔진이 걷어낸다 — 지워도 잃을 뜻이 없다(24-39).
    // 되돌리면 모델이 그걸 고치다 딴 데서 어긋나는 일이 잦았다(일정·메일이 세 번 다 실패).
    const ided = v0.ok ? dropIdText(v0.value) : { expression: null, notes: [] as string[] };
    const v = v0.ok ? { ...v0, value: ided.expression! } : v0;
    const issues = v.ok
        ? [
            ...inertIssues(req, v.value),
            ...emptyMustIssues(req, v.value),
            ...flatCompareIssues(req, v.value),
            ...textLostIssues(v.value),
            ...wrongChannelIssues(req, v.value),
            ...barAloneIssues(v.value),
            ...namelessIssues(req, v.value),
            ...rowUnnamedIssues(req, v.value),
            ...thinIssues(cfg, req, v.value),
          ]
        : v.issues;
    attempts.push({ kind, raw, issues, usage });
    if (v.ok && issues.length === 0) {
      // 엔진이 마지막으로 손본다. 모델을 다시 부르지 않는다 — 규칙이지 취향이 아니다.
      // **고친 사실은 반드시 남긴다**(원칙 3: 원인 없는 생성 경로를 만들지 않는다).
      const carried = carryOver(req, v.value);
      const fixed = repairMeter(carried.expression);
      const repairs = [
        ...tidy.notes,
        ...ided.notes,
        ...carried.notes,
        ...(fixed.note === null ? [] : [fixed.note]),
      ];
      if (repairs.length > 0) attempts[attempts.length - 1]!.repairs = repairs;
      return {
        ok: true,
        expression: fixed.expression,
        source: kind,
        attempts,
        ...versions(cfg),
        fallback: null,
        repairs,
      };
    }
  }

  for (const parent of req.parents) {
    const v = validateExpression(parentFallback(parent, req), ctx);
    if (v.ok) {
      return {
        ok: true,
        expression: v.value,
        source: 'fallback_parent',
        attempts,
        ...versions(cfg),
        fallback: 'parent_form',
        repairs: ['모델이 두 번 다 어긋나 부모 형태를 쓰고 엔진이 자리에 맞는 경로를 걸었다'],
      };
    }
  }

  return {
    ok: false,
    expression: null,
    source: 'none',
    attempts,
    ...versions(cfg),
    fallback: null,
    repairs: [],
  };
}

function versions(cfg: GenesisConfig) {
  return {
    model_id: cfg.principles.model.expression_model,
    prompt_version: cfg.principles.model.prompt_version,
    ideal_version: cfg.ideal.version,
    element_version: cfg.elements.version,
  };
}

/**
 * 핵심 구조 지문: 행위 + 프리미티브 중첩 구조 + 데이터 연결 + 인터랙션 종류.
 * id 이름, 지각 값, why 같은 표면 차이는 빼고 같은 뼈대인지만 본다.
 *
 * 데이터 연결을 "어느 종류의 형태에 / 어느 결로 / 어느 경로를" 로 적는다.
 * - 붙는 자리를 넣는다: 같은 경로라도 영역에 붙이는 것과 덩어리에 붙이는 것은 다른 구성안이다.
 *   id 이름(a, heap)은 모델이 임의로 짓는 것이라 쓰지 않고 그 항목의 프리미티브 종류를 쓴다.
 * - 중복은 센다고 달라질 것이 없으므로 걷어낸다: 같은 연결을 두 번 적었는지는 구조의 차이가 아니다.
 */
export interface FingerprintParts {
  act: string;
  tree: unknown[];
  binds: string[];
  interactions: string[];
}

/** bind 가 붙은 항목의 프리미티브 종류. 없는 id 를 가리키면 '?'. */
function targetPrimitive(expr: Expression, primitiveId: string): string {
  return expr.form.find((f) => f.id === primitiveId)?.slot ?? '?';
}

/** 데이터 연결의 지문 조각. 중복을 걷어내고 정해진 순서로 둔다. */
export function bindKeys(expr: Expression): string[] {
  return [
    ...new Set(expr.bind.map((b) => `${targetPrimitive(expr, b.primitive_id)}:${b.channel}:${b.path}`)),
  ].sort();
}

/** 결을 뺀 경로만. 중복을 걷어낸다. */
export function bindPathKeys(expr: Expression): string[] {
  return [...new Set(expr.bind.map((b) => b.path))].sort();
}

export function fingerprintParts(expr: Expression): FingerprintParts {
  const children = (parent: string | undefined): unknown[] =>
    expr.form
      .filter((f) => f.parent === parent || (parent === undefined && f.parent === undefined))
      .map((f) => ({ p: f.slot, c: children(f.id) }))
      .map((n) => canonical(n))
      .sort()
      .map((s) => JSON.parse(s) as unknown);

  return {
    act: expr.act,
    tree: children(undefined),
    binds: bindKeys(expr),
    interactions: [...new Set((expr.interactions ?? []).map((i) => `${i.gesture}:${i.effect.kind}`))].sort(),
  };
}

export function coreFingerprint(expr: Expression): string {
  return sha256(canonical(fingerprintParts(expr))).slice(0, 16);
}

/** 성분별 지문. 일치율이 어느 성분에서 깨지는지 가른다. */
export function partFingerprints(expr: Expression): Record<string, string> {
  const p = fingerprintParts(expr);
  const h = (v: unknown) => sha256(canonical(v)).slice(0, 16);
  return {
    act: h(p.act),
    tree: h(p.tree),
    binds: h(p.binds),
    interactions: h(p.interactions),
    // 데이터 경로만 (붙는 자리와 결은 뺀다)
    bind_paths: h(bindPathKeys(expr)),
    // 쓰인 그리기 단위의 모둠 (중첩 구조는 뺀다). 같은 단위를 몇 개 썼는지도 센다.
    slot_bag: h([...expr.form.map((f) => f.slot)].sort()),
    // 항목 수
    form_size: h(expr.form.length),
  };
}
