/**
 * 포털 시안: 여러 곳에서 모인 한 사람의 하루를 **한 화면**으로 뽑는다 (1막, DECISIONS 2장 가).
 *
 * 절차는 열 걸음 중 ①~⑥ 이다. 손으로 그리지 않는다.
 *   ① 환경을 읽는다      어느 기기·얼마나 급한가
 *   ② 씨앗을 고른다      그 환경에 맞는 1세대 조상 (원리 1 적응의 최소형)
 *   ③ 모델이 개선안을 낸다  씨앗을 부모로 받아 이 자료에 맞춘다
 *   ④ 검사한다           양식·금칙어·관계를 떨어뜨리지 않았나
 *   ⑤⑥ 번역한다          구성안 -> 보통 UI
 */
import { collect, asData, type Source } from '@genesis/collect';
import { biomeOf, loadConfig, dataShapes, seedFormSpec, seedsFor, type Seed } from '@genesis/core';
import { bindPaths, describe as describeShape, express, type ModelCaller } from '@genesis/express';
import { documentHtml, type RenderEntity } from '@genesis/render';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface PortalSection {
  id: string;
  source: string;
  act: string;
  /** 사람이 "이건 건드리지 마라" 고 표시한 것. 다시 그릴 때 글자 그대로 같아야 한다(원칙 7). */
  important?: boolean;
}

export interface PortalStep {
  section: string;
  source: string;
  act: string;
  seed: string;
  seedSource: string;
  form: number;
  relations: number;
  binds: string[];
  attempts: number;
  result: string;
  /** 시도마다 걸린 검사. 왜 되돌렸는지 남긴다(원칙 3). */
  issues: string[][];
}

export interface PortalResult {
  html: string;
  steps: PortalStep[];
  biome: string;
  /** 못 가져온 곳과 그 까닭. 숨기지 않는다. */
  missed: string[];
  /** 그려진 개체들. 관문 5(재현)가 이것을 받아 다시 그린다. */
  entities: RenderEntity[];
}

export async function runPortal(caller: ModelCaller, biome: string, view: string): Promise<PortalResult> {
  const cfg = loadConfig();
  const dir = join(cfg.root, 'fixtures', 'portal');
  // ⓪ 수집 — 설정에 적힌 곳에서 모아온다. 손으로 넣은 파일도 수집의 한 갈래다.
  //    못 가져온 곳은 그 묶음이 없는 것으로 둔다. 화면 전체가 비지 않는다.
  const gathered = await collect(cfg.sources.sources as Source[], { root: cfg.root });
  const all = asData(gathered);
  const missed = gathered.filter((g) => g.data === null);
  const plan = JSON.parse(readFileSync(join(dir, 'portal.json'), 'utf8')) as {
    sections: PortalSection[];
  };
  const env = biomeOf(cfg, biome);
  const shapeOpts = {
    maxPaths: cfg.principles.express.max_bind_paths,
    maxDepth: cfg.principles.express.max_shape_depth,
    scanArrayItems: cfg.principles.express.scan_array_items,
  };

  const entities: RenderEntity[] = [];
  const steps: PortalStep[] = [];
  let n = 0;

  for (const sec of plan.sections) {
    const data = all[sec.id] ?? all[sec.source];
    if (data === undefined) continue;
    const shape = describeShape(data, shapeOpts);
    // ② 그 환경 **그리고 그 자료**에 맞는 씨앗 가운데 이 행위의 것을 고른다(24-28).
    //    자료에 한도가 없으면 막대를 쓰는 씨앗은 뽑히지 않는다.
    const shapes = dataShapes(shape);
    const seed: Seed | undefined =
      seedsFor(cfg.seeds.seeds, env, sec.act, shapes, cfg.elements.data_shapes)[0] ??
      seedsFor(cfg.seeds.seeds, env, sec.act)[0] ??
      cfg.seeds.seeds.find((s) => s.act === sec.act);
    if (!seed) continue;
    // ③④ 모델이 씨앗을 부모로 받아 이 자료에 맞춘다. 어긋나면 엔진이 되돌린다.
    const out = await express(cfg, caller, {
      act_hint: sec.act,
      data_shape: shape,
      binds: bindPaths(shape),
      environment: env,
      parents: [{ gene_id: seed.id, act: seed.act, form_spec: seedFormSpec(seed) }],
      adapt_axes: [],
    });
    const e = out.expression;
    steps.push({
      section: sec.id,
      source: sec.source,
      act: sec.act,
      seed: seed.id,
      seedSource: seed.source,
      form: e?.form.length ?? 0,
      relations: (e?.relations ?? []).length,
      binds: (e?.bind ?? []).map((b) => `${b.channel}<-${b.path}`),
      attempts: out.attempts.length,
      result: out.source,
      issues: out.attempts.map((a) => (a.error ? [a.error.slice(0, 200)] : a.issues.map((i) => `${i.code}: ${i.message.slice(0, 160)}`))),
    });
    if (!e) continue;
    // 묶음마다 제 자료를 들고 간다. 한 화면에 여러 곳의 자료가 모인다.
    entities.push({
      id: `${String(n).padStart(2, '0')}-${sec.id}`,
      expression: e,
      data,
      shape,
      title: sec.id,
      ...(sec.important ? { important: true } : {}),
    });
    n++;
  }

  // ⑤⑥ 번역: 위에서 아래로 흐르는 보통 화면 하나.
  const viewport = cfg.render.viewports[view] ?? cfg.render.viewports['phone']!;
  const html = documentHtml(entities, { viewport }, {
    cfg: cfg.render,
    design: cfg.design,
  });
  return { html, steps, biome, missed: missed.map((g) => `${g.id}: ${g.why}`), entities };
}
