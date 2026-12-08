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
 *
 * **[2026-12-08 자를 고쳤다 — 24-32]** 독립 검증 세션의 지적:
 * "중요 표시가 글자 그대로 같은 건 **당연한 거 아닌가?** 저장본을 그대로 다시 넣고 비교하니까."
 * 맞는 말이다. 그 줄만 보면 **아무것도 증명하지 못한다.** 그래서 옆에 **진단 지표**를 붙였다 —
 * 같은 개체를 **모델에 다시 물어서** 저장본과 얼마나 달라지는지 잰다.
 * 그 "흔들림" 이 바로 중요 표시가 막아 주는 것이고, 흔들림이 0이면
 * 중요 표시는 지금 **막고 있는 것이 없다**(그것도 사실대로 적는다).
 */
import { biomeOf, loadConfig, type Expression } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import { entityHtml, type RenderEntity } from '@genesis/render';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runPortal } from './portal.js';

export interface AgainRow {
  id: string;
  important: boolean;
  /** 중요 표시: HTML 이 글자 그대로 같은가 (저장본을 그대로 쓰므로 **당연히 참이다**) */
  same: boolean | null;
  /**
   * 진단: 같은 개체를 모델에 **다시 물으면** 저장본과 달라지는가.
   * 이것이 중요 표시가 막아 주는 흔들림이다. null 이면 안 물어봤다는 뜻.
   */
  would_drift: boolean | null;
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
  const env = biomeOf(cfg, biome);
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
  // **파일에 쓰고 다시 읽는다.** 메모리 안에서만 주고받으면 "저장했다 불러왔다" 를
  // 한 번도 안 거치고 같다고 말하는 꼴이다(24-33, 검증 세션 지적).
  const store = join(cfg.root, 'out', 'again', 'kept.json');
  mkdirSync(dirname(store), { recursive: true });
  writeFileSync(
    store,
    JSON.stringify(
      Object.fromEntries(was.filter((e) => e.important).map((e) => [e.id, e.expression])),
      null,
      2,
    ),
  );
  const kept = new Map<string, Expression>(
    Object.entries(JSON.parse(readFileSync(store, 'utf8')) as Record<string, Expression>),
  );

  // --- 2회차: 같은 환경에서 다시 그린다 ---
  const rows: AgainRow[] = [];
  const now: RenderEntity[] = [];
  for (const e of was) {
    if (e.important) {
      // 저장해 둔 것을 그대로 쓴다. 모델을 부르지 않으므로 흔들릴 데가 없다.
      const back = { ...e, expression: kept.get(e.id)! };
      now.push(back);
      // **진단**: 안 지켰다면 어땠을지. 같은 개체를 모델에 다시 물어 본다.
      const shape2 = describeShape(e.data, shapeOpts);
      const other = await express(cfg, caller, {
        act_hint: e.expression.act,
        data_shape: shape2,
        binds: bindPaths(shape2),
        environment: env,
        parents: [
          {
            gene_id: `${e.id}-was`,
            act: e.expression.act,
            form_spec: e.expression as unknown as Record<string, unknown>,
          },
        ],
        adapt_axes: [],
      });
      const drift =
        other.expression === null
          ? null
          : entityHtml({ ...e, expression: other.expression }, pos, rctx) !==
            entityHtml(back, pos, rctx);
      rows.push({
        id: e.id,
        important: true,
        same: entityHtml(back, pos, rctx) === entityHtml(e, pos, rctx),
        would_drift: drift,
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
        would_drift: null,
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
      would_drift: null,
      act_kept: got.act === e.expression.act,
      path_kept: ratio([...owedPaths].filter((p) => gotPaths.has(p)).length, owedPaths.size),
      slot_kept: ratio(owedSlots.filter((s) => gotSlots.has(s)).length, owedSlots.length),
      note: out.source,
    });
  }
  return { rows, biome, entities: now };
}
