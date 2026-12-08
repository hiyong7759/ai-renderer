/** 포털 시안 뽑기: pnpm portal [--biome phone_quick] [--view phone] */
import { loadConfig } from '@genesis/core';
import { anthropicCaller } from '@genesis/express';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runPortal } from './portal.js';
import { codeStamp } from './stamp.js';

const argv = process.argv.slice(2);
const get = (n: string): string | undefined => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const cfg = loadConfig();
const caller = anthropicCaller(cfg, { apiKey: process.env['GENESIS_ANTHROPIC_KEY'] });
const biome = get('biome') ?? 'phone_quick';
const view = get('view') ?? 'phone';
const r = await runPortal(caller, biome, view);

console.log('');
console.log(`포털 시안 / 기후대 ${r.biome} / 보는 창 ${view}`);
// 못 가져온 곳은 숨기지 않는다. 그 묶음이 없는 것으로 두고 까닭을 말한다.
for (const m of r.missed) console.log(`  못 가져옴  ${m}`);
for (const s of r.steps) {
  console.log(
    `  ${s.section.padEnd(6)} 자료 ${s.source.padEnd(6)} 행위 ${s.act.padEnd(8)} ` +
      `씨앗 ${s.seed.padEnd(14)} 형태 ${String(s.form).padStart(2)} 관계 ${s.relations} ` +
      `연결 ${String(s.binds.length).padStart(2)} 시도 ${s.attempts} ${s.result}`,
  );
}
const dir = join(cfg.root, 'out', 'portal');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `${biome}-${view}.html`), r.html);
writeFileSync(join(dir, `${biome}-${view}.steps.json`), JSON.stringify(r.steps, null, 2));
// 의미 자(`pnpm eval:meaning`)가 모델을 다시 부르지 않고 읽도록 구성안과 자료를 남긴다.
writeFileSync(
  join(dir, `${biome}-${view}.entities.json`),
  JSON.stringify(
    {
      stamp: codeStamp(cfg.root),
      entities: r.entities.map((e) => ({ id: e.id, expression: e.expression, data: e.data, title: e.title })),
    },
    null,
    2,
  ),
);
const first = r.steps.filter((s) => s.result === 'model').length;
console.log(`  첫 시도 성공 ${first}/${r.steps.length} (진단)`);
console.log(`\n화면: ${join(dir, `${biome}-${view}.html`)}`);
