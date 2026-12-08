/**
 * 관문 5 — 재현 (DECISIONS 12장 5번: "중요 표시는 같게, 나머지는 비슷하게 재발현되는가").
 *
 * 원칙 7: **표현형은 저장하지 않는다. 예외는 중요 표시 개체의 마지막 구성안뿐이다.**
 * 그래서 다시 그릴 때 두 길이 갈린다.
 *   - 중요 표시 → 저장해 둔 구성안을 그대로 쓴다. **모델을 부르지 않는다.** 글자 그대로 같다.
 *   - 나머지   → 지난번 구성안을 부모로 물려받아 다시 발현한다. 비슷하면 된다.
 *
 * "비슷하다" 를 느낌으로 재지 않는다. 세 가지를 센다 —
 *   ① 행위가 같은가  ② 데이터 경로를 얼마나 지켰나  ③ 자리를 얼마나 지켰나
 */
import { loadConfig, type Expression } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import { entityHtml, type RenderEntity } from '@genesis/render';
import { runPortal } from './portal.js';

export interface AgainRow {
  id: string;
  important: boolean;
  /** 중요 표시: HTML 이 글자 그대로 같은가 */
  same: boolean | null;
  /** 나머지: 행위가 같은가 */
  act_kept: boolean;
  /** 나머지: 데이터 경로 유지율 */
  path_kept: number;
  /** 나머지: 자리 유지율 */
  slot_kept: number;
  note: string;
}

const ratio = (kept: number, owed: number): number =>
  owed === 0 ? 1 : Math.round((kept / owed) * 1000) / 1000;

export async function runAgain(caller: ModelCaller, biome: string, view: string) {
  const cfg = loadConfig();
  const env = cfg.biomes.biomes[biome] as Record<string, number | string>;
  const viewport = cfg.render.viewports[view] ?? cfg.render.viewports['phone']!;
  const rctx = { cfg: cfg.render, design: cfg.design };
  const pos = { x: 0, y: 0, w: viewport.w, h: 200 };
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };

  // --- 1회차: 세계를 한 번 그린다 ---
  const first = await runPortal(caller, biome, view);
  const was = first.entities;

  // 중요 표시 개체의 마지막 구성안만 들고 간다 (원칙 7의 **유일한** 예외).
  const kept = new Map<string, Expression>();
  for (const e of was) if (e.important) kept.set(e.id, e.expression);

  // --- 2회차: 같은 환경에서 다시 그린다 ---
  const rows: AgainRow[] = [];
  const now: RenderEntity[] = [];
  for (const e of was) {
    if (e.important) {
      // 저장해 둔 것을 그대로 쓴다. 모델을 부르지 않으므로 흔들릴 데가 없다.
      const back = { ...e, expression: kept.get(e.id)! };
      now.push(back);
      rows.push({
        id: e.id,
        important: true,
        same: entityHtml(back, pos, rctx) === entityHtml(e, pos, rctx),
        act_kept: true,
        path_kept: 1,
        slot_kept: 1,
        note: '저장해 둔 구성안을 그대로 썼다',
      });
      continue;
    }
    // 지난번 구성안을 **부모로** 물려받아 다시 발현한다 (원칙 2: 같은 입력에 다시 부르지 않고 물려받는다).
    const shape = describeShape(e.data, shapeOpts);
    const out = await express(cfg, caller, {
      act_hint: e.expression.act,
      data_shape: shape,
      binds: bindPaths(shape),
      environment: env,
      parents: [
        { gene_id: `${e.id}-was`, act: e.expression.act, form_spec: e.expression as unknown as Record<string, unknown> },
      ],
      adapt_axes: [],
    });
    const got = out.expression;
    if (!got) {
      rows.push({
        id: e.id,
        important: false,
        same: null,
        act_kept: false,
        path_kept: 0,
        slot_kept: 0,
        note: '다시 발현하지 못했다',
      });
      continue;
    }
    now.push({ ...e, expression: got });
    const owedPaths = new Set(e.expression.bind.map((b) => b.path));
    const gotPaths = new Set(got.bind.map((b) => b.path));
    const owedSlots = e.expression.form.map((f) => f.slot).sort();
    const gotSlots = new Set(got.form.map((f) => f.slot));
    rows.push({
      id: e.id,
      important: false,
      same: entityHtml({ ...e, expression: got }, pos, rctx) === entityHtml(e, pos, rctx),
      act_kept: got.act === e.expression.act,
      path_kept: ratio([...owedPaths].filter((p) => gotPaths.has(p)).length, owedPaths.size),
      slot_kept: ratio(owedSlots.filter((s) => gotSlots.has(s)).length, owedSlots.length),
      note: out.source,
    });
  }
  return { rows, biome, entities: now };
}
