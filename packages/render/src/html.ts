/**
 * 구성안 -> HTML/CSS 번역 (SPEC 6). AI 는 HTML/CSS 를 만들지 않는다 (절대원칙 8).
 * 같은 구성안이면 늘 같은 문자열이 나온다.
 */
import type { Expression, RenderConfig } from '@genesis/core';
import { measure, unit } from './measure.js';
import type { RenderEntity, RenderLayout, View } from './types.js';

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

function renderItems(expr: Expression, parent: string | undefined, cfg: RenderConfig): string {
  const children = expr.form.filter((f) =>
    parent === undefined ? f.parent === undefined : f.parent === parent,
  );
  // 고정 순서: id 사전순. 입력 순서가 달라도 같은 HTML 이 나온다.
  const ordered = [...children].sort((a, b) => a.id.localeCompare(b.id));
  return ordered.map((item) => renderItem(expr, item, cfg)).join('');
}

function renderItem(expr: Expression, item: FormItem, cfg: RenderConfig): string {
  const map = cfg.primitive[item.primitive] ?? { tag: 'div', cls: 'mark' };
  const radius = (item.shape && cfg.shape[item.shape]) ?? cfg.shape['soft'] ?? '0px';
  const align = (item.anchor && cfg.anchor[item.anchor]) ?? 'center';
  const style = [
    perceptionStyle(item.perception as Record<string, number | undefined> | undefined, item.material, cfg),
    `--radius:${radius}`,
    `--align:${align}`,
  ].join(';');
  const grip = item.primitive === 'handle' ? ' data-grip="1"' : '';
  const inner = renderItems(expr, item.id, cfg);
  return (
    `<${map.tag} class="u ${map.cls}" data-id="${esc(item.id)}" style="${esc(style)}"${grip}>` +
    inner +
    `</${map.tag}>`
  );
}

/** 개체 하나를 그 자리에 놓는다. 좌표는 배치가 준 것을 그대로 쓴다. */
export function entityHtml(
  entity: RenderEntity,
  pos: { x: number; y: number; w: number; h: number },
  cfg: RenderConfig,
): string {
  const expr = entity.expression;
  const style = [
    `left:${n3(pos.x - pos.w / 2)}px`,
    `top:${n3(pos.y - pos.h / 2)}px`,
    `width:${n3(pos.w)}px`,
    `height:${n3(pos.h)}px`,
    perceptionStyle(expr.perception as Record<string, number | undefined>, undefined, cfg),
  ].join(';');
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  return (
    `<div class="e ${flags}" data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}" style="${esc(style)}">` +
    renderItems(expr, undefined, cfg) +
    `</div>`
  );
}

export function baseCss(cfg: RenderConfig): string {
  return [
    `*{box-sizing:border-box;margin:0;padding:0}`,
    `html,body{width:100%;height:100%;overflow:hidden;background:hsl(220 12% 10%)}`,
    `#space{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:0 0}`,
    `.e{position:absolute;display:flex;align-items:center;justify-content:center;overflow:hidden}`,
    `.u{display:flex;align-items:var(--align,center);justify-content:center;gap:var(--gap,0);` +
      `background:hsl(var(--hue) var(--sat) var(--light)/var(--alpha));border-radius:var(--radius);` +
      `outline:var(--ring,0) solid hsl(var(--hue) var(--sat) 96%/.7);outline-offset:1px}`,
    `.e>.u{width:100%;height:100%;flex-wrap:wrap;align-content:center}`,
    `.u>.u{flex:0 1 auto;min-width:8px;min-height:8px;width:calc(42% - var(--gap,0));height:calc(42% - var(--gap,0))}`,
    `.region{width:100%;height:100%}`,
    `.mark{width:34%;height:34%}`,
    `.path{width:76%;height:max(2px,6%)}`,
    `.glyph{width:62%;height:16%}`,
    `.handle{width:26%;height:26%;cursor:pointer}`,
    `.flow{width:70%;height:10%;opacity:var(--open,1)}`,
    `.is-selected{outline:2px solid hsl(0 0% 100%/.85);outline-offset:2px}`,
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
  cfg: RenderConfig,
): string {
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
      const m = measure(e.expression, cfg);
      return entityHtml(e, { x: p.x, y: p.y, w: p.w || m.w, h: p.h || m.h }, cfg);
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
