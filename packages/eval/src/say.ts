/**
 * 관문 4 — 말로 고치기 (DECISIONS 12장 4번: "선택 + 말하기로 해당 개체만 바뀌는가").
 *
 * 재는 것은 다섯이다.
 *   1. **원문 보존**  사람이 한 말이 글자 그대로 남아 있나 (원칙 8)
 *   2. **알아들음**   알아들어야 할 말을 알아들었나 / 못 알아들을 말에 지어내지 않았나
 *   3. **그 개체만**  말한 개체 말고 다른 개체의 HTML 이 **글자 그대로** 같나  ← 관문 4의 핵심
 *   4. **요청 지킴**  보여달라고 한 것이 걸렸나, 빼달라고 한 것이 빠졌나
 *   5. **되돌아감**   되돌리면 직전 화면과 글자 그대로 같나
 */
import { loadConfig, seedFormSpec, seedsFor, type Expression, type Seed } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import {
  applyAsks,
  constraintIssues,
  constraintText,
  listen,
  type Said,
} from '@genesis/listen';
import { entityHtml, documentHtml, type RenderEntity } from '@genesis/render';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SayCase {
  id: string;
  target: string;
  words: string;
  expect: string;
}

export interface SayRow {
  id: string;
  words: string;
  read: string;
  target: string | null;
  asks: string[];
  dropped: string[];
  kept_words: boolean;
  understood: boolean;
  only_target: boolean;
  ask_met: boolean;
  undone: boolean | null;
  note: string;
}

const AT = '2026-12-08T00:00:00.000Z';

/** 개체 하나만 다시 발현한다. 다른 개체는 손대지 않는다 — 그것이 관문 4다. */
async function reexpress(
  cfg: ReturnType<typeof loadConfig>,
  caller: ModelCaller,
  ent: RenderEntity,
  env: Record<string, number | string>,
  shapeOpts: { maxPaths: number; maxDepth: number; scanArrayItems: number },
  constraintNote: string,
  seedId: string | null,
): Promise<Expression | null> {
  const shape = describeShape(ent.data, shapeOpts);
  const expr = ent.expression;
  // 다른 씨앗으로 가라는 요청이면 같은 행위의 **다음** 씨앗을 엔진이 고른다 (원칙 2: 정해진 차례).
  const sameAct = seedsFor(cfg.seeds.seeds, env, expr.act);
  const seed: Seed | undefined =
    seedId !== null
      ? (sameAct.find((s) => s.id !== seedId) ?? sameAct[0])
      : undefined;
  const parents =
    seed !== undefined
      ? [{ gene_id: seed.id, act: seed.act, form_spec: seedFormSpec(seed) }]
      : [{ gene_id: 'current', act: expr.act, form_spec: expr as unknown as Record<string, unknown> }];
  const out = await express(cfg, caller, {
    act_hint: expr.act,
    data_shape: shape,
    binds: bindPaths(shape),
    environment: env,
    parents,
    adapt_axes: [],
    utterance: constraintNote,
  });
  return out.expression;
}

export async function runSay(caller: ModelCaller, biome: string, view: string) {
  const cfg = loadConfig();
  const dir = join(cfg.root, 'fixtures', 'portal');
  const all = JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as Record<string, unknown>;
  const plan = JSON.parse(readFileSync(join(dir, 'portal.json'), 'utf8')) as {
    sections: { id: string; source: string; act: string }[];
  };
  const cases = (
    JSON.parse(readFileSync(join(cfg.root, 'fixtures', 'say', 'words.json'), 'utf8')) as {
      cases: SayCase[];
    }
  ).cases;
  const env = cfg.biomes.biomes[biome] as Record<string, number | string>;
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };
  const viewport = cfg.render.viewports[view] ?? cfg.render.viewports['phone']!;
  const rctx = { cfg: cfg.render, design: cfg.design };
  const pos = { x: 0, y: 0, w: viewport.w, h: 200 };

  // --- 바탕 화면 하나를 먼저 만든다 (포털과 같은 ①~⑥) ---
  const entities: RenderEntity[] = [];
  const seedOf = new Map<string, string>();
  for (const sec of plan.sections) {
    const data = all[sec.source];
    if (data === undefined) continue;
    const shape = describeShape(data, shapeOpts);
    const seed =
      seedsFor(cfg.seeds.seeds, env, sec.act, undefined)[0] ??
      cfg.seeds.seeds.find((s) => s.act === sec.act);
    if (!seed) continue;
    const out = await express(cfg, caller, {
      act_hint: sec.act,
      data_shape: shape,
      binds: bindPaths(shape),
      environment: env,
      parents: [{ gene_id: seed.id, act: seed.act, form_spec: seedFormSpec(seed) }],
      adapt_axes: [],
    });
    if (!out.expression) continue;
    entities.push({ id: sec.id, expression: out.expression, data, shape, title: sec.id });
    seedOf.set(sec.id, seed.id);
  }

  const snap = (es: RenderEntity[]): Map<string, string> =>
    new Map(es.map((e) => [e.id, entityHtml(e, pos, rctx)]));

  const rows: SayRow[] = [];
  const history: RenderEntity[][] = [entities.map((e) => ({ ...e }))];
  let now = entities;

  for (const c of cases) {
    const before = snap(now);
    const binds = bindPaths(describeShape(all[plan.sections.find((s) => s.id === c.target)?.source ?? ''], shapeOpts));
    const heard = await listen(
      cfg,
      caller,
      {
        words: c.words,
        entities: now.map((e) => ({ id: e.id, title: e.title })),
        selected: c.target,
        binds,
      },
      AT,
    );
    const said: Said | null = heard.said;
    const asks = said?.asks ?? [];
    const understood = c.expect === 'none' ? asks.length === 0 : asks.some((a) => a.kind === c.expect);
    let onlyTarget = true;
    let askMet = true;
    let undone: boolean | null = null;
    let note = heard.error ?? '';

    if (said && asks.length > 0 && said.target !== null) {
      const idx = now.findIndex((e) => e.id === said.target);
      if (idx >= 0) {
        const applied = applyAsks(cfg, now[idx]!.expression, asks);
        let next = now.map((e) => ({ ...e }));
        if (applied.undo) {
          const prev = history.length > 1 ? history[history.length - 2]! : history[0]!;
          next = prev.map((e) => ({ ...e }));
          undone =
            entityHtml(next[idx]!, pos, rctx) ===
            entityHtml(prev[idx]!, pos, rctx);
        } else {
          if (applied.expression) next[idx] = { ...next[idx]!, expression: applied.expression };
          if (applied.constraint) {
            const got = await reexpress(
              cfg,
              caller,
              next[idx]!,
              env,
              shapeOpts,
              constraintText(applied.constraint),
              applied.reseed ? (seedOf.get(said.target) ?? null) : null,
            );
            if (got) {
              next[idx] = { ...next[idx]!, expression: got };
              askMet = constraintIssues(applied.constraint, got).length === 0;
            } else {
              askMet = false;
              note = note || '다시 발현하지 못했다';
            }
          }
        }
        const after = snap(next);
        // **관문 4의 핵심**: 말한 개체 말고는 글자 하나 달라지면 안 된다.
        for (const [id, html] of after) {
          if (id === said.target) continue;
          if (before.get(id) !== html) onlyTarget = false;
        }
        history.push(next.map((e) => ({ ...e })));
        if (history.length > cfg.principles.say.history) history.shift();
        now = next;
      }
    }

    rows.push({
      id: c.id,
      words: c.words,
      read: said?.read ?? '',
      target: said?.target ?? null,
      asks: asks.map((a) => a.kind + (a.path ? `:${a.path}` : a.dir ? `:${a.dir}` : '')),
      dropped: heard.dropped.map((d) => `${d.ask.kind}(${d.why})`),
      kept_words: said?.words === c.words,
      understood,
      only_target: onlyTarget,
      ask_met: askMet,
      undone,
      note,
    });
  }

  const html = documentHtml(now, undefined, { viewport, camera: { x: 0, y: 0, scale: 1 } }, rctx);
  return { rows, html, biome };
}
