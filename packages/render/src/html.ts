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
  const parts = [
    `--hue:${n3(hue)}`,
    `--sat:${n3(m.sat)}%`,
    `--light:${n3(light)}%`,
    `--alpha:${n3(alpha)}`,
    `--gap:${n3(cfg.perception.density_gap * (1 - density))}px`,
    `--ring:${n3(emphasis * cfg.perception.emphasis_ring)}px`,
    `--open:${n3(cfg.perception.opening_min + (1 - cfg.perception.opening_min) * opening)}`,
    `--beat:${n3(cfg.perception.motion_ms * (1.5 - motion))}ms`,
  ];
  return parts.join(';');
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
 * 안쪽은 격자로 나눈다.
 * 백분율로 겹쳐 놓으면 형제가 둘만 되어도 부모를 넘쳐 잘린다. 칸을 나누면 언제나 맞는다.
 * 칸 수는 조각 수에서 결정적으로 나온다.
 */
function gridStyle(count: number): string {
  if (count <= 0) return '';
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return `display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)`;
}

function renderItems(
  expr: Expression,
  parent: string | undefined,
  ctx: RenderContext,
  bounds: Map<string, Bound[]>,
): string {
  return childrenOf(expr, parent)
    .map((item) => renderItem(expr, item, ctx, bounds))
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
): string {
  const cfg = ctx.cfg;
  const map = cfg.primitive[item.primitive] ?? { tag: 'div', cls: 'mark' };
  const radius = (item.shape && cfg.shape[item.shape]) ?? cfg.shape['soft'] ?? '0px';
  const align = (item.anchor && cfg.anchor[item.anchor]) ?? 'center';
  const mine = bounds.get(item.id);
  const times = repeatCount(mine);
  const inner = renderItems(expr, item.id, ctx, bounds);
  const innerGrid = gridStyle(drawnCount(expr, item.id, bounds));
  const grip = item.primitive === 'handle' ? ' data-grip="1"' : '';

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
    const label = labelAt(mine, i);
    // 글자는 언제나 같은 틀에 담는다. 그냥 넣으면 좁은 칸에서 글자 단위로 줄바꿈된다.
    const body = label === null ? inner : `<i class="t">${esc(label)}</i>` + inner;
    const nth = times > 1 ? ` data-nth="${i}"` : '';
    out.push(
      `<${map.tag} class="u ${map.cls}" data-id="${esc(item.id)}"${nth} style="${esc(style)}"${grip}>` +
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
  });
  const style = [
    `left:${n3(pos.x - pos.w / 2)}px`,
    `top:${n3(pos.y - pos.h / 2)}px`,
    `width:${n3(pos.w)}px`,
    `height:${n3(pos.h)}px`,
    perceptionStyle(expr.perception as Record<string, number | undefined>, undefined, cfg),
    gridStyle(drawnCount(expr, undefined, bounds)),
  ]
    .filter(Boolean)
    .join(';');
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  return (
    `<div class="e ${flags}" data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}" style="${esc(style)}">` +
    renderItems(expr, undefined, ctx, bounds) +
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
    `.u{min-width:0;min-height:0;max-width:100%;max-height:100%;place-self:center;container-type:size;` +
      `place-content:center;gap:var(--gap,0);` +
      `background:hsl(var(--hue) var(--sat) var(--light)/var(--alpha));` +
      `border-radius:var(--radius);` +
      `outline:var(--ring,0) solid hsl(var(--hue) var(--sat) 96%/.7);outline-offset:-1px}`,
    // --k 는 bind 로 걸린 값(0~1)을 크기로 옮긴 계수다. 없으면 1 이다.
    // 백분율은 제 칸에 대한 것이라 칸을 넘지 않는다.
    `.region{width:calc(100% * var(--k,1));height:calc(100% * var(--k,1))}`,
    `.mark{width:calc(82% * var(--k,1));height:calc(82% * var(--k,1))}`,
    `.path{width:calc(96% * var(--k,1));height:max(2px,calc(24% * var(--k,1)))}`,
    `.glyph{width:96%;max-height:100%;padding:0 1px}`,
    // 글자 틀: 칸보다 길면 끊지 않고 줄여 보여준다.
    `.t{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;` +
      `font:600 clamp(4px,min(26cqh,22cqw),13px)/1.1 system-ui,sans-serif;` +
      `color:hsl(var(--hue,220) 24% 12%);text-align:center}`,
    `.u:has(>.t){padding:0 1px}`,
    // 읽히지 않을 글자는 보이지 않는 편이 낫다. "저…" 한 글자는 뜻을 전하지 못하고
    // 형태만 어지럽힌다. 칸이 글자를 담을 만큼일 때에만 드러낸다.
    `@container (max-width:26px){.t{display:none}}`,
    `@container (max-height:15px){.t{display:none}}`,
    `.handle{width:calc(62% * var(--k,1));height:calc(62% * var(--k,1));cursor:pointer}`,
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
