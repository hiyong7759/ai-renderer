/**
 * 관문 2 — 의미 있게 그리는가: pnpm eval:meaning
 * 저장된 구성안(씨앗 자 `out/eval/latest-seed.json`, 포털 `out/portal/*.entities.json`)을
 * 다시 번역해 잰다. 모델을 부르지 않는다. 규칙은 meaning.ts 머리말.
 *
 * **무엇을 쟀는지 먼저 확인한다**(4차 검증): 기록에 찍힌 도장이 지금 코드와 다르면 그 기록은
 * 지금 코드의 것이 아니므로 미달. 씨앗이나 포털 기록이 없어도 미달 — 0개를 재고 통과하지 않는다.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, type Expression } from '@genesis/core';
import { bindPaths, describe as describeShape } from '@genesis/express';
import { documentHtml } from '@genesis/render';
import { loadFixtures } from './fixtures.js';
import { measureMeaning, readableOf, type MeaningRow } from './meaning.js';
import { codeStamp } from './stamp.js';

const cfg = loadConfig();
const stamp = codeStamp(cfg.root);
const shapeOpts = {
  maxPaths: cfg.principles.express.max_bind_paths,
  maxDepth: cfg.principles.express.max_shape_depth,
  scanArrayItems: cfg.principles.express.scan_array_items,
};
const viewport = cfg.render.viewports['phone']!;
const minShown = cfg.principles.meaning.min_shown;

function one(key: string, expression: Expression, data: unknown, title?: string): MeaningRow {
  const shape = describeShape(data, shapeOpts);
  const html = documentHtml(
    [{ id: key, expression, data, shape, ...(title ? { title } : {}) }],
    { viewport },
    { cfg: cfg.render, design: cfg.design },
  );
  return measureMeaning(key, html, expression, data, readableOf(bindPaths(shape), data));
}

const problems: string[] = [];
const rows: MeaningRow[] = [];
let seedRows = 0;
let portalRows = 0;

const seedFile = join(cfg.root, 'out', 'eval', 'latest-seed.json');
if (!existsSync(seedFile)) problems.push('씨앗 기록이 없다 — pnpm eval:seed 를 먼저 돌린다');
else {
  const seed = JSON.parse(readFileSync(seedFile, 'utf8')) as {
    stamp?: string;
    rows: { key: string; fixture: string; expression: Expression | null }[];
  };
  if (seed.stamp !== stamp) problems.push(`씨앗 기록이 지금 코드의 것이 아니다 (기록 ${seed.stamp ?? '도장 없음'} / 지금 ${stamp})`);
  const fx = new Map(loadFixtures(cfg.root).map((f) => [f.id, f.data]));
  for (const r of seed.rows) {
    if (!r.expression) continue;
    rows.push(one(`씨앗 ${r.key}/${r.fixture}`, r.expression, fx.get(r.fixture)));
    seedRows++;
  }
}
const portalDir = join(cfg.root, 'out', 'portal');
const portalFiles = existsSync(portalDir)
  ? readdirSync(portalDir).filter((x) => x.endsWith('.entities.json')).sort()
  : [];
if (portalFiles.length === 0) problems.push('포털 기록이 없다 — pnpm portal 을 먼저 돌린다');
for (const f of portalFiles) {
  const rec = JSON.parse(readFileSync(join(portalDir, f), 'utf8')) as {
    stamp?: string;
    entities?: { id: string; expression: Expression; data: unknown; title?: string }[];
  };
  if (rec.stamp !== stamp) problems.push(`포털 기록 ${f} 가 지금 코드의 것이 아니다 (기록 ${rec.stamp ?? '도장 없음'} / 지금 ${stamp})`);
  for (const e of rec.entities ?? []) {
    rows.push(one(`포털 ${f.replace('.entities.json', '')}/${e.id}`, e.expression, e.data, e.title));
    portalRows++;
  }
}

const unnamed = rows.filter((r) => !r.named);
const bars = rows.reduce((s, r) => s + r.bars, 0);
const barsOk = rows.reduce((s, r) => s + r.bars_with_value, 0);
const mism = rows.filter((r) => r.bars_mismatch.length > 0);
const junk = rows.filter((r) => r.junk.length > 0);
const bare = rows.filter((r) => r.bare > 0);
const single = new Set(cfg.principles.meaning.single_text_acts);
const thin = rows.filter((r) => !single.has(r.act) && r.shown < Math.min(minShown, r.readable));
const readable = rows.reduce((s, r) => s + r.readable, 0);
const shown = rows.reduce((s, r) => s + r.shown, 0);
const pass =
  problems.length === 0 && seedRows > 0 && portalRows > 0 &&
  unnamed.length === 0 && barsOk === bars && mism.length === 0 &&
  junk.length === 0 && bare.length === 0 && thin.length === 0;

const mark = (ok: boolean): string => (ok ? '통과' : '미달');
console.log(`코드 도장      ${stamp}`);
for (const p of problems) console.log(`  기록 문제  ${p}`);
console.log(`잰 묶음        씨앗 ${seedRows} · 포털 ${portalRows}`);
console.log(`이름 있음      ${rows.length - unnamed.length}/${rows.length}  ${mark(unnamed.length === 0)}`);
for (const r of unnamed) console.log(`  이름 없음  ${r.key}`);
console.log(`막대 곁 값     ${barsOk}/${bars}  ${mark(barsOk === bars)}`);
for (const r of rows.filter((x) => x.bars_with_value < x.bars)) console.log(`  값 없는 막대  ${r.key}`);
console.log(`막대=값 같은 말 ${rows.length - mism.length}/${rows.length}  ${mark(mism.length === 0)}`);
for (const r of mism) console.log(`  다른 말  ${r.key}: ${r.bars_mismatch.join('; ')}`);
console.log(`헛글 없음      ${rows.length - junk.length}/${rows.length}  ${mark(junk.length === 0)}  (엔진이 식별자를 걷어낸 뒤를 잰다 — 엔진이 고장 나면 잡는 그물)`);
for (const r of junk) console.log(`  헛글  ${r.key}: ${r.junk.slice(0, 4).join(', ')}`);
console.log(`숫자에 이름    ${rows.length - bare.length}/${rows.length}  ${mark(bare.length === 0)}  (번역기가 이름을 붙인 뒤를 잰다 — 그물)`);
for (const r of bare) console.log(`  이름 없는 숫자  ${r.key}: ${r.bare}조각`);
console.log(`빈 카드 없음   ${rows.length - thin.length}/${rows.length}  ${mark(thin.length === 0)}  (묶음마다 읽을 거리 ${minShown}개 이상이 글로 선다)`);
for (const r of thin) console.log(`  빈 카드  ${r.key}: ${r.shown}/${r.readable}`);
console.log(`드러남(진단)   ${shown}/${readable}  읽을 거리 가운데 화면에 글로 선 것`);
console.log(`결과: ${pass ? '의미 통과' : '의미 미달'}`);
const dir = join(cfg.root, 'out', 'eval');
mkdirSync(dir, { recursive: true });
const out = join(dir, 'latest-meaning.json');
writeFileSync(out, JSON.stringify({ stamp, pass, problems, rows }, null, 2));
console.log(`기록: ${out}`);
process.exitCode = pass ? 0 : 1;
