/**
 * 눈으로 보기: 구성안을 실제 브라우저에 띄워 그림으로 남긴다.
 * 통과·미달을 가리는 평가가 아니라 "사람이 보기에 어떤가" 를 보려는 도구다.
 * 모델을 부르지 않는다. 구성안은 파일에서 읽는다.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fitCamera, layout, loadConfig, validateExpression, type Expression } from '@genesis/core';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { documentHtml, measureAll } from '@genesis/render';
import { loadFixtures } from './fixtures.js';

interface Entry {
  fixture: string;
  key: string;
  expression: Expression;
}

interface PageLike {
  setContent(html: string, opts?: { waitUntil?: string }): Promise<void>;
  screenshot(opts: { path: string }): Promise<unknown>;
  $$eval<T>(selector: string, fn: (nodes: Element[]) => T): Promise<T>;
  close(): Promise<void>;
}
interface BrowserLike {
  newPage(opts?: {
    viewport?: { width: number; height: number };
    deviceScaleFactor?: number;
  }): Promise<PageLike>;
  close(): Promise<void>;
}

export async function runPreview(file: string, outDir: string, viewName: string) {
  const cfg = loadConfig();
  const r = cfg.render;
  const entries = JSON.parse(readFileSync(file, 'utf8')) as Entry[];
  const fixtures = new Map(loadFixtures(cfg.root).map((f) => [f.id, f]));
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };

  const byFixture = new Map<string, Entry[]>();
  for (const e of entries) {
    (byFixture.get(e.fixture) ?? byFixture.set(e.fixture, []).get(e.fixture)!).push(e);
  }

  mkdirSync(outDir, { recursive: true });
  const viewport = r.viewports[viewName];
  if (!viewport) throw new Error(`보는 창 "${viewName}" 이 render.yaml 에 없다`);

  const require_ = createRequire(import.meta.url);
  const { chromium } = require_('playwright') as {
    chromium: { launch(): Promise<BrowserLike> };
  };
  const browser = await chromium.launch();
  const lines: string[] = [];
  try {
    for (const [fixtureId, list] of [...byFixture.entries()].sort()) {
      const fixture = fixtures.get(fixtureId);
      if (!fixture) {
        lines.push(`${fixtureId}: 고정 세트를 찾지 못했다`);
        continue;
      }
      const shape = describeShape(fixture.data, shapeOpts);
      const ctx = { cfg: r, design: cfg.design, data: fixture.data, shape };
      const vctx = { elements: cfg.elements, binds: bindPaths(shape), maxPrimitives: 24 };

      // 개체를 하나씩 크게 본다. 여럿을 한 판에 띄우면 작아서 아무것도 안 보인다.
      for (const [i, entry] of list.entries()) {
      const entities = [{ id: `${fixtureId}-${i}`, expression: entry.expression }];
      const bad = entities.filter((e) => !validateExpression(e.expression, vctx).ok).length;

      const boxes = measureAll(entities, r, ctx);
      const laid = layout(boxes, [], r.layout);
      const camera = fitCamera(laid.bounds, viewport, {
        margin: r.camera.margin,
        precision: r.layout.precision,
      });
      const html = documentHtml(
        entities,
        { placed: laid.placed, camera },
        { viewport, camera },
        ctx,
      );

      const page = await browser.newPage({
        viewport: { width: viewport.w, height: viewport.h },
        deviceScaleFactor: 2,
      });
      await page.setContent(html, { waitUntil: 'load' });
      const innerClipped = await page.$$eval('.e', (nodes: Element[]) => {
        let n = 0;
        for (const e of nodes) {
          const eb = e.getBoundingClientRect();
          for (const u of Array.from(e.querySelectorAll('.u'))) {
            const ub = u.getBoundingClientRect();
            if (!ub.width || !ub.height) continue;
            if (
              ub.right > eb.right + 0.5 ||
              ub.bottom > eb.bottom + 0.5 ||
              ub.left < eb.left - 0.5 ||
              ub.top < eb.top - 0.5
            ) {
              n++;
              break;
            }
          }
        }
        return n;
      });
      const shot = join(outDir, `${fixtureId}-${i}-${viewName}.png`);
      await page.screenshot({ path: shot });
      await page.close();

      const e = entry.expression;
      lines.push(
        `${fixtureId.padEnd(11)} ${String(i)}  행위 ${e.act.padEnd(8)} 형태 ${String(e.form.length).padStart(2)}  ` +
          `연결 ${String(e.bind.length).padStart(2)}  배율 ${camera.scale}  속잘림 ${innerClipped}  어긋남 ${bad}`,
      );
      lines.push(`              ${e.bind.map((b) => `${b.channel}<-${b.path}`).join(' / ')}`);
      lines.push(`              ${shot}`);
      }
    }
  } finally {
    await browser.close();
  }
  return lines;
}
