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
import type { RenderEntity, RenderLayout, View } from './types.js';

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

/** 조각 하나가 내는 CSS 변수. 값은 전부 자료와 토큰에서 온다. */
function itemVars(item: FormItem, mine: readonly Bound[] | undefined, i: number, cfg: RenderConfig): string {
  const out: string[] = [];
  const shapeToken = item.shape ? cfg.shape[item.shape] : undefined;
  if (shapeToken) out.push(`--radius:${shapeToken.endsWith('px') ? shapeToken : `var(--${shapeToken})`}`);
  const fill = levelAt(mine, 'size', i) ?? levelAt(mine, 'density', i) ?? levelAt(mine, 'opening', i);
  if (fill !== null) out.push(`--fill:${n3(fill)}`);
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
  const inner = childrenOf(expr, parent)
    .map((item) => renderItem(expr, item, ctx, bounds, depth, parentTimes, parentIndex))
    .join('');
  if (!inner) return '';
  const axis = axisOf(expr, parent, ctx.cfg, bounds, parentTimes);
  return `<div class="${ctx.cfg.axis[axis] ?? ctx.cfg.axis['none']}">${inner}</div>`;
}

/** 조각 하나를 디자인 시스템 부품으로. 값이 여럿 걸려 있으면 그 수만큼 줄이 된다. */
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
  const map = cfg.primitive[item.primitive] ?? { tag: 'span', cls: 'rw-name' };
  const mine = bounds.get(item.id);
  const own = repeatCount(mine);
  // 목록의 줄 맞추기: 자식이 부모와 같은 수만큼 되풀이되면 같은 줄의 것이다.
  const paired = parentTimes > 1 && own === parentTimes;
  const times = paired ? 1 : own;
  const at = item.anchor ? ` data-at="${esc(item.anchor)}"` : '';
  // 인터랙션을 싣는다. 쥘 자리가 보여야 한다(DECISIONS 22장).
  const act = (expr.interactions ?? []).find((x) => x.primitive_id === item.id);
  const gesture = act ? ` data-gesture="${esc(act.gesture)}" data-effect="${esc(act.effect.kind)}"` : '';

  // 되풀이되는 조각은 **되풀이마다 한 줄**이다. 그러지 않으면 막대·값·막대·값 이
  // 한 통에 납작하게 쏟아져 어느 값이 어느 막대의 것인지 읽을 수 없다.
  const line = (html: string): string =>
    times > 1 ? `<div class="${cfg.axis['row']}">${html}</div>` : html;

  const out: string[] = [];
  for (let k = 0; k < times; k++) {
    const i = paired ? parentIndex : k;
    const inner = renderItems(expr, item.id, ctx, bounds, depth + 1, own, i);
    const label = labelAt(mine, i);
    const b = mine?.find((x) => x.channel === 'text');
    const tone = toneOf(mine, i, cfg);
    const style = itemVars(item, mine, i, cfg);
    const sty = style ? ` style="${esc(style)}"` : '';
    const id = ` data-id="${esc(item.id)}"${own > 1 ? ` data-nth="${i}"` : ''}`;
    const hasFill = levelAt(mine, 'size', i) !== null || levelAt(mine, 'density', i) !== null;

    if (map.cls === 'rw-group') {
      // 묶음은 막대를 그리지 않는다 — 막대는 양을 가진 것(mark·flow)의 몫이다.
      // 머리는 **가장 바깥 묶음**만 가진다. 안쪽에서 되풀이되는 묶음마다 머리가 생기면
      // 줄마다 제목이 붙은 꼴이 된다.
      const text =
        label === null
          ? ''
          : depth === 0
            ? `<h3 class="rw-head">${esc(label)}</h3>`
            : `<span class="rw-name">${esc(label)}</span>`;
      out.push(`<${map.tag} class="rw-group"${id}${at}${sty}${gesture}>${text}${inner}</${map.tag}>`);
    } else if (map.cls === 'rw-meter') {
      // 막대: 숫자도 같이 둔다. 막대만 있으면 정확히 못 읽는다 (디자인 시스템 Meter).
      // 조각마다 요소 하나는 반드시 나온다 — 구조를 들여다볼 수 있어야 한다.
      const bar = `<span class="rw-meter${tone}"${id}${sty}><i></i></span>`;
      const val = label === null ? '' : `<span class="rw-value"${at}>${esc(label)}</span>`;
      out.push(line((hasFill || label === null ? bar : '') + val + inner));
    } else if (map.cls === 'rw-rule') {
      out.push(`<div class="rw-rule"${id}></div>${inner}`);
    } else if (map.cls === 'rw-grip') {
      out.push(`<${map.tag} class="rw-grip"${id}${at}${sty}${gesture}>${esc(label ?? '')}</${map.tag}>${inner}`);
    } else {
      // 글자: 숫자면 값, 상태(온도가 걸린 것)면 꼬리표, 그 밖에는 이름.
      const cls = tone ? `rw-tag${tone}` : b?.numeric ? 'rw-value' : 'rw-name';
      out.push(
        line(
          `<${map.tag} class="${cls}"${id}${at}${sty}>${label === null ? '' : esc(label)}</${map.tag}>` +
            inner,
        ),
      );
    }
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
  const kind = (cfg.act[expr.act] ?? cfg.default_act).kind;
  const flags = [entity.selected ? 'is-selected' : '', entity.important ? 'is-important' : '']
    .filter(Boolean)
    .join(' ');
  const rels = (expr.relations ?? []).map((r) => `${r.kind}:${r.from}>${r.to}`).join(' ');
  return (
    `<section class="rw-group e k-${esc(kind)}${flags ? ` ${flags}` : ''}"` +
    ` data-entity="${esc(entity.id)}" data-act="${esc(expr.act)}"` +
    (rels ? ` data-rel="${esc(rels)}"` : '') +
    `>` +
    (entity.title ? `<h2 class="rw-head">${esc(entity.title)}</h2>` : '') +
    renderItems(expr, undefined, ctx, bounds, 0) +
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
export function documentHtml(
  entities: readonly RenderEntity[],
  _layout: RenderLayout | undefined,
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
