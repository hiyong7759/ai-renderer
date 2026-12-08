/**
 * 관문 2 — 의미 있게 그리는가: pnpm eval:meaning
 * 저장된 구성안(씨앗 자 `out/eval/latest-seed.json`, 포털 `out/portal/*.entities.json`)을
 * 다시 번역해 잰다. 모델을 부르지 않는다. 규칙은 meaning.ts 머리말.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, type Expression } from '@genesis/core';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { documentHtml } from '@genesis/render';
import { loadFixtures } from './fixtures.js';
import { measureMeaning, readableOf, type MeaningRow } from './meaning.js';

const cfg = loadConfig();
const shapeOpts = {
  maxPaths: cfg.principles.express.max_bind_paths,
  maxDepth: cfg.principles.express.max_shape_depth,
  scanArrayItems: cfg.principles.express.scan_array_items,
};
const viewport = cfg.render.viewports['phone']!;

function one(key: string, expression: Expression, data: unknown, title?: string): MeaningRow {
  const shape = describeShape(data, shapeOpts);
  const html = documentHtml(
    [{ id: key, expression, data, shape, ...(title ? { title } : {}) }],
    { viewport },
    { cfg: cfg.render, design: cfg.design },
  );
  return measureMeaning(key, html, expression, data, readableOf(bindPaths(shape), data));
}

const rows: MeaningRow[] = [];
const seedFile = join(cfg.root, 'out', 'eval', 'latest-seed.json');
if (existsSync(seedFile)) {
  const fx = new Map(loadFixtures(cfg.root).map((f) => [f.id, f.data]));
  const seed = JSON.parse(readFileSync(seedFile, 'utf8')) as {
    rows: { key: string; fixture: string; expression: Expression | null }[];
  };
  for (const r of seed.rows) {
    if (!r.expression) continue;
    rows.push(one(`씨앗 ${r.key}/${r.fixture}`, r.expression, fx.get(r.fixture)));
  }
}
const portalDir = join(cfg.root, 'out', 'portal');
if (existsSync(portalDir)) {
  for (const f of readdirSync(portalDir).filter((x) => x.endsWith('.entities.json')).sort()) {
    const ents = JSON.parse(readFileSync(join(portalDir, f), 'utf8')) as {
      id: string; expression: Expression; data: unknown; title?: string;
    }[];
    for (const e of ents) rows.push(one(`포털 ${f.replace('.entities.json', '')}/${e.id}`, e.expression, e.data, e.title));
  }
}

const unnamed = rows.filter((r) => !r.named);
const bars = rows.reduce((s, r) => s + r.bars, 0);
const barsOk = rows.reduce((s, r) => s + r.bars_with_value, 0);
const junk = rows.filter((r) => r.junk.length > 0);
const readable = rows.reduce((s, r) => s + r.readable, 0);
const shown = rows.reduce((s, r) => s + r.shown, 0);
const bare = rows.filter((r) => r.bare > 0);
const pass = rows.length > 0 && unnamed.length === 0 && barsOk === bars && junk.length === 0 && bare.length === 0;

const mark = (ok: boolean): string => (ok ? '통과' : '미달');
console.log(`잰 묶음        ${rows.length}개  (씨앗 자·포털에 저장된 구성안)`);
console.log(`이름 있음      ${rows.length - unnamed.length}/${rows.length}  ${mark(unnamed.length === 0)}`);
for (const r of unnamed) console.log(`  이름 없음  ${r.key}`);
console.log(`막대 곁 값     ${barsOk}/${bars}  ${mark(barsOk === bars)}`);
for (const r of rows.filter((x) => x.bars_with_value < x.bars)) console.log(`  값 없는 막대  ${r.key}`);
console.log(`헛글 없음      ${rows.length - junk.length}/${rows.length}  ${mark(junk.length === 0)}`);
for (const r of junk) console.log(`  헛글  ${r.key}: ${r.junk.slice(0, 4).join(', ')}`);
console.log(`숫자에 이름     ${rows.length - bare.length}/${rows.length}  ${mark(bare.length === 0)}`);
for (const r of bare) console.log(`  숫자뿐인 줄  ${r.key}: ${r.bare}줄`);
console.log(`드러남(진단)   ${shown}/${readable}  읽을 거리 가운데 글자로 걸린 것`);
console.log(`결과: ${pass ? '의미 통과' : '의미 미달'}`);
const out = join(cfg.root, 'out', 'eval', 'latest-meaning.json');
writeFileSync(out, JSON.stringify({ pass, rows }, null, 2));
console.log(`기록: ${out}`);
process.exitCode = pass ? 0 : 1;
