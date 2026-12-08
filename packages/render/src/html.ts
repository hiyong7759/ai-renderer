/**
 * 구성안 -> HTML/CSS 번역 (SPEC 6). AI 는 HTML/CSS 를 만들지 않는다 (절대원칙 8).
 * 같은 구성안이면 늘 같은 문자열이 나온다.
 */
import type { Expression, RenderConfig } from '@genesis/core';
import { labelAt, levelAt, repeatCount, resolveBinds, type Bound } from './bind.js';
import { boundsFor, measure, unit } from './measure.js';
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

/** 지각 값 -> CSS 변수. 색·간격·움직임·두드러짐을 여기서 정한다. */
function perceptionStyle(
  perception: Record<string, number | undefined> | undefined,
  material: string | undefined,
  cfg: RenderConfig,
): string {
  const p = perception ?? {};
  const m = (material && cfg.material[material]) || cfg.default_material;
  const warmth = unit(p, 'warmth');
  const hue = (m.hue + (warmth - 0.5) * 2 * cfg.perception.warmth_shift + 360) % 360;
  const density = unit(p, 'density');
  const distance = unit(p, 'distance');
  const emphasis = unit(p, 'emphasis');
  const opening = unit(p, 'opening');
  const texture = unit(p, 'texture');
  const motion = unit(p, 'motion');

  // 멀수록 옅고 작다. 두드러질수록 진하고 테두리가 생긴다.
  const light = 88 - emphasis * 26 - texture * 6;
  const alpha = 1 - distance * 0.55;
  // 재질 축 (DECISIONS 21장 재질 라이브러리). 색조만으로는 땅·물·유리가 다 똑같이 생긴다.
  const parts = [
    `--hue:${n3(hue)}`,
    `--sat:${n3(m.sat)}%`,
    `--light:${n3(light)}%`,
    `--alpha:${n3(alpha * m.alpha)}`,
    `--rough:${n3(m.rough)}`,
    `--edge:${n3(m.edge)}`,
    `--weight:${n3(m.weight)}`,
    `--gap:${n3(cfg.perception.density_gap * (1 - density))}px`,
    `--ring:${n3(emphasis * cfg.perception.emphasis_ring)}px`,
    `--open:${n3(cfg.perception.opening_min + (1 - cfg.perception.opening_min) * opening)}`,
    `--beat:${n3(cfg.perception.motion_ms * (1.5 - motion))}ms`,
  ];
  return parts.join(';');
}

/**
 * 글자를 올릴 조각을 고른다 — 원리 2(경쟁)의 최소형.
 *
 * 한 번에 집중할 수 있는 양에는 한계가 있다(원칙 1). 글자를 전부 올리면 서로 겹쳐
 * "또렷하게 읽기"(21장) 가 오히려 깨진다. 지도가 지명을 다 찍지 않는 것과 같다.
 * 1막에는 적합도가 없으므로 기여 대신 **두드러짐(emphasis)** 으로 줄을 세운다.
 * 동점은 id 사전순 — 무작위 금지(원칙 2).
 */
function labelAllowed(expr: Expression, bounds: Map<string, Bound[]>, limit: number): Set<string> {
  const score = (f: FormItem): number =>
    (f.perception as Record<string, number | undefined> | undefined)?.['emphasis'] ?? 0.5;
  // 비용 = 그 조각이 실제로 찍을 글자 수.
  // 부모가 되풀이되면 그 안의 자식도 그만큼 늘어나므로, 위로 올라가며 곱한다.
  const byId = new Map(expr.form.map((f) => [f.id, f]));
  const drawnTimes = (f: FormItem): number => {
    let n = 1;
    let cur: FormItem | undefined = f;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      n *= repeatCount(bounds.get(cur.id));
      cur = cur.parent === undefined ? undefined : byId.get(cur.parent);
    }
    return n;
  };
  const cands = expr.form
    .filter((f) => (bounds.get(f.id) ?? []).some((b) => b.labels.length > 0))
    .map((f) => ({ f, cost: drawnTimes(f) }))
    // 혼자서 한계를 넘는 무리는 아예 글자를 달지 않는다. 백 개 중 일곱 개만 이름이 보이면
    // 어느 일곱인지가 임의로 보여 오해를 부른다. "이 무리는 이름이 없다" 가 정직하다.
    .filter((c) => c.cost <= limit)
    .sort((a, b) => score(b.f) - score(a.f) || a.f.id.localeCompare(b.f.id));
  const out = new Set<string>();
  let used = 0;
  for (const c of cands) {
    if (used + c.cost > limit) continue; // 들어갈 자리가 없으면 건너뛰고 더 작은 것을 본다
    out.add(c.f.id);
    used += c.cost;
  }
  return out;
}

function childrenOf(expr: Expression, parent: string | undefined): FormItem[] {
  // 고정 순서: id 사전순. 입력 순서가 달라도 같은 HTML 이 나온다.
  return expr.form
    .filter((f) => (parent === undefined ? f.parent === undefined : f.parent === parent))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 그 안에 실제로 그려질 조각 수 (되풀이까지 쳐서). 격자 칸 수를 여기서 정한다. */
function drawnCount(expr: Expression, parent: string | undefined, bounds: Map<string, Bound[]>): number {
  return childrenOf(expr, parent).reduce((n, f) => n + repeatCount(bounds.get(f.id)), 0);
}

/**
 * 그 안의 조각들이 어떤 관계로 묶였는지 본다 (elements.yaml 의 relations).
 * 관계가 없으면 'grid'. 모델이 낸 relations 를 버리지 않고 배치로 옮기는 자리다 (24-13 되돌림).
 * 한 부모 안에 여러 관계가 있으면 정해진 우선순위로 하나를 고른다 — 무작위 금지.
 */
function axisOf(expr: Expression, parent: string | undefined): 'order' | 'compare' | 'cause' | 'grid' {
  const ids = new Set(childrenOf(expr, parent).map((f) => f.id));
  const kinds = new Set(
    (expr.relations ?? []).filter((r) => ids.has(r.from) && ids.has(r.to)).map((r) => r.kind),
  );
  // 우선순위 고정: 원인 > 순서 > 견줌. 담김(contain)은 이미 parent 로 표현된다.
  if (kinds.has('cause')) return 'cause';
  if (kinds.has('order')) return 'order';
  if (kinds.has('compare')) return 'compare';
  return 'grid';
}

/**
 * 안쪽 배치. 관계가 있으면 그 관계가 축을 정하고, 없을 때만 격자로 나눈다.
 * 백분율로 겹쳐 놓으면 형제가 둘만 되어도 부모를 넘쳐 잘리므로, 어느 쪽이든 칸으로 나눈다.
 */
function axisStyle(axis: string, count: number, cfg: RenderConfig): string {
  if (count <= 0) return '';
  // 순서·원인은 한 줄로 흐른다. 견줌은 나란히 같은 바닥선에. 그래야 행위가 형태로 드러난다.
  if (axis === 'order' || axis === 'cause') {
    const dir = cfg.relation.order_axis === 'row' ? 'columns' : 'rows';
    return `display:grid;grid-template-${dir}:repeat(${count},1fr);grid-auto-flow:${dir === 'rows' ? 'row' : 'column'}`;
  }
  if (axis === 'compare') {
    const dir = cfg.relation.compare_axis === 'column' ? 'rows' : 'columns';
    return `display:grid;grid-template-${dir}:repeat(${count},1fr);align-items:end`;
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return `display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)`;
}

function renderItems(
  expr: Expression,
  parent: string | undefined,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  allowed: Set<string>,
): string {
  return childrenOf(expr, parent)
    .map((item) => renderItem(expr, item, ctx, bounds, depth, allowed))
    .join('');
}

/**
 * 항목 하나를 그린다.
 * bind 로 값이 여럿 걸려 있으면 그 수만큼 되풀이한다. 그래야 양과 변화가 드러난다.
 */
function renderItem(
  expr: Expression,
  item: FormItem,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
  depth: number,
  allowed: Set<string>,
): string {
  const cfg = ctx.cfg;
  const map = cfg.primitive[item.primitive] ?? { tag: 'div', cls: 'mark' };
  // 재질의 결 무늬. 설정에서 읽은 이름을 그대로 class 로 쓴다 (원칙 11).
  const grain = ((item.material && cfg.material[item.material]) || cfg.default_material).grain;
  const radius = (item.shape && cfg.shape[item.shape]) ?? cfg.shape['soft'] ?? '0px';
  const align = (item.anchor && cfg.anchor[item.anchor]) ?? 'center';
  const mine = bounds.get(item.id);
  const times = repeatCount(mine);
  const inner = renderItems(expr, item.id, ctx, bounds, depth + 1, allowed);
  const axis = axisOf(expr, item.id);
  const innerGrid = axisStyle(axis, drawnCount(expr, item.id, bounds), cfg);
  // 인터랙션을 싣는다 (DECISIONS 22장). 1막에서는 실행하지 않고 선언만 옮기지만 버리지 않는다.
  // "인터랙션이 있는 곳엔 형태상 손잡이가 보여야 한다" 도 22장이다 -> CSS 가 그 자리를 드러낸다.
  const act = (expr.interactions ?? []).find((x) => x.primitive_id === item.id);
  const grip =
    (item.primitive === 'handle' ? ' data-grip="1"' : '') +
    (act ? ` data-gesture="${esc(act.gesture)}" data-effect="${esc(act.effect.kind)}"` : '');

  const out: string[] = [];
  for (let i = 0; i < times; i++) {
    const style = [
      perceptionStyle(
        item.perception as Record<string, number | undefined> | undefined,
        item.material,
        cfg,
      ),
      `--radius:${radius}`,
      `--align:${align}`,
      boundStyle(mine, i, cfg),
      innerGrid,
    ]
      .filter(Boolean)
      .join(';');
    const label = allowed.has(item.id) ? labelAt(mine, i) : null;
    // 글자 층 (DECISIONS 21장). 칸 안에 끼워 넣지 않고 **위에 겹쳐** 그린다.
    // 지도의 지명이 지형보다 작아도 읽히는 것과 같다. 작다고 숨기지 않는다 (24-11·24-12 되돌림).
    // 깊이마다 글자를 다른 높이에 둔다. 부모와 자식이 둘 다 글자를 가지면
    // 가운데에서 반드시 포개지기 때문이다. 지도가 지명을 비켜 놓는 것과 같다.
    const body =
      inner + (label === null ? '' : `<i class="t t-d${Math.min(depth, 3)}">${esc(label)}</i>`);
    const nth = times > 1 ? ` data-nth="${i}"` : '';
    out.push(
      `<${map.tag} class="u ${map.cls} m-${grain}" data-id="${esc(item.id)}"${nth} style="${esc(style)}"${grip}>` +
        body +
        `</${map.tag}>`,
    );
  }
  return out.join('');
}

/**
 * 결(channel) 을 CSS 로 옮긴다. 여기가 "데이터가 형태를 만든다" 의 실제 자리다.
 * 어느 결이 무엇을 움직이는지는 설정이 아니라 결의 뜻에서 나온다.
 */
function boundStyle(bounds: readonly Bound[] | undefined, i: number, cfg: RenderConfig): string {
  if (!bounds || bounds.length === 0) return '';
  const parts: string[] = [];
  const size = levelAt(bounds, 'size', i);
  if (size !== null) parts.push(`--k:${n3(0.3 + size * 0.7)}`);
  const warmth = levelAt(bounds, 'warmth', i);
  if (warmth !== null) parts.push(`--hue:${n3((warmth - 0.5) * 2 * cfg.perception.warmth_shift + 200)}`);
  const distance = levelAt(bounds, 'distance', i);
  if (distance !== null) parts.push(`--alpha:${n3(1 - distance * 0.6)}`);
  const density = levelAt(bounds, 'density', i);
  if (density !== null) parts.push(`--gap:${n3(cfg.perception.density_gap * (1 - density))}px`);
  const opening = levelAt(bounds, 'opening', i);
  if (opening !== null) parts.push(`--open:${n3(cfg.perception.opening_min + (1 - cfg.perception.opening_min) * opening)}`);
  const motion = levelAt(bounds, 'motion', i);
  if (motion !== null) parts.push(`--beat:${n3(cfg.perception.motion_ms * (1.5 - motion))}ms`);
  return parts.join(';');
}

/** 개체 하나를 그 자리에 놓는다. 좌표는 배치가 준 것을 그대로 쓴다. */
export function entityHtml(
  entity: RenderEntity,
  pos: { x: number; y: number; w: number; h: number },
  ctx: RenderContext,
): string {
  const cfg = ctx.cfg;
  const expr = entity.expression;
  const bounds = resolveBinds(expr, ctx.data, ctx.shape, {
    maxRepeat: cfg.bind.max_repeat,
    maxLabel: cfg.bind.max_label,
    units: cfg.label.number_units,
    decimals: cfg.label.decimals,
  });
  const style = [
    `left:${n3(pos.x - pos.w / 2)}px`,
    `top:${n3(pos.y - pos.h / 2)}px`,
    `width:${n3(pos.w)}px`,
    `height:${n3(pos.h)}px`,
    perceptionStyle(expr.perception as Record<string, number | undefined>, undefined, cfg),
    axisStyle(axisOf(expr, undefined), drawnCount(expr, undefined, bounds), cfg),
  ]
    .filter(Boolean)
    .join(';');
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  // 관계를 싣는다. 배치에 쓴 것 말고도 남는 관계가 있으니 버리지 않는다 (24-13 되돌림).
  const rels = (expr.relations ?? []).map((r) => `${r.kind}:${r.from}>${r.to}`).join(' ');
  return (
    `<div class="e ${flags}" data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}"` +
    (rels ? ` data-rel="${esc(rels)}"` : '') +
    ` style="${esc(style)}">` +
    renderItems(expr, undefined, ctx, bounds, 0, labelAllowed(expr, bounds, cfg.label.max_per_entity)) +
    `</div>`
  );
}

export function baseCss(cfg: RenderConfig): string {
  return [
    `*{box-sizing:border-box;margin:0;padding:0}`,
    `html,body{width:100%;height:100%;overflow:hidden;background:hsl(220 12% 10%)}`,
    `#space{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:0 0}`,
    `.e{position:absolute;overflow:hidden;place-content:center}`,
    // 안쪽은 격자로 나눈다. 백분율로 겹쳐 놓으면 형제가 둘만 되어도 부모를 넘쳐 잘린다.
    // 모든 조각은 제 칸 안에서만 자라므로 잘림이 생기지 않는다.
    // container-type:size 는 글자가 제 칸 크기에 맞춰 줄어들게 한다.
    // 조각 하나. 재질 축이 여기서 보이는 것으로 바뀐다 (DECISIONS 21장 재질 라이브러리).
    //   --edge   가장자리가 또렷한 정도 -> 테두리
    //   --weight 무게 -> 그림자 깊이
    //   --rough  거칢 -> 결 무늬의 진하기 (무늬 모양은 --grain 이 정한다)
    `.u{position:relative;min-width:0;min-height:0;max-width:100%;max-height:100%;place-self:center;` +
      `container-type:size;place-content:center;gap:var(--gap,0);` +
      `background-color:hsl(var(--hue) var(--sat) var(--light)/var(--alpha));` +
      `background-image:var(--grain,none);` +
      `border-radius:var(--radius);` +
      `border:calc(var(--edge,0) * 1.5px) solid hsl(var(--hue) var(--sat) calc(var(--light) - 22%)/calc(var(--edge,0) * .9));` +
      `box-shadow:0 calc(var(--weight,0) * 3px) calc(var(--weight,0) * 7px) hsl(var(--hue) 30% 8%/calc(var(--weight,0) * .45));` +
      `outline:var(--ring,0) solid hsl(var(--hue) var(--sat) 96%/.7);outline-offset:-1px}`,
    // 결의 생김새. 재질마다 다르게 보이는 까닭이 여기다. 전부 결정적인 CSS 무늬다.
    `.m-band{--grain:repeating-linear-gradient(180deg,hsl(var(--hue) var(--sat) calc(var(--light) - 7%)/calc(var(--rough)*.55)) 0 3px,transparent 3px 7px)}`,
    `.m-wave{--grain:repeating-linear-gradient(100deg,hsl(var(--hue) var(--sat) calc(var(--light) + 9%)/calc(var(--rough)*.9)) 0 2px,transparent 2px 9px)}`,
    `.m-speck{--grain:radial-gradient(hsl(var(--hue) var(--sat) calc(var(--light) - 9%)/calc(var(--rough)*.7)) .6px,transparent .7px);background-size:5px 5px}`,
    `.m-line{--grain:repeating-linear-gradient(90deg,hsl(var(--hue) var(--sat) calc(var(--light) - 10%)/calc(var(--rough))) 0 1px,transparent 1px 4px)}`,
    `.m-none{--grain:none}`,
    // --k 는 bind 로 걸린 값(0~1)을 크기로 옮긴 계수다. 없으면 1 이다.
    // 백분율은 제 칸에 대한 것이라 칸을 넘지 않는다.
    `.region{width:calc(100% * var(--k,1));height:calc(100% * var(--k,1))}`,
    `.mark{width:calc(82% * var(--k,1));height:calc(82% * var(--k,1))}`,
    `.path{width:calc(96% * var(--k,1));height:max(2px,calc(24% * var(--k,1)))}`,
    `.glyph{width:96%;max-height:100%;padding:0 1px}`,
    // 글자 층 (DECISIONS 21장: "지도의 지명처럼 또렷한 글자 층으로 별도 유지").
    // 칸 안에 끼워 넣지 않고 위에 겹쳐 띄운다. 그래서 칸이 작아도 글자는 줄어들지 않고,
    // 칸 밖으로 넘쳐도 읽힌다. 지도의 지명이 지형보다 커도 읽히는 것과 같다.
    // 겹칠 때를 위해 지도처럼 테두리(halo)를 두른다. 숨기지 않는다 (24-11·24-12 되돌림).
    `.t{position:absolute;left:50%;transform:translate(-50%,-50%);z-index:2;` +
      `pointer-events:none;white-space:nowrap;` +
      `font:600 clamp(${cfg.label.min_px}px,min(30cqh,26cqw),${cfg.label.max_px}px)/1.05 system-ui,sans-serif;` +
      `padding:0 ${cfg.label.pad}px;color:hsl(var(--hue,220) 30% 10%);` +
      `text-shadow:0 0 2px hsl(0 0% 100%/.95),0 0 4px hsl(0 0% 100%/.8)}`,
    // 중요 표시한 개체의 글자가 위로 온다. 겹치면 중요한 것이 읽혀야 한다.
    // 깊이마다 다른 높이. 0 은 위, 1 은 가운데, 2 는 아래, 3 이상은 더 아래.
    `.t-d0{top:14%}`,
    `.t-d1{top:50%}`,
    `.t-d2{top:86%}`,
    `.t-d3{top:104%}`,
    `.is-important .t{z-index:3}`,
    `.handle{width:calc(62% * var(--k,1));height:calc(62% * var(--k,1));cursor:pointer}`,
    // 인터랙션이 있는 곳엔 형태상 손잡이가 보여야 한다 (DECISIONS 22장).
    // 어떤 손 동작인지에 따라 쥐는 자리가 다르게 보인다.
    `[data-gesture]{cursor:grab;outline:1.5px dashed hsl(var(--hue) var(--sat) 94%/.55);outline-offset:1px}`,
    `[data-gesture="turn"]{border-radius:50%}`,
    `[data-gesture="pull"],[data-gesture="push"]{box-shadow:inset 0 -2px 0 hsl(var(--hue) var(--sat) 94%/.5)}`,
    `[data-gesture="drag-along"]{box-shadow:inset -2px 0 0 hsl(var(--hue) var(--sat) 94%/.5)}`,
    `.flow{width:calc(92% * var(--k,1));height:max(2px,calc(36% * var(--k,1)));opacity:var(--open,1)}`,
    `.is-selected{outline:2px solid hsl(0 0% 100%/.85);outline-offset:-2px}`,
    `.is-important::after{content:"";position:absolute;right:3px;top:3px;width:6px;height:6px;` +
      `border-radius:50%;background:hsl(0 0% 100%/.9)}`,
    `@media(prefers-reduced-motion:no-preference){.flow{animation:beat var(--beat,2400ms) ease-in-out infinite}}`,
    `@keyframes beat{0%,100%{opacity:var(--open,1)}50%{opacity:calc(var(--open,1)*.55)}}`,
    // 창 크기는 카메라를 맞출 때만 쓴다. 공간 자체는 무한 좌표다.
    `/* viewports: ${Object.keys(cfg.viewports).join(', ')} */`,
  ].join('\n');
}

/** 한 판 전체를 문자열로. 브라우저에 띄워 재 볼 수 있게 한다. */
export function documentHtml(
  entities: readonly RenderEntity[],
  layout: RenderLayout,
  view: View,
  ctx: RenderContext,
): string {
  const cfg = ctx.cfg;
  const byId = new Map(layout.placed.map((p) => [p.id, p]));
  const cam = view.camera;
  // 카메라: 내용의 가운데를 창의 가운데로 옮기고 배율을 건다.
  const tx = view.viewport.w / 2 - cam.x * cam.scale;
  const ty = view.viewport.h / 2 - cam.y * cam.scale;
  const ordered = [...entities].sort((a, b) => a.id.localeCompare(b.id));
  const body = ordered
    .map((e) => {
      const p = byId.get(e.id);
      if (!p) return '';
      const m = measure(e.expression, cfg, boundsFor(e.expression, cfg, ctx));
      return entityHtml(e, { x: p.x, y: p.y, w: p.w || m.w, h: p.h || m.h }, ctx);
    })
    .join('');
  return [
    '<!doctype html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    `<meta name="viewport" content="width=${view.viewport.w},initial-scale=1">`,
    `<style>${baseCss(cfg)}</style></head><body>`,
    `<div id="space" style="transform:translate(${n3(tx)}px,${n3(ty)}px) scale(${n3(cam.scale)})">`,
    body,
    '</div></body></html>',
  ].join('');
}
