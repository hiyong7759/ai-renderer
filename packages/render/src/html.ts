/**
 * 구성안 -> 디자인 시스템의 세계 안 부품 (SPEC 6, DECISIONS 24-23·24-26·24-27).
 *
 * 모델은 행위·형태·지각 단위로만 말한다. 카드·버튼 같은 말을 받지도 내지도 않는다(원칙 9).
 * 그 말을 **디자인 시스템의 부품**(`.rw-*`)으로 옮기는 것이 여기 하는 일이다.
 *
 * **수치를 짓지 않는다.** 색·간격·글자·반경·크기는 전부 `config/design/tokens.json` 에서 오고
 * 생김새는 `config/design/bundle.css` 에서 온다. 둘 다 디자인 시스템에서 내려받은 사본이다.
 * 같은 구성안이면 늘 같은 문자열이 나온다. AI 는 이 파일에 관여하지 않는다(원칙 8).
 */
import type { Expression, RenderConfig } from '@genesis/core';
import { labelAt, levelAt, repeatCount, resolveBinds, type Bound } from './bind.js';
import type { DataShapeLike } from './shape-types.js';
import { tokensCss, type DesignTokens } from './tokens.js';
import type { RenderEntity, View } from './types.js';

/** 디자인 시스템 사본. 번역기는 이것만 보고 생김새를 정한다. */
export interface Design {
  tokens: unknown;
  bundleCss: string;
}

export interface RenderContext {
  cfg: RenderConfig;
  /** 디자인 시스템 사본. 없으면 부품 CSS 없이 뼈대만 나온다. */
  design?: Design;
  data?: unknown;
  shape?: DataShapeLike;
  /**
   * 개체 하나 안에서 **한 번만** 그려도 되는 자리를 센다.
   * 지금여기가 그렇다 — 여럿 중 지금 것을 가리키는 표시인데 줄마다 서면 아무것도
   * 가리키지 못한다. 개체마다 비워서 시작하므로 늘 **첫 줄**이 갖는다(원칙 2).
   */
  once?: Set<string>;
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const n3 = (n: number): string => String(Math.round(n * 1000) / 1000);

type FormItem = Expression['form'][number];

function childrenOf(expr: Expression, parent: string | undefined): FormItem[] {
  // 고정 순서: id 사전순. 입력 순서가 달라도 같은 HTML 이 나온다.
  return expr.form
    .filter((f) => (parent === undefined ? f.parent === undefined : f.parent === parent))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * 그 안의 조각들을 무엇으로 묶을지 (디자인 시스템 Row·List·Compare).
 * **한 줄**: 형제가 서로 다른 자리(anchor)를 쓰면 한 줄에서 양끝으로 갈라선 것이다.
 * 그 밖에는 모델이 낸 관계가 정한다. 여럿이면 정해진 차례로 하나를 고른다(원칙 2).
 */
function axisOf(
  expr: Expression,
  parent: string | undefined,
  cfg: RenderConfig,
  bounds: Map<string, Bound[]>,
  parentTimes: number,
): string {
  const kids = childrenOf(expr, parent);
  // 한 줄은 적을 때만 읽힌다. **조각 수가 아니라 실제로 그려지는 수**로 센다 —
  // 조각 하나가 열 번 되풀이되면 한 줄에 열 개가 들어가 가로로 터진다.
  const drawn = kids.reduce((n, f) => {
    const own = repeatCount(bounds.get(f.id));
    return n + (parentTimes > 1 && own === parentTimes ? 1 : own);
  }, 0);
  if (
    drawn <= cfg.limits.row_items &&
    new Set(kids.map((f) => f.anchor).filter(Boolean)).size >= 2
  )
    return 'row';
  const ids = new Set(kids.map((f) => f.id));
  const kinds = new Set(
    (expr.relations ?? []).filter((r) => ids.has(r.from) && ids.has(r.to)).map((r) => r.kind),
  );
  if (kinds.has('cause')) return 'cause';
  if (kinds.has('order')) return 'order';
  if (kinds.has('compare')) return 'compare';
  return 'none';
}

/** 온도 -> 디자인 시스템의 색 갈래 이름. 문턱값은 설정에서 읽는다(원칙 11). */
function toneOf(bounds: readonly Bound[] | undefined, i: number, cfg: RenderConfig): string {
  const w = levelAt(bounds, 'warmth', i);
  if (w === null) return '';
  if (w >= cfg.tone.caution_above) return ' caution';
  if (w <= cfg.tone.quiet_below) return ' quiet';
  return '';
}

/**
 * 지각 값(0~1) -> 사다리 칸 번호 (디자인 시스템 Scale).
 *
 * **값이 아니라 칸을 준다.** 수치(글자 크기·여백)는 디자인 시스템만 정한다.
 * 사람이 "크게"·"좀 띄워" 라고 하면 엔진이 지각 값을 움직이고, 그 값이 여기서 칸이 된다.
 * 이것이 없으면 말이 화면에 닿지 않는다 — 실제로 안 닿고 있었다(24-33).
 */
function rung(v: number | undefined, steps: number): number {
  const mid = Math.floor(steps / 2);
  if (v === undefined) return mid;
  return Math.max(0, Math.min(steps - 1, Math.round(v * (steps - 1))));
}

/** 줄·묶음에 실을 사다리 칸. 기본 칸이면 아예 적지 않는다 — 기본은 CSS 가 안다. */
function rungAttrs(p: Expression['perception'] | undefined, cfg: RenderConfig): string {
  const sz = cfg.ladder.size_steps;
  const de = cfg.ladder.density_steps;
  const out: string[] = [];
  const s = rung(p?.size, sz);
  const d = rung(p?.density, de);
  if (s !== Math.floor(sz / 2)) out.push(` data-size="${s}"`);
  if (d !== Math.floor(de / 2)) out.push(` data-density="${d}"`);
  return out.join('');
}

/** 조각 하나가 내는 CSS 변수. 값은 전부 자료와 토큰에서 온다. */
function itemVars(item: FormItem, mine: readonly Bound[] | undefined, i: number, cfg: RenderConfig): string {
  const out: string[] = [];
  const shapeToken = item.shape ? cfg.shape[item.shape] : undefined;
  if (shapeToken) out.push(`--radius:${shapeToken.endsWith('px') ? shapeToken : `var(--${shapeToken})`}`);
  // 채움은 **길과 채움 자리에만** 싣는다. `--fill` 은 물려받는 성질이라
  // 묶음에 실으면 그 안의 막대가 제 값도 없이 엉뚱하게 찬다(24-32).
  if (item.slot === 'track' || item.slot === 'fill') {
    const fill = levelAt(mine, 'size', i) ?? levelAt(mine, 'density', i) ?? levelAt(mine, 'opening', i);
    if (fill !== null) out.push(`--fill:${n3(fill)}`);
  }
  return out.join(';');
}

function renderItems(
  expr: Expression,
  parent: string | undefined,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  parentTimes = 1,
  parentIndex = 0,
): string {
  const cfg = ctx.cfg;
  const kids = childrenOf(expr, parent);
  if (kids.length === 0) return '';
  // 묶음(바탕·테두리)과 구분선은 블록이고, 나머지는 **줄의 자리**다.
  const isBlock = (f: FormItem): boolean =>
    f.slot === 'ground' || f.slot === 'edge' || f.slot === 'rule';
  const blocks = kids.filter(isBlock);
  // **줄의 자리는 서로를 품지 않는다.** 자리 아래에 둔 자리(길 아래 이름, 딱지 아래 주글,
  // 머리글 아래 값)는 그 자리와 **같은 줄**에 나란히 선다. 길은 채움만 품고, 쥘자리는 제 글을 품는다.
  // 전에는 길·딱지 아래의 글이 화면에서 통째로 사라졌다(24-39).
  const lift = (f: FormItem): FormItem[] =>
    f.slot === 'grip'
      ? [f]
      : [f, ...childrenOf(expr, f.id).filter((k) => k.slot !== 'fill' && !isBlock(k)).flatMap(lift)];
  const leaves = kids.filter((f) => !isBlock(f)).flatMap(lift);

  const parts: string[] = [];
  if (leaves.length > 0)
    parts.push(renderLines(expr, sortByOrder(expr, leaves), ctx, bounds, depth, parentTimes, parentIndex));
  for (const b of blocks)
    parts.push(renderItem(expr, b, ctx, bounds, depth, parentTimes, parentIndex));
  const inner = parts.join('');
  if (!inner) return '';
  // 잎만 있으면 줄 자체가 이미 가로 배치다. 축 통을 또 씌우지 않는다.
  if (blocks.length === 0) return inner;
  const axis = axisOf(expr, parent, cfg, bounds, parentTimes);
  return `<div class="${cfg.axis[axis] ?? cfg.axis['none']}">${inner}</div>`;
}

/**
 * 줄 안의 차례는 **관계가 정한다** (디자인 시스템 Row: "자리가 줄 안의 차례를 정한다").
 * `order`·`cause` 로 a→b 가 있으면 a 가 앞이다. 관계가 없으면 id 사전순 — 같은 입력에
 * 같은 차례가 나와야 한다(원칙 2). 고리가 생기면 사전순으로 떨어진다.
 */
function sortByOrder(expr: Expression, leaves: FormItem[]): FormItem[] {
  const ids = new Set(leaves.map((f) => f.id));
  const before = new Map<string, Set<string>>();
  for (const r of expr.relations ?? []) {
    if ((r.kind !== 'order' && r.kind !== 'cause') || r.from === r.to) continue;
    if (!ids.has(r.from) || !ids.has(r.to)) continue;
    const set = before.get(r.to) ?? new Set<string>();
    set.add(r.from);
    before.set(r.to, set);
  }
  if (before.size === 0) return leaves;
  const rest = [...leaves].sort((a, b) => a.id.localeCompare(b.id));
  const out: FormItem[] = [];
  const done = new Set<string>();
  while (rest.length > 0) {
    const i = rest.findIndex((f) => [...(before.get(f.id) ?? [])].every((x) => done.has(x)));
    const take = i >= 0 ? i : 0; // 고리면 사전순 첫 번째를 집는다
    const [f] = rest.splice(take, 1);
    out.push(f!);
    done.add(f!.id);
  }
  return out;
}

/**
 * 잎들을 **줄**로 짠다 (디자인 시스템 Slots).
 *
 * 줄은 "이름 + 값" 둘이 아니다. 앞쪽(지금여기·얼굴·표식) / 가운데 글 묶음(윗글·주글·보조글) /
 * 뒤쪽(값·딱지·개수알림·막대·쥘자리)으로 나뉜다. 높이는 **든 줄 수**가 정한다(56/72/88).
 * 되풀이되는 자리가 있으면 되풀이마다 한 줄이 된다 — 그러지 않으면 어느 값이 어느 것의
 * 값인지 읽을 수 없다(24-27).
 */
function renderLines(
  expr: Expression,
  leaves: FormItem[],
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  parentTimes: number,
  parentIndex: number,
): string {
  const cfg = ctx.cfg;
  // **길의 되풀이 수는 그 안의 채움이 정한다.** 길 자체에는 걸린 것이 없어도
  // 채움이 다섯이면 길도 다섯이다. 그러지 않으면 막대가 첫 줄에만 차고 나머지는
  // 숫자만 남아 견줄 것이 없어진다(24-28).
  const own = (f: FormItem): number => {
    const mine = repeatCount(bounds.get(f.id));
    if (f.slot !== 'track' || mine > 1) return mine;
    const kids = childrenOf(expr, f.id).filter((k) => k.slot === 'fill');
    return Math.max(mine, ...kids.map((k) => repeatCount(bounds.get(k.id))));
  };
  const drawn = (f: FormItem): number => {
    const n = own(f);
    return parentTimes > 1 && n === parentTimes ? 1 : n;
  };
  const times = Math.max(1, ...leaves.map(drawn));
  const FRONT = new Set(['here', 'face', 'sign']);
  // 같은 자로 견주려면 세로로 쌓아야 한다. 한 줄에 몰면 견줌이 아니다(디자인 시스템 Compare).
  const ids = new Set(leaves.map((f) => f.id));
  // 자기 자신과의 견줌(a→a)은 견줌이 아니다. 받으면 한 자리씩 다시 짜다 끝없이 되부른다(24-39).
  const vs =
    leaves.length > 1 &&
    (expr.relations ?? []).some(
      (r) => r.kind === 'compare' && r.from !== r.to && ids.has(r.from) && ids.has(r.to),
    );
  if (vs && times === 1) {
    const each = leaves
      .map((f) => renderLines(expr, [f], ctx, bounds, depth, parentTimes, parentIndex))
      .filter(Boolean);
    return each.length > 1 ? `<div class="${cfg.axis['compare']}">${each.join('')}</div>` : each.join('');
  }

  const lines: string[] = [];
  for (let k = 0; k < times; k++) {
    const front: string[] = [];
    const body: string[] = [];
    const back: string[] = [];
    let grab = false;
    // 상태는 **데이터가 정한다**(원칙 4). 줄 하나를 훑으며 두 가지를 본다.
    //   bad  어느 자리든 온도가 주의 문턱을 넘었다
    //   on   지금여기가 이 줄에 섰다
    // (못씀·끌림은 손이 닿는 동안의 상태라 1막에는 켤 자리가 없다. 2막에서 켠다. 24-32)
    let bad = false;
    let on = false;
    for (const f of leaves) {
      const n = own(f);
      const paired = parentTimes > 1 && n === parentTimes;
      const mine = paired ? 1 : n;
      // 되풀이하지 않는 자리는 첫 줄에만 둔다. 모든 줄에 같은 글을 되풀이하지 않는다.
      if (times > 1 && mine === 1 && k > 0) continue;
      // **되풀이되는 묶음 안에서도 마찬가지다**(24-36). 묶음이 네 번 되풀이되면 줄마다
      // 따로 그려지므로 위 조건이 닿지 않는다 — 일정의 윗글이 네 줄에 똑같이 섰다.
      // 개체 안에서 한 번만 그린다. 늘 첫 묶음이 갖는다(원칙 2).
      if (parentTimes > 1 && n === 1 && f.slot !== 'track' && f.slot !== 'fill') {
        const key = `solo:${f.id}`;
        if (ctx.once?.has(key)) continue;
        ctx.once?.add(key);
      }
      const i = paired ? parentIndex : mine > 1 ? k : 0;
      const html = renderLeaf(expr, f, ctx, bounds, depth, i, n);
      if (!html) continue;
      if (f.slot === 'grip' || (expr.interactions ?? []).some((x) => x.primitive_id === f.id))
        grab = true;
      if (toneOf(bounds.get(f.id), i, cfg) === ' caution') bad = true;
      if (f.slot === 'here' && html !== '') on = true;
      if (FRONT.has(f.slot)) front.push(html);
      else if (cfg.stacked.includes(f.slot)) body.push(html);
      else back.push(html);
    }
    if (front.length + body.length + back.length === 0) continue;
    const lineMod = cfg.line_class[String(Math.min(body.length, 3))] ?? '';
    const cls = ['rw-line', lineMod, on ? 'on' : '', bad ? 'bad' : '', grab ? 'rw-touch' : '']
      .filter(Boolean)
      .join(' ');
    // 크기·빽빽함은 **개체 전체의 지각**이 정한다. 사람이 말로 움직이는 것이 이 두 값이다.
    const rungs = rungAttrs(expr.perception, cfg);
    const mid = body.length > 0 ? `<span class="rw-body">${body.join('')}</span>` : '';
    lines.push(`<div class="${cls}"${rungs}>${front.join('')}${mid}${back.join('')}</div>`);
  }
  if (lines.length === 0) return '';
  if (lines.length === 1) return lines[0]!;
  // 줄이 여럿일 때 무엇으로 묶는지도 **관계가 정한다**. 견주는 사이면 견줌으로 묶는다
  // (줄 사이에 선을 두지 않는다 — 선이 비교를 끊는다. 디자인 시스템 Compare).
  return `<div class="${vs ? cfg.axis['compare'] : cfg.axis['order']}">${lines.join('')}</div>`;
}

/** 이 길에 정말로 양이 걸려 있나. 없으면 끝을 모르는 기다림이다. */
function hasLevel(
  expr: Expression,
  trackId: string,
  bounds: Map<string, Bound[]>,
  i: number,
): boolean {
  const ids = [trackId, ...childrenOf(expr, trackId).filter((f) => f.slot === 'fill').map((f) => f.id)];
  return ids.some((id) => {
    const b = bounds.get(id);
    return (
      levelAt(b, 'size', i) !== null ||
      levelAt(b, 'density', i) !== null ||
      levelAt(b, 'opening', i) !== null
    );
  });
}

/** 길 위에 찬 만큼. 채움은 길 안에서만 그려진다. */
function fillHtml(
  expr: Expression,
  trackId: string,
  cfg: RenderConfig,
  bounds: Map<string, Bound[]>,
  i: number,
): string {
  const kids = childrenOf(expr, trackId).filter((f) => f.slot === 'fill');
  const target = kids[0];
  const mine = target ? bounds.get(target.id) : bounds.get(trackId);
  const lvl =
    levelAt(mine, 'size', i) ?? levelAt(mine, 'density', i) ?? levelAt(mine, 'opening', i) ?? 0;
  const map = cfg.slot['fill'] ?? { tag: 'i', cls: 'rw-fill' };
  return `<${map.tag} style="--fill:${n3(lvl)}"></${map.tag}>`;
}

/** 자리 하나를 디자인 시스템 부품으로. **생김새는 자리가 정한다**(24-28). */
function renderLeaf(
  expr: Expression,
  item: FormItem,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  i: number,
  ownTimes: number,
): string {
  const cfg = ctx.cfg;
  const map = cfg.slot[item.slot] ?? cfg.default_slot;
  const mine = bounds.get(item.id);
  const label = labelAt(mine, i);
  const tone = toneOf(mine, i, cfg);
  const at = item.anchor ? ` data-at="${esc(item.anchor)}"` : '';
  const id = ` data-id="${esc(item.id)}"${ownTimes > 1 ? ` data-nth="${i}"` : ''}`;
  const act = (expr.interactions ?? []).find((x) => x.primitive_id === item.id);
  const gesture = act
    ? ` data-gesture="${esc(act.gesture)}" data-effect="${esc(act.effect.kind)}"`
    : '';
  const style = itemVars(item, mine, i, cfg);
  const sty = style ? ` style="${esc(style)}"` : '';
  const text = label === null ? '' : esc(label);

  switch (item.slot) {
    case 'track': {
      // 막대: 길 + 그 안에 찬 만큼. 숫자는 옆의 value 자리가 맡는다.
      if (hasLevel(expr, item.id, bounds, i)) {
        return `<span class="rw-meter${tone}"${id}${sty}${gesture}>${fillHtml(
          expr,
          item.id,
          cfg,
          bounds,
          i,
        )}</span>`;
      }
      // 찰 것이 없다. 두 갈래뿐이다.
      // - 기다림이면 **끝을 모르는 기다림**으로 그린다 (길 위를 오간다)
      // - 그 밖에는 **아예 그리지 않는다.** 한도를 모르는 양에 막대를 두면
      //   사람이 없는 눈금을 읽는다 (원칙 13 문턱). 숫자는 옆의 value 가 말한다.
      if (expr.act === 'wait') {
        return `<span class="rw-meter${tone} waiting"${id}${sty}${gesture}><i style="--fill:0"></i></span>`;
      }
      return '';
    }
    case 'fill': {
      // 길 없이 홀로 놓인 채움은 자기 길을 만든다. 찰 것이 없으면 그리지 않는다.
      const lvl = levelAt(mine, 'size', i) ?? levelAt(mine, 'density', i);
      if (lvl === null) return '';
      return `<span class="rw-meter${tone}"${id}${sty}><i style="--fill:${n3(lvl)}"></i></span>`;
    }
    case 'here': {
      // 지금 여기는 글이 없다. 걸린 것이 없으면 두지 않는다.
      // 그리고 **개체 하나에 하나뿐**이다 (디자인 시스템 Slots).
      if (label === null) return '';
      if (ctx.once?.has('here')) return '';
      ctx.once?.add('here');
      return `<span class="rw-here"${id}></span>`;
    }
    case 'count':
      // 개수 알림: 0이면 두지 않는다 (디자인 시스템 Slots).
      return text === '' || text === '0' ? '' : `<span class="rw-count"${id}>${text}</span>`;
    case 'sign': {
      // 글이 없어도 그린다 — 비면 부품 CSS 가 점으로 만든다(글자를 지어내지 않는다).
      // 다만 **뜻이 있을 때만**이다. 아무 뜻 없는 점이 줄마다 서면 읽는 것을 방해한다.
      // 뜻이 있다 = 글이 걸렸거나, 씨앗이 온도를 실어 "이것은 주의다" 라고 말했거나.
      const means = text !== '' || tone !== '' || (item.perception?.warmth ?? 0) > cfg.tone.caution_above;
      return means ? `<span class="rw-sign${tone}"${id}${at}>${text}</span>` : '';
    }
    case 'face': {
      // 얼굴은 40px 원이다. 글은 **첫 글자 하나**만 — 머티리얼 avatar 의 머리글자(24-39).
      const first = label === null ? '' : esc(Array.from(label.trim())[0] ?? '');
      return first === '' ? '' : `<span class="${map.cls}"${id}${at} title="${text}">${first}</span>`;
    }
    case 'grip':
      return `<${map.tag} class="rw-grip"${id}${at}${sty}${gesture}>${text}${renderInner(
        expr,
        item.id,
        ctx,
        bounds,
        depth,
        i,
      )}</${map.tag}>`;
    case 'tag':
      // 글 없는 딱지는 뜻이 없다. 빈 알약을 세우지 않는다.
      return text === '' ? '' : `<span class="rw-tag${tone}"${id}${at}${sty}>${text}</span>`;
    default: {
      // 품은 자리는 renderItems 가 같은 줄에 나란히 세운다. 여기서 또 그리지 않는다.
      if (text === '') return '';
      return `<${map.tag} class="${map.cls}${tone}"${id}${at}${sty}>${text}</${map.tag}>`;
    }
  }
}

/** 잎 안에 또 잎이 있을 때 (쥘 자리 안의 표식처럼). 줄을 새로 만들지 않는다. */
function renderInner(
  expr: Expression,
  parent: string,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  i: number,
): string {
  return childrenOf(expr, parent)
    .filter((f) => f.slot !== 'fill')
    .map((f) => renderLeaf(expr, f, ctx, bounds, depth + 1, i, repeatCount(bounds.get(f.id))))
    .join('');
}

/** 묶음 하나. 바탕이거나 테두리뿐이거나, 또는 줄 사이의 구분선. */
function renderItem(
  expr: Expression,
  item: FormItem,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  parentTimes: number,
  parentIndex: number,
): string {
  const cfg = ctx.cfg;
  const map = cfg.slot[item.slot] ?? cfg.default_slot;
  const mine = bounds.get(item.id);
  const own = repeatCount(mine);
  const paired = parentTimes > 1 && own === parentTimes;
  const times = paired ? 1 : own;
  const at = item.anchor ? ` data-at="${esc(item.anchor)}"` : '';
  const act = (expr.interactions ?? []).find((x) => x.primitive_id === item.id);
  const gesture = act
    ? ` data-gesture="${esc(act.gesture)}" data-effect="${esc(act.effect.kind)}"`
    : '';

  const out: string[] = [];
  for (let k = 0; k < times; k++) {
    const i = paired ? parentIndex : k;
    const id = ` data-id="${esc(item.id)}"${own > 1 ? ` data-nth="${i}"` : ''}`;
    if (item.slot === 'rule') {
      out.push(`<div class="rw-rule"${id}></div>`);
      continue;
    }
    const inner = renderItems(expr, item.id, ctx, bounds, depth + 1, own, i);
    const label = labelAt(mine, i);
    const style = itemVars(item, mine, i, cfg);
    const sty = style ? ` style="${esc(style)}"` : '';
    // 머리는 가장 바깥 묶음만 가진다. 안쪽마다 머리가 붙으면 줄마다 제목이 선 꼴이 된다.
    // 머리는 가장 바깥 묶음이 갖는다 — 안쪽마다 **같은** 머리가 붙으면 줄마다 제목이 선 꼴이 된다.
    // 그러니 버리는 것은 **되풀이되는 묶음 안의, 되풀이되지 않는 머리**뿐이다. 되풀이마다 이름이 다른 안쪽 묶음(서버마다 이름)과
    // 한 번만 서는 안쪽 묶음은 제 이름을 단다. 전에는 버려졌다(24-39).
    const head =
      label === null || (depth > 0 && own <= 1 && parentTimes > 1) ? '' : `<h3 class="rw-head">${esc(label)}</h3>`;
    const cls = ['rw-group', map.mod ?? '', act ? 'rw-touch' : ''].filter(Boolean).join(' ');
    const rungs = depth === 0 ? rungAttrs(expr.perception, cfg) : '';
    out.push(
      `<${map.tag} class="${cls}"${id}${at}${rungs}${sty}${gesture}>${head}${inner}</${map.tag}>`,
    );
  }
  return out.join('');
}

/** 개체 하나 = 디자인 시스템의 묶음 하나. 위에서 아래로 쌓인다. */
export function entityHtml(
  entity: RenderEntity,
  _pos: { x: number; y: number; w: number; h: number } | undefined,
  ctx: RenderContext,
): string {
  const cfg = ctx.cfg;
  const expr = entity.expression;
  const data = entity.data !== undefined ? entity.data : ctx.data;
  const shape = (entity.shape as DataShapeLike | undefined) ?? ctx.shape;
  const bounds = resolveBinds(expr, data, shape, {
    maxRepeat: cfg.bind.max_repeat,
    maxLabel: cfg.bind.max_label,
    units: cfg.label.number_units,
    decimals: cfg.label.decimals,
  });
  // 개체마다 새로 센다. 앞 개체가 쓴 자리가 다음 개체에 넘어가지 않는다.
  const ectx: RenderContext = { ...ctx, once: new Set<string>() };
  // 행위→생김새 표(`k-*` 클래스)를 뺐다(24-37). 부품 CSS 에 `k-*` 가 하나도 없었다.
  // 생김새는 씨앗과 자리가 정한다. 행위는 `data-act` 로만 남긴다.
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  const rels = (expr.relations ?? []).map((r) => `${r.kind}:${r.from}>${r.to}`).join(' ');
  return (
    `<section class="rw-group e${flags ? ` ${flags}` : ''}"` +
    ` data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}"` +
    (rels ? ` data-rel="${esc(rels)}"` : '') +
    `>` +
    (entity.title ? `<h2 class="rw-head">${esc(entity.title)}</h2>` : '') +
    renderItems(expr, undefined, ectx, bounds, 0) +
    `</section>`
  );
}

/**
 * 판 전체의 CSS = 디자인 시스템 토큰 + 디자인 시스템 부품 + 판을 얹을 자리.
 * **여기서 색·간격·글자·반경을 짓지 않는다.**
 */
export function baseCss(cfg: RenderConfig, design?: Design): string {
  const parts: string[] = [`*{box-sizing:border-box;margin:0;padding:0}`];
  if (design) parts.push(tokensCss(design.tokens as DesignTokens));
  parts.push(
    `html,body{width:100%;min-height:100%;background:var(--ground);color:var(--ink);` +
      `font:var(--font-body,400 16px/24px var(--font-sans));-webkit-text-size-adjust:100%}`,
    `#space{margin:0 auto;padding:var(--space-4)}`,
    // 가리킴·지킴 표시는 고정 도구의 것을 그대로 쓴다 (디자인 시스템 Marks).
    `.is-selected{outline:var(--size-ring) solid var(--sky);outline-offset:2px}`,
    `.is-important{border-left:3px solid var(--sky)}`,
    `.rw-group{position:relative}`,
  );
  if (design) parts.push(design.bundleCss);
  parts.push(`/* viewports: ${Object.keys(cfg.viewports).join(', ')} */`);
  return parts.join('\n');
}

/** 한 판 전체를 문자열로. 위에서 아래로 흐르는 보통 화면이다. */
/**
 * 한 판. 위에서 아래로 흐른다.
 *
 * **좌표를 받지 않는다**(24-32). 번역기를 보통 UI 로 다시 쓴 뒤(24-23) 자리잡기는
 * 줄 짝짓기·줄 높이·한 줄에 넷까지로 바뀌었고 그건 전부 `html.ts` 안에서 일어난다.
 * `core/layout.ts` 의 좌표 계산은 이 화면에 쓰이지 않는다. 받아만 놓고 안 쓰면
 * 쓰는 줄 알고 그것을 재는 관문이 생긴다 — 실제로 그랬다.
 */
export function documentHtml(
  entities: readonly RenderEntity[],
  view: View,
  ctx: RenderContext,
): string {
  const ordered = [...entities].sort((a, b) => a.id.localeCompare(b.id));
  const body = ordered.map((e) => entityHtml(e, undefined, ctx)).join('');
  return [
    '<!doctype html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    `<meta name="viewport" content="width=${view.viewport.w},initial-scale=1">`,
    `<style>${baseCss(ctx.cfg, ctx.design)}</style></head><body>`,
    `<div id="space" class="rw">`,
    body,
    '</div></body></html>',
  ].join('');
}
