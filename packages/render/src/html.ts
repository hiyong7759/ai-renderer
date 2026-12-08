/**
 * 구성안 -> 보통 UI 로 번역 (SPEC 6, DECISIONS 24-23).
 *
 * 모델은 행위·형태·지각 단위로만 말한다. 카드·버튼 같은 말을 받지도 내지도 않는다(원칙 9).
 * 그 말을 **인류가 검증한 보통 UI** 로 옮기는 것이 여기 하는 일이다.
 * 간격·글자 크기·최소 터치 크기 같은 수치는 머티리얼·애플 지침에서 가져왔고
 * `config/render.yaml` 의 `ui` 에 있다. 이름이 아니라 수치로 가져온다.
 *
 * 같은 구성안이면 늘 같은 문자열이 나온다. AI 는 이 파일에 관여하지 않는다(원칙 8).
 */
import type { Expression, RenderConfig } from '@genesis/core';
import { labelAt, levelAt, repeatCount, resolveBinds, type Bound } from './bind.js';
import type { DataShapeLike } from './shape-types.js';
import type { RenderEntity, RenderLayout, View } from './types.js';

/** 개체를 그릴 때 함께 넘기는 것들. 데이터는 여기로만 들어온다. */
export interface RenderContext {
  cfg: RenderConfig;
  /** bind 가 가리키는 실제 데이터. 없으면 결이 걸리지 않는다. */
  data?: unknown;
  /** 0~1 로 고를 때 쓰는 기준 (min/max). */
  shape?: DataShapeLike;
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
 * 그 안의 조각들이 어떤 관계로 묶였는지 본다 (elements.yaml 의 relations).
 * 모델이 낸 relations 를 버리지 않고 배치로 옮기는 자리다.
 * 여럿이면 정해진 우선순위로 하나를 고른다 — 무작위 금지(원칙 2).
 */
function axisOf(
  expr: Expression,
  parent: string | undefined,
): 'row' | 'order' | 'compare' | 'cause' | 'none' {
  const kids = childrenOf(expr, parent);
  // **한 줄**: 형제들이 서로 다른 자리(anchor)를 쓰면 한 줄에서 양끝으로 갈라선 것이다.
  // 자리는 "한 줄 안에서 어디에 놓이나" 를 뜻하므로 세로로 쌓으면 뜻을 잃는다.
  // 이름은 앞쪽 값은 뒤쪽 — 머티리얼 줄, 애플 지침 줄의 기본 생김새다.
  const anchors = new Set(kids.map((f) => f.anchor).filter(Boolean));
  if (anchors.size >= 2) return 'row';
  const ids = new Set(kids.map((f) => f.id));
  const kinds = new Set(
    (expr.relations ?? []).filter((r) => ids.has(r.from) && ids.has(r.to)).map((r) => r.kind),
  );
  if (kinds.has('cause')) return 'cause';
  if (kinds.has('order')) return 'order';
  if (kinds.has('compare')) return 'compare';
  return 'none';
}

/** 행위 -> 그 묶음의 생김새. 설정에서 읽는다(원칙 11). */
function actKind(expr: Expression, cfg: RenderConfig): string {
  return (cfg.act[expr.act] ?? cfg.default_act).kind;
}

const clamp01 = (v: number | undefined): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5;

/** 지각 값을 CSS 변수로. 보통 UI 에서는 절제해 쓴다 — 색은 상태, 간격은 밀도. */
function perceptionVars(
  perception: Record<string, number | undefined> | undefined,
  material: string | undefined,
  cfg: RenderConfig,
): string[] {
  const p = perception ?? {};
  const m = (material && cfg.material[material]) || cfg.default_material;
  const warmth = clamp01(p['warmth']);
  const hue = (m.hue + (warmth - 0.5) * 2 * cfg.perception.warmth_shift + 360) % 360;
  const space = cfg.ui.space;
  const gapStep = Math.max(1, Math.min(space.length - 1, Math.round((1 - clamp01(p['density'])) * 4) + 1));
  return [
    `--hue:${n3(hue)}`,
    `--sat:${n3(m.sat)}%`,
    `--fade:${n3(1 - clamp01(p['distance']) * 0.45)}`,
    `--weight:${n3(400 + Math.round(clamp01(p['emphasis']) * 3) * 100)}`,
    `--gap:${n3(space[gapStep] ?? 8)}px`,
    `--open:${n3(cfg.perception.opening_min + (1 - cfg.perception.opening_min) * clamp01(p['opening']))}`,
    `--beat:${n3(cfg.perception.motion_ms * (1.5 - clamp01(p['motion'])))}ms`,
    `--grain:${n3(m.rough)}`,
    `--edge:${n3(m.edge)}`,
  ];
}

/** 결(channel) 을 보통 UI 의 값으로. 여기가 "데이터가 형태를 만든다" 의 자리다. */
function boundVars(bounds: readonly Bound[] | undefined, i: number, cfg: RenderConfig): string[] {
  if (!bounds || bounds.length === 0) return [];
  const out: string[] = [];
  const size = levelAt(bounds, 'size', i);
  if (size !== null) out.push(`--fill:${n3(size)}`);
  const warmth = levelAt(bounds, 'warmth', i);
  if (warmth !== null) out.push(`--hue:${n3((warmth - 0.5) * 2 * cfg.perception.warmth_shift + 200)}`);
  const distance = levelAt(bounds, 'distance', i);
  if (distance !== null) out.push(`--fade:${n3(1 - distance * 0.45)}`);
  const density = levelAt(bounds, 'density', i);
  if (density !== null) out.push(`--sub:${n3(density)}`);
  const opening = levelAt(bounds, 'opening', i);
  if (opening !== null)
    out.push(`--open:${n3(cfg.perception.opening_min + (1 - cfg.perception.opening_min) * opening)}`);
  const motion = levelAt(bounds, 'motion', i);
  if (motion !== null) out.push(`--beat:${n3(cfg.perception.motion_ms * (1.5 - motion))}ms`);
  return out;
}

function renderItems(
  expr: Expression,
  parent: string | undefined,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  /** 부모가 몇 번 되풀이되는지, 그리고 지금 그 중 몇 번째인지. 뿌리는 1/0 이다. */
  parentTimes = 1,
  parentIndex = 0,
): string {
  const inner = childrenOf(expr, parent)
    .map((item) => renderItem(expr, item, ctx, bounds, depth, parentTimes, parentIndex))
    .join('');
  if (!inner) return '';
  // 관계가 축을 정한다. 순서·원인은 한 줄로 흐르고, 견줌은 나란히 같은 바닥선에.
  const axis = axisOf(expr, parent);
  return `<div class="stack${axis === 'none' ? '' : ` axis-${axis}`}">${inner}</div>`;
}

/** 조각 하나를 보통 UI 요소로. bind 로 값이 여럿 걸려 있으면 그 수만큼 줄이 된다. */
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
  const map = cfg.primitive[item.primitive] ?? { tag: 'div', cls: 'value' };
  const radius = (item.shape && cfg.shape[item.shape]) ?? `${cfg.ui.radius.soft}px`;
  const align = (item.anchor && cfg.anchor[item.anchor]) ?? 'flex-start';
  const mine = bounds.get(item.id);
  const own = repeatCount(mine);
  // 목록의 줄 맞추기.
  // 자식이 부모와 같은 수만큼 되풀이되면 **같은 줄의 것**이다 — i 번째 부모 안에는
  // i 번째 자식만 들어간다. 그러지 않으면 서버 1번 칸에 서버 열 대의 값이 다 들어간다.
  const paired = parentTimes > 1 && own === parentTimes;
  const times = paired ? 1 : own;
  const grain = ((item.material && cfg.material[item.material]) || cfg.default_material).grain;
  // 인터랙션: 선언을 싣고, 쥘 수 있는 자리로 보이게 한다 (DECISIONS 22장).
  const act = (expr.interactions ?? []).find((x) => x.primitive_id === item.id);
  const gesture = act ? ` data-gesture="${esc(act.gesture)}" data-effect="${esc(act.effect.kind)}"` : '';

  const out: string[] = [];
  for (let k = 0; k < times; k++) {
    const i = paired ? parentIndex : k;
    const inner = renderItems(expr, item.id, ctx, bounds, depth + 1, own, i);
    const vars = [
      ...perceptionVars(
        item.perception as Record<string, number | undefined> | undefined,
        item.material,
        cfg,
      ),
      ...boundVars(mine, i, cfg),
      `--radius:${radius}`,
      `--align:${align}`,
    ].join(';');
    const label = labelAt(mine, i);
    // 깊이 0 의 글자는 그 묶음의 머리다. 안쪽 글자는 본문이다.
    // 온도(warmth)가 걸린 글자는 상태를 나타낸다 -> 꼬리표로 드러낸다.
    const kcls =
      'k' + (depth === 0 ? ' head' : '') + (levelAt(mine, 'warmth', i) !== null ? ' chip' : '');
    const text = label === null ? '' : `<span class="${kcls}">${esc(label)}</span>`;
    // 값이 걸려 있으면 막대로 드러낸다 — 숫자를 읽지 않아도 가늠되게(이상향 5).
    // 글자도 같이 둔다 — 정확한 값 읽기도 보장해야 한다(21장). 둘 다여야 한다.
    const hasLevel = levelAt(mine, 'size', i) !== null || levelAt(mine, 'density', i) !== null;
    const bar = hasLevel ? `<span class="bar"><i></i></span>` : '';
    const nth = own > 1 ? ` data-nth="${i}"` : '';
    const line =
      text || bar ? `<span class="line${text === '' ? ' bar-only' : ''}">${text}${bar}</span>` : '';
    // 묶음(box)의 제 줄은 글자가 있으면 **머리**라 앞에 오고, 막대뿐이면 안엣것 아래로 간다.
    // 목록 줄에서 이름·상태가 먼저 오고 그 아래 막대가 깔리는 보통 생김새다.
    const body =
      map.cls === 'rule' || map.cls === 'progress'
        ? inner
        : map.cls === 'box' && text === '' && inner !== ''
          ? inner + line
          : line + inner;
    out.push(
      `<${map.tag} class="u ${map.cls} g-${grain}" data-id="${esc(item.id)}"${nth}` +
        (item.anchor ? ` data-anchor="${esc(item.anchor)}"` : '') +
        ` style="${esc(vars)}"${gesture}>` +
        body +
        `</${map.tag}>`,
    );
  }
  return out.join('');
}

/**
 * 개체 하나 = 보통 UI 의 한 묶음(섹션).
 * 떠다니는 덩어리가 아니라 **위에서 아래로** 쌓인다.
 * 자리(pos)는 더 이상 쓰지 않는다 — 무한 캔버스는 다른 구현체의 일이다(DECISIONS 20장).
 */
export function entityHtml(
  entity: RenderEntity,
  _pos: { x: number; y: number; w: number; h: number } | undefined,
  ctx: RenderContext,
): string {
  const cfg = ctx.cfg;
  const expr = entity.expression;
  // 개체가 제 자료를 들고 있으면 그것을 쓴다 (포털: 묶음마다 다른 곳에서 온 자료).
  const data = entity.data !== undefined ? entity.data : ctx.data;
  const shape = (entity.shape as DataShapeLike | undefined) ?? ctx.shape;
  const bounds = resolveBinds(expr, data, shape, {
    maxRepeat: cfg.bind.max_repeat,
    maxLabel: cfg.bind.max_label,
    units: cfg.label.number_units,
    decimals: cfg.label.decimals,
  });
  const kind = actKind(expr, cfg);
  const vars = perceptionVars(
    expr.perception as Record<string, number | undefined>,
    undefined,
    cfg,
  ).join(';');
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  const rels = (expr.relations ?? []).map((r) => `${r.kind}:${r.from}>${r.to}`).join(' ');
  return (
    `<section class="e k-${kind} ${flags}" data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}"` +
    (rels ? ` data-rel="${esc(rels)}"` : '') +
    ` style="${esc(vars)}">` +
    (entity.title ? `<h2 class="e-title">${esc(entity.title)}</h2>` : '') +
    renderItems(expr, undefined, ctx, bounds, 0) +
    `</section>`
  );
}

export function baseCss(cfg: RenderConfig): string {
  const ui = cfg.ui;
  const sp = (i: number): number => ui.space[i] ?? 8;
  return [
    `*{box-sizing:border-box;margin:0;padding:0}`,
    // 보통 UI 의 바탕. 밝은 바닥에 또렷한 글자 — 본문 명암비 기준을 지킨다.
    `html,body{width:100%;min-height:100%;background:hsl(220 16% 97%);` +
      `color:hsl(220 20% 14%);font:400 ${ui.type.body}px/1.5 system-ui,-apple-system,sans-serif;` +
      `-webkit-text-size-adjust:100%}`,
    `#space{max-width:${ui.max_width}px;margin:0 auto;padding:${sp(4)}px;` +
      `display:flex;flex-direction:column;gap:${sp(4)}px}`,
    // --- 개체 = 한 묶음 ---
    `.e{background:#fff;border:1px solid hsl(220 14% 88%);border-radius:${ui.radius.soft}px;` +
      `padding:${sp(4)}px;display:flex;flex-direction:column;gap:var(--gap,${sp(2)}px)}`,
    // 행위가 묶음의 생김새를 정한다.
    // 묶음 이름: 무엇에 대한 묶음인지 먼저 읽히게 한다.
    `.e-title{font-size:${ui.type.title}px;font-weight:600;letter-spacing:-0.01em;` +
      `color:hsl(220 20% 22%);padding-bottom:${sp(1)}px}`,
    `.k-notice{border-left:3px solid hsl(8 72% 52%);background:hsl(8 86% 98%)}`,
    `.k-action{padding:${sp(2)}px ${sp(3)}px}`,
    `.k-meter .bar{min-width:96px}`,
    // --- 쌓임과 축 ---
    `.stack{display:flex;flex-direction:column;gap:var(--gap,${sp(2)}px);min-width:0}`,
    // 한 줄: 양끝으로 갈라서고 가운데 것이 늘어난다. 줄 높이는 손가락이 닿는 크기에서 왔다.
    `.axis-row{flex-direction:row;align-items:center;justify-content:space-between;` +
      `gap:${sp(3)}px;min-height:${ui.row_min}px}`,
    // 자리(anchor)가 한 줄 안의 차례를 정한다. 글쓰기 순서가 아니라 자리 순서다.
    `.axis-row>[data-anchor="start"]{order:0}`,
    `.axis-row>[data-anchor="center"],.axis-row>:not([data-anchor]){order:1}`,
    `.axis-row>[data-anchor="end"]{order:2;text-align:end}`,
    `.axis-row>[data-anchor="around"]{order:1;flex:1 1 auto}`,
    `.axis-row>.value{flex:1 1 auto;min-width:64px}`,
    `.axis-row>*{min-width:0}`,
    // 견줌: 같은 척도로 줄을 세운다. 가로로 나란히 두는 것이 아니라 **막대가 같은 자에서 시작**한다.
    // 폰 너비에서 다섯을 가로로 세우면 아무것도 읽히지 않는다.
    `.axis-compare{flex-direction:column;gap:${sp(1)}px}`,
    `.axis-compare .bar{min-width:120px}`,
    `.axis-order,.axis-cause{flex-direction:column;gap:0}`,
    // 목록의 줄 사이에는 얕은 선을 둔다. 줄이 어디서 끊기는지 보이게 한다.
    `.axis-order>*+*{border-top:1px solid hsl(220 14% 92%)}`,
    `.axis-order>.box{padding:${sp(2)}px 0;border:0;border-radius:0}`,
    // 막대만 있는 줄은 손가락 크기를 지킬 까닭이 없다. 글자 줄만 그 높이를 지킨다.
    `.line.bar-only{min-height:${ui.bar_h + 4}px}`,
    `.axis-cause>*+*{border-top:${cfg.relation.cause_line}px solid hsl(220 14% 86%);padding-top:${sp(2)}px}`,
    // --- 조각 ---
    `.u{min-width:0;opacity:var(--fade,1)}`,
    `.box{border:calc(var(--edge,0) * 1px) solid hsl(var(--hue,220) 14% 86%);` +
      `border-radius:var(--radius,${ui.radius.soft}px);padding:var(--gap,${sp(2)}px);` +
      `display:flex;flex-direction:column;gap:var(--gap,${sp(2)}px)}`,
    `.line{display:flex;align-items:center;justify-content:var(--align,flex-start);` +
      `gap:${sp(3)}px;min-height:${ui.row_min}px;min-width:0}`,
    // 글자: 숨기지 않는다. 길면 줄여 보인다 (DECISIONS 21장 — 정확한 값 읽기 보장).
    `.k{font-weight:var(--weight,400);font-size:${ui.type.body}px;` +
      `overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:0 1 auto}`,
    // 머리: 그 묶음이 무엇인지 먼저 읽히게 한다.
    `.head{font-size:${ui.type.title}px;font-weight:600;letter-spacing:-0.01em}`,
    // 꼬리표: 상태를 짧게 드러낸다. 글자와 바탕이 같은 색조에서 나와 어긋나지 않는다.
    `.chip{flex:0 0 auto;font-size:${ui.type.small}px;font-weight:500;` +
      `padding:2px ${sp(2)}px;border-radius:999px;` +
      `background:hsl(var(--hue,214) 42% 94%);color:hsl(var(--hue,214) 46% 28%)}`,
    `.text .k{font-size:${ui.type.title}px;font-weight:600}`,
    `.value .k{font-variant-numeric:tabular-nums;font-size:${ui.type.number}px}`,
    // 막대: 양을 숫자 없이 가늠하게 한다 (이상향 5). 글자와 함께 쓴다.
    `.bar{flex:1 1 auto;min-width:48px;height:${ui.bar_h}px;border-radius:999px;` +
      `background:hsl(220 14% 91%);overflow:hidden;display:block}`,
    `.bar>i{display:block;height:100%;width:calc(var(--fill,0) * 100%);` +
      `background:hsl(var(--hue,214) var(--sat,52%) 52%);border-radius:999px}`,
    `.rule{height:1px;background:hsl(220 14% 88%);margin:${sp(1)}px 0}`,
    `.progress{height:${ui.bar_h}px;border-radius:999px;background:hsl(220 14% 91%);overflow:hidden}`,
    `.progress::after{content:"";display:block;height:100%;width:calc(var(--open,1) * 100%);` +
      `background:hsl(var(--hue,214) var(--sat,52%) 52%)}`,
    // 누르는 것: 손가락이 닿는 크기 아래로 내려가지 않는다.
    `.act{min-height:${ui.tap_min}px;padding:0 ${sp(4)}px;border:1px solid hsl(var(--hue,220) 20% 72%);` +
      `border-radius:var(--radius,${ui.radius.soft}px);background:hsl(var(--hue,220) 30% 97%);` +
      `color:inherit;font:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:${sp(2)}px}`,
    `.act:hover{background:hsl(var(--hue,220) 34% 94%)}`,
    `.act:focus-visible{outline:2px solid hsl(214 90% 48%);outline-offset:2px}`,
    // --- 재질: 표면의 결. 보통 UI 라 아주 얕게만 쓴다 (DECISIONS 21장) ---
    `.g-band{background-image:repeating-linear-gradient(180deg,hsl(var(--hue) 20% 50%/calc(var(--grain,0)*.06)) 0 3px,transparent 3px 8px)}`,
    `.g-wave{background-image:repeating-linear-gradient(100deg,hsl(var(--hue) 40% 50%/calc(var(--grain,0)*.08)) 0 2px,transparent 2px 10px)}`,
    `.g-speck{background-image:radial-gradient(hsl(var(--hue) 20% 40%/calc(var(--grain,0)*.07)) .5px,transparent .6px);background-size:6px 6px}`,
    `.g-line{background-image:repeating-linear-gradient(90deg,hsl(var(--hue) 24% 45%/calc(var(--grain,0)*.07)) 0 1px,transparent 1px 5px)}`,
    `.g-none{background-image:none}`,
    // --- 표시와 손잡이 ---
    `.is-selected{outline:2px solid hsl(214 90% 48%);outline-offset:1px}`,
    `.is-important{border-left:3px solid hsl(214 90% 48%)}`,
    // 인터랙션이 있는 곳엔 형태상 손잡이가 보여야 한다 (DECISIONS 22장).
    `[data-gesture]{cursor:grab}`,
    `[data-gesture]::after{content:"";display:inline-block;width:14px;height:2px;` +
      `border-radius:2px;background:hsl(220 14% 72%);margin-left:${sp(2)}px}`,
    `[data-gesture="turn"]::after{width:10px;height:10px;border-radius:50%;` +
      `background:none;border:2px solid hsl(220 14% 72%)}`,
    `@media(max-width:420px){#space{padding:${sp(3)}px;gap:${sp(3)}px}.e{padding:${sp(3)}px}}`,
    `/* viewports: ${Object.keys(cfg.viewports).join(', ')} */`,
  ].join('\n');
}

/** 한 판 전체를 문자열로. 위에서 아래로 흐르는 보통 화면이다. */
export function documentHtml(
  entities: readonly RenderEntity[],
  _layout: RenderLayout | undefined,
  view: View,
  ctx: RenderContext,
): string {
  const cfg = ctx.cfg;
  const ordered = [...entities].sort((a, b) => a.id.localeCompare(b.id));
  const body = ordered.map((e) => entityHtml(e, undefined, ctx)).join('');
  return [
    '<!doctype html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    `<meta name="viewport" content="width=${view.viewport.w},initial-scale=1">`,
    `<style>${baseCss(cfg)}</style></head><body>`,
    `<div id="space">`,
    body,
    '</div></body></html>',
  ].join('');
}
