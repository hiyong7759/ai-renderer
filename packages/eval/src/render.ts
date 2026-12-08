/**
 * M2 평가: 진짜 브라우저에 띄워 통과 기준을 잰다 (SPEC 10).
 * 통과 기준 (2026-12-08 바뀜, DECISIONS 24-23): 보통 UI 로 번역하기로 하면서
 * 무한 캔버스를 전제한 "겹침·잘림" 이 뜻을 잃었다. 세로로 흐르는 화면에서 아래로 넘치는 것은
 * 잘림이 아니라 스크롤이다. 그 대신 보통 UI 가 지켜야 할 것을 잰다:
 *   가로 넘침 0 (세로 스크롤은 정상), 글자 잘림 0, 최소 터치 크기 지킴,
 *   같은 입력이면 같은 HTML, 폰·데스크톱 2종.
 *
 * 문자열을 들여다보지 않고 Chromium 이 실제로 잡은 네모를 읽는다.
 * 모델을 부르지 않는다. 구성안은 고정 세트에서 결정적으로 만든다.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  fitCamera,
  layout,
  loadConfig,
  sha256,
  type Expression,
  type GenesisConfig,
} from '@genesis/core';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { documentHtml, measureAll, tokenValue, type RenderEntity } from '@genesis/render';
import { loadFixtures } from './fixtures.js';

/**
 * 쓰는 만큼만 적은 브라우저 타입.
 * Playwright 와 짝이 맞는 브라우저는 이 환경에 이미 깔려 있다. 다시 설치하면 그 브라우저를
 * 못 찾으므로 의존성에 넣지 않는다. 전역에 있어 ESM import 로는 찾지 못하니 CJS 로 부른다.
 */
interface PageLike {
  $$eval<T>(selector: string, fn: (nodes: Element[]) => T): Promise<T>;
  setContent(html: string, opts?: { waitUntil?: string }): Promise<void>;
  close(): Promise<void>;
}
interface BrowserLike {
  newPage(opts?: { viewport?: { width: number; height: number }; deviceScaleFactor?: number }): Promise<PageLike>;
  close(): Promise<void>;
}
interface PlaywrightLike {
  chromium: { launch(opts?: Record<string, unknown>): Promise<BrowserLike> };
}

/** 브라우저가 실제로 잡은 네모. */
interface Rect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface RenderArgs {
  count: number;
  out: string;
}

export function parseRenderArgs(argv: string[]): RenderArgs {
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return { count: Number(get('count') ?? 24), out: get('out') ?? 'out/eval' };
}

const SLOTS = [
  'ground', 'edge', 'head', 'over', 'name', 'note', 'value', 'tag',
  'sign', 'face', 'count', 'here', 'track', 'fill', 'grip', 'rule',
] as const;
const PRIMITIVES = ['region', 'mark', 'path', 'glyph', 'handle', 'flow'] as const;
const SHAPES = ['round', 'soft', 'sharp', 'line', 'free'] as const;
const MATERIALS = ['ground', 'water', 'sky', 'paper', 'glass', 'thread'] as const;

/**
 * 구성안을 결정적으로 만든다. 모양을 정하려는 것이 아니라
 * 렌더러가 다뤄야 할 구조의 폭(중첩 깊이, 항목 수, 지각 값)을 고루 덮으려는 것이다.
 * 세계의 모습은 여기서 나오지 않는다 (CLAUDE.md 시안 규칙).
 */
export function syntheticExpression(
  seed: number,
  cfg: GenesisConfig,
  binds: readonly string[] = [],
): Expression {
  const h = sha256(`m2/${seed}`);
  // 해시는 32바이트다. 그보다 뒤를 읽으면 NaN 이 되므로 돌려 쓴다.
  const byte = (i: number): number => {
    const k = ((i % 32) + 32) % 32;
    return parseInt(h.slice(k * 2, k * 2 + 2), 16);
  };
  const pick = <T,>(xs: readonly T[], i: number): T => xs[byte(i) % xs.length]!;
  const u = (i: number): number => Math.round((byte(i) / 255) * 100) / 100;

  const itemCount = 1 + (byte(0) % 6);
  const form: Expression['form'] = [];
  for (let i = 0; i < itemCount; i++) {
    const parentIndex = i === 0 ? -1 : byte(10 + i) % i;
    form.push({
      id: `f${i}`,
      primitive: pick(PRIMITIVES, 1 + i),
      slot: pick(SLOTS, 40 + i),
      ...(i === 0 ? {} : { parent: `f${parentIndex}` }),
      shape: pick(SHAPES, 20 + i),
      material: pick(MATERIALS, 25 + i),
      perception: { size: u(2 + i), density: u(6 + i) },
    });
  }
  // 데이터 경로를 결에 건다. 여기가 "데이터가 형태를 만든다" 가 실제로 걸리는 자리다.
  const channels = ['size', 'warmth', 'distance', 'density', 'opening', 'motion', 'text'] as const;
  const bind: Expression['bind'] = [];
  if (binds.length > 0) {
    const howMany = 1 + (byte(31) % Math.min(3, binds.length));
    for (let i = 0; i < howMany; i++) {
      bind.push({
        primitive_id: form[byte(32 + i) % form.length]!.id,
        path: binds[byte(35 + i) % binds.length]!,
        channel: channels[byte(38 + i) % channels.length]!,
      });
    }
  }

  const acts = cfg.elements.acts;
  // 관계: 형제 둘을 정해진 자리에서 골라 잇는다. 같은 씨앗이면 늘 같다(원칙 2).
  const relKinds = cfg.elements.relations;
  const relations =
    form.length >= 2
      ? [
          {
            from: form[byte(41) % form.length]!.id,
            to: form[byte(44) % form.length]!.id,
            kind: relKinds[byte(47) % relKinds.length]!,
          },
        ]
      : [];
  return {
    act: acts[byte(30) % acts.length]!,
    form,
    bind,
    relations,
    perception: {
      size: u(3),
      density: u(4),
      distance: u(5),
      warmth: u(6),
      emphasis: u(7),
      opening: u(8),
      motion: u(9),
      texture: u(11),
    },
    genes_used: [],
  };
}

export async function runRender(args: RenderArgs) {
  const cfg = loadConfig();
  const r = cfg.render;

  // 고정 세트의 진짜 데이터를 쓴다. 데이터가 없으면 형태가 아무것도 드러내지 못한다.
  const fixture = loadFixtures(cfg.root)[0];
  if (!fixture) throw new Error('fixtures 가 비어 있다');
  const shape = describeShape(fixture.data, {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  });
  const binds = bindPaths(shape);

  const entities: RenderEntity[] = Array.from({ length: args.count }, (_, i) => ({
    id: `e${String(i).padStart(3, '0')}`,
    expression: syntheticExpression(i, cfg, binds),
    selected: i === 0,
    important: i === 1,
  }));
  const ctx = { cfg: r, design: cfg.design, data: fixture.data, shape };

  const boxes = measureAll(entities, r, ctx);
  const relations = entities.slice(1).map((e, i) => ({
    id: `rel${String(i).padStart(3, '0')}`,
    world_id: 'm2',
    from: entities[i]!.id,
    to: e.id,
    kind: 'contain',
    strength: 1,
  }));
  const laid = layout(boxes, relations, r.layout);

  // 같은 입력 좌표 100% 동일: 입력 순서를 뒤집어도 같아야 한다.
  const reversed = layout([...boxes].reverse(), [...relations].reverse(), r.layout);
  const coordsStable = JSON.stringify(reversed.placed) === JSON.stringify(laid.placed);

  const require_ = createRequire(import.meta.url);
  const { chromium } = require_('playwright') as PlaywrightLike;
  const browser = await chromium.launch();
  const views: Record<string, unknown> = {};
  let overlapTotal = 0;
  let clipTotal = 0;
  let innerClipTotal = 0;
  let htmlStable = true;

  try {
    for (const [name, viewport] of Object.entries(r.viewports)) {
      const camera = fitCamera(laid.bounds, viewport, {
        margin: r.camera.margin,
        precision: r.layout.precision,
      });
      const view = { viewport, camera };
      const html = documentHtml(entities, { placed: laid.placed, camera }, view, ctx);
      if (documentHtml(entities, { placed: laid.placed, camera }, view, ctx) !== html) {
        htmlStable = false;
      }

      const page = await browser.newPage({
        viewport: { width: viewport.w, height: viewport.h },
        deviceScaleFactor: 1,
      });
      await page.setContent(html, { waitUntil: 'load' });
      const rects = (await page.$$eval('.e', (nodes: Element[]) =>
        nodes.map((el: Element) => {
          const b = el.getBoundingClientRect();
          return {
            id: (el as HTMLElement).dataset['entity'] ?? '',
            left: b.left,
            top: b.top,
            right: b.right,
            bottom: b.bottom,
          };
        }),
      )) as Rect[];
      // 글자 잘림: 글자가 제 칸을 넘쳐 읽히지 않는지. (DECISIONS 21장 — 정확한 값 읽기 보장)
      // 줄여 보이는 것(...)은 잘림으로 본다. 끝까지 읽히지 않기 때문이다.
      const innerClipped = (await page.$$eval('.e', (nodes: Element[]) => {
        const bad: string[] = [];
        for (const e of nodes) {
          const id = (e as HTMLElement).dataset['entity'] ?? '';
          for (const k of Array.from(e.querySelectorAll('.k'))) {
            if (k.scrollWidth > k.clientWidth + 1) {
              bad.push(`${id}/${(k.closest('[data-id]') as HTMLElement | null)?.dataset['id'] ?? '?'}`);
              break;
            }
          }
        }
        return bad;
      })) as string[];

      // 가로 넘침: 보통 화면은 세로로만 흐른다. 가로로 넘치면 읽을 수 없다.
      const sideOverflow = (
        (await page.$$eval('html', (nodes: Element[]) => [
          nodes[0]!.scrollWidth - nodes[0]!.clientWidth,
        ])) as number[]
      )[0]!;

      // 최소 터치 크기: 누를 수 있는 것이 손가락보다 작으면 안 된다.
      // 기준값은 **디자인 시스템 토큰**에서 읽는다 — 저장소 쪽에서 짓지 않는다(24-26).
      const tapMin = Number(
        String(tokenValue(cfg.design.tokens as never, 'size-touch') ?? '44px').replace('px', ''),
      );
      const tapSizes = (await page.$$eval('[data-gesture],.rw-grip', (nodes: Element[]) =>
        nodes.map((n: Element) => {
          const b = n.getBoundingClientRect();
          return { id: (n as HTMLElement).dataset['id'] ?? '?', w: b.width, h: b.height };
        }),
      )) as { id: string; w: number; h: number }[];
      const tooSmall = tapSizes
        .filter((t) => t.w > 0 && t.h > 0 && t.h < tapMin - 0.5)
        .map((t) => t.id);

      await page.close();

      // 겹침은 세로로 흐르는 화면에서는 브라우저가 알아서 막는다. 가로 넘침만 센다.
      const overlaps = tooSmall; // 이름은 아래 기록에서 바꿔 쓴다
      const clipped = sideOverflow > 1 ? [`가로로 ${Math.round(sideOverflow)}px 넘침`] : [];

      overlapTotal += tooSmall.length;
      clipTotal += clipped.length;
      innerClipTotal += innerClipped.length;
      views[name] = {
        viewport,
        camera,
        drawn: rects.length,
        overlaps: overlaps.length,
        overlap_pairs: overlaps.slice(0, 10),
        clipped: clipped.length,
        clipped_ids: clipped.slice(0, 10),
        inner_clipped: innerClipped.length,
        inner_clipped_ids: innerClipped.slice(0, 10),
        html_bytes: html.length,
      };
    }
  } finally {
    await browser.close();
  }

  const drawnAll = Object.values(views).every(
    (v) => (v as { drawn: number }).drawn === entities.length,
  );

  const report = {
    at: new Date().toISOString(),
    kind: 'render' as const,
    versions: { render: r.version, elements: cfg.elements.version, fixture: fixture.id },
    args,
    gates: {
      tap_too_small: { need: 0, got: overlapTotal },
      side_overflow: { need: 0, got: clipTotal },
      text_clipped: { need: 0, got: innerClipTotal },
      coords_stable: { need: true, got: coordsStable },
      html_stable: { need: true, got: htmlStable },
      all_drawn: { need: true, got: drawnAll },
      viewports: { need: 2, got: Object.keys(r.viewports).length },
    },
    bounds: laid.bounds,
    views,
    placed: laid.placed,
  };

  const pass =
    overlapTotal === 0 &&
    clipTotal === 0 &&
    innerClipTotal === 0 &&
    coordsStable &&
    htmlStable &&
    drawnAll &&
    Object.keys(r.viewports).length >= 2;

  const dir = join(cfg.root, args.out);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'latest-render.json'), JSON.stringify(report, null, 2));

  return { report, pass, dir };
}
