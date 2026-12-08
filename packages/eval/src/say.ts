/**
 * 관문 4 — 말로 고치기 (DECISIONS 12장 4번: "선택 + 말하기로 해당 개체만 바뀌는가").
 *
 * **[2026-12-08 자를 고쳤다 — 24-32]** 처음 자는 느슨했다. 독립 검증 세션이 찾아낸 것:
 * 열쇠를 못 읽어 **모델 호출이 여덟 번 다 실패한 상태에서도 8/8 통과**가 나왔다.
 * 아무것도 안 바뀌면 "그 개체만 바뀌었다" 가 저절로 참이 되기 때문이다.
 * 세 군데를 고쳤다.
 *   ① **적용된 것만 센다.** 못 알아들어 아무것도 안 한 건은 분모에서 뺀다.
 *      그리고 **적용 건수가 기준에 못 미치면 통과가 아니다** — 다 실패하면 미달이다.
 *   ② **개체 하나씩이 아니라 화면 전체**를 견준다. 말하기 전후의 문서 HTML 에서
 *      대상 개체의 구간만 도려내고, **남은 글자가 하나라도 다르면 미달**이다.
 *      개체를 따로 그려 견주면 공유 상태가 새는 것을 못 잡는다.
 *   ③ **옆이 밀리는지도 잰다.** 진짜 브라우저에 띄워 대상 아닌 묶음들의 네모를 잰다.
 *      대상 **위쪽**은 꼼짝해선 안 되고, **아래쪽**은 크기가 같은 채로 **같은 만큼만**
 *      내려가야 한다. 한 묶음이 길어져 옆이 깨지는 것은 이것으로만 잡힌다.
 *
 * 재는 것 여섯.
 *   1. **원문 보존**  사람이 한 말이 글자 그대로 남아 있나 (원칙 8)
 *   2. **알아들음**   알아들어야 할 말을 알아들었나 / 못 알아들을 말에 지어내지 않았나
 *   3. **그 개체만**  화면 전체에서 대상 구간을 뺀 나머지가 글자 그대로 같나  ← 핵심
 *   4. **안 밀림**    대상 아닌 묶음의 네모가 제자리인가 (브라우저 실측)
 *   5. **요청 지킴**  보여달라고 한 것이 걸렸나, 빼달라고 한 것이 빠졌나
 *   6. **되돌아감**   되돌리면 그 개체가 직전 모습으로 돌아가나
 */
import { biomeOf, loadConfig, seedFormSpec, seedsFor, type Expression, type Seed } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import {
  applyAsks,
  constraintIssues,
  constraintText,
  listen,
  Past,
  type Said,
} from '@genesis/listen';
import { documentHtml, type RenderEntity } from '@genesis/render';
import { boxes, sameExceptShift } from './boxes.js';
import { asData, collect, type Source } from '@genesis/collect';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface SayCase {
  id: string;
  target: string;
  words: string;
  expect: string;
  /** 어느 경로를 집어야 하나. 갈래만 보면 엉뚱한 것을 집어도 통과한다(24-35). */
  path?: string;
  /** 경로가 하나로 정해지지 않을 때 — 이 아래면 맞다. "항목별로" 는 항목[] 아래 무엇이든 된다. */
  path_prefix?: string;
}

export interface SayRow {
  id: string;
  words: string;
  /** 알아들어야 할 갈래. `none` 이면 "못 알아듣는 것이 맞다" 는 뜻이다. */
  expect: string;
  read: string;
  target: string | null;
  asks: string[];
  dropped: string[];
  kept_words: boolean;
  understood: boolean;
  /**
   * **대상의 화면이 실제로 달라졌나.** "요청이 적용 경로를 탔나" 가 아니다(24-35).
   * 경로만 보면 아무 일도 안 일어난 요청이 통과로 세어진다 — 실제로 그랬다.
   */
  applied: boolean;
  /** 요청한 상태가 **이미** 화면에 있었다(보여 달란 것이 이미 보임 / 빼 달란 것이 이미 없음). 화면으로 확인한다 */
  already: boolean;
  only_target: boolean | null;
  no_shove: boolean | null;
  ask_met: boolean | null;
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
  // **수집을 거친다**(24-35). 전에는 `data.json` 을 직접 읽어서, 자료를 고쳐도
  // 자가 옛 자료를 보고 있었다 — 메일에 받은때를 넣었는데 못 봤다.
  const all = asData(await collect(cfg.sources.sources as Source[], { root: cfg.root }));
  const plan = JSON.parse(readFileSync(join(dir, 'portal.json'), 'utf8')) as {
    sections: { id: string; source: string; act: string }[];
  };
  const cases = (
    JSON.parse(readFileSync(join(cfg.root, 'fixtures', 'say', 'words.json'), 'utf8')) as {
      cases: SayCase[];
    }
  ).cases;
  const env = biomeOf(cfg, biome);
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
    const data = all[sec.id] ?? all[sec.source];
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

  const page = (es: RenderEntity[]): string =>
    documentHtml(es, { viewport }, rctx);

  /**
   * 화면 전체에서 **대상 개체의 구간만 도려낸** 나머지.
   * 개체를 따로 그려 견주면 공유 상태가 새는 것을 못 잡는다(24-32).
   */
  /** 대상 개체의 구간만. `rest` 의 짝이다. */
  const mine = (html: string, target: string): string => {
    const mark = `data-entity="${target}"`;
    const at = html.indexOf(mark);
    if (at < 0) return '';
    const open = html.lastIndexOf('<section', at);
    const nextAt = html.indexOf('data-entity="', at + mark.length);
    const close = nextAt < 0 ? html.lastIndexOf('</div></body>') : html.lastIndexOf('<section', nextAt);
    return html.slice(open, close);
  };

  const rest = (html: string, target: string): string => {
    const mark = `data-entity="${target}"`;
    const at = html.indexOf(mark);
    if (at < 0) return html;
    const open = html.lastIndexOf('<section', at);
    // 개체 묶음은 최상위라 다음 개체가 시작하는 곳까지가 그 구간이다.
    const nextAt = html.indexOf('data-entity="', at + mark.length);
    const close = nextAt < 0 ? html.lastIndexOf('</div></body>') : html.lastIndexOf('<section', nextAt);
    return html.slice(0, open) + html.slice(close);
  };

  const shots = await boxes.open();

  const rows: SayRow[] = [];
  // 걸음은 **개체마다** 쌓는다. 판 전체를 되감으면 말하지 않은 개체까지 돌아간다.
  const past = new Past<Expression>(cfg.principles.say.history);
  for (const e of entities) past.push(e.id, e.expression);
  let now = entities;

  for (const c of cases) {
    const beforeHtml = page(now);
    const beforeBoxes = await shots.measure(beforeHtml);
    const binds = bindPaths(describeShape(all[c.target], shapeOpts));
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
    // 갈래만이 아니라 **무엇을 두고 한 말인지**까지 맞아야 알아들은 것이다(24-35).
    const understood =
      c.expect === 'none'
        ? asks.length === 0
        : asks.some(
            (a) =>
              a.kind === c.expect &&
              (c.path === undefined || a.path === c.path) &&
              (c.path_prefix === undefined || (a.path ?? '').startsWith(c.path_prefix)),
          );
    let applied0 = false;
    let already = false;
    let drew = false;
    let onlyTarget: boolean | null = null;
    let noShove: boolean | null = null;
    let askMet: boolean | null = null;
    let undone: boolean | null = null;
    let note = heard.error ?? '';

    if (said && asks.length > 0 && said.target !== null) {
      const idx = now.findIndex((e) => e.id === said.target);
      if (idx >= 0) {
        // **이미 그런가** — 보여 달란 경로가 이미 글로 그려져 있거나, 빼 달란 경로가 이미 없다.
        // 포털 첫 그림은 모델이 그려 매번 다르므로 생긴다. 바꿀 것이 없으니 안 바꾸는 것이 맞다.
        // 다만 **화면(HTML)으로 확인**한다 — 말로만 "이미 됐다" 하면 빈 통과가 된다(24-32).
        const before = mine(beforeHtml, said.target);
        const drawnPath = (p: string): boolean =>
          now[idx]!.expression.bind.some(
            (b) => b.path === p && b.channel === 'text' && new RegExp(`data-id="${b.primitive_id}"[^>]*>[^<]+<`).test(before),
          );
        already =
          asks.length > 0 &&
          asks.every(
            (a) =>
              a.path !== undefined &&
              ((a.kind === 'show' && drawnPath(a.path)) || (a.kind === 'hide' && !drawnPath(a.path))),
          );
        const applied = applyAsks(cfg, now[idx]!.expression, asks);
        askMet = true;
        let next = now.map((e) => ({ ...e }));
        if (applied.undo) {
          const back = past.back(said.target);
          undone = back !== null;
          if (back) next[idx] = { ...next[idx]!, expression: back };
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
        const afterHtml = page(next);
        // **관문 4의 핵심**: 화면 전체에서 대상 구간을 뺀 나머지가 글자 그대로 같아야 한다.
        onlyTarget = rest(beforeHtml, said.target) === rest(afterHtml, said.target);
        // **대상이 정말 달라졌는가.** 이것이 "고침" 이다. 안 달라졌으면 아무 일도 안 한 것이다.
        drew = mine(beforeHtml, said.target) !== mine(afterHtml, said.target);
        applied0 = drew;
        // 그리고 **옆이 밀려서도 안 된다.** 진짜 브라우저에 띄워 네모를 잰다.
        noShove = sameExceptShift(beforeBoxes, await shots.measure(afterHtml), said.target);
        if (!applied.undo) past.push(said.target, next[idx]!.expression);
        now = next;
      }
    }

    rows.push({
      id: c.id,
      words: c.words,
      expect: c.expect,
      read: said?.read ?? '',
      target: said?.target ?? null,
      asks: asks.map((a) => a.kind + (a.path ? `:${a.path}` : a.dir ? `:${a.dir}` : '')),
      dropped: heard.dropped.map((d) => `${d.ask.kind}(${d.why})`),
      kept_words: said?.words === c.words,
      understood,
      applied: applied0 && drew,
      already: already && !drew,
      only_target: onlyTarget,
      no_shove: noShove,
      ask_met: askMet,
      undone,
      note,
    });
  }

  await shots.close();
  return { rows, html: page(now), biome };
}
