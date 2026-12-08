/** 관문 5 (재현) 를 잰다. 모델을 부른다. */
import { loadConfig } from '@genesis/core';
import { anthropicCaller } from '@genesis/express';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgain } from './again.js';

const arg = (name: string, dflt: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : dflt;
};

const cfg = loadConfig();
const caller = anthropicCaller(cfg, { apiKey: process.env['GENESIS_ANTHROPIC_KEY'] });
const biome = arg('biome', 'phone_quick');
const view = arg('view', 'phone');
const { rows } = await runAgain(caller, biome, view);

const pad = (s: string, n: number): string => {
  let w = 0;
  for (const ch of s) w += /[ᄀ-퟿＀-￯]/.test(ch) ? 2 : 1;
  return s + ' '.repeat(Math.max(0, n - w));
};
console.log(`\n관문 5 — 재현 (${biome}/${view})\n`);
for (const r of rows) {
  console.log(
    `  ${pad(r.id, 8)} ${r.important ? '중요표시' : '그냥    '} ` +
      (r.important
        ? `글자그대로 ${r.same ? '같음' : '다름'}`
        : `행위 ${r.act_kept ? '같음' : '다름'}  경로 ${r.path_kept}  자리 ${r.slot_kept}  (${r.note})`),
  );
}

const marked = rows.filter((r) => r.important);
const plain = rows.filter((r) => !r.important);
const g = cfg.principles.inherit.gates;
const same = marked.every((r) => r.same === true);
const act = plain.every((r) => r.act_kept);
const path = plain.length === 0 ? 1 : plain.reduce((a, r) => a + r.path_kept, 0) / plain.length;
const slot = plain.length === 0 ? 1 : plain.reduce((a, r) => a + r.slot_kept, 0) / plain.length;
// 중요 표시는 타협 없다(문턱). 나머지는 상속 관문과 같은 기준으로 잰다.
const n3 = (x: number) => Math.round(x * 1000) / 1000;
console.log('');
console.log(`${pad('중요표시 같음', 16)} ${marked.filter((r) => r.same).length}/${marked.length}  (기준 전부)  ${same ? '통과' : '미달'}`);
console.log(`${pad('행위 유지', 16)} ${plain.filter((r) => r.act_kept).length}/${plain.length}  (기준 전부)  ${act ? '통과' : '미달'}`);
console.log(`${pad('경로 유지', 16)} ${n3(path)}  (기준 ${g.bind_path_kept})  ${path >= g.bind_path_kept ? '통과' : '미달'}`);
console.log(`${pad('자리 유지', 16)} ${n3(slot)}  (기준 ${g.primitive_kept})  ${slot >= g.primitive_kept ? '통과' : '미달'}`);
const pass = same && act && path >= g.bind_path_kept && slot >= g.primitive_kept;
console.log(`결과: ${pass ? '관문 5 통과' : '관문 5 미달'}`);

mkdirSync(join(cfg.root, 'out', 'eval'), { recursive: true });
writeFileSync(
  join(cfg.root, 'out', 'eval', 'latest-again.json'),
  JSON.stringify({ version: 'again-0.1', rows, pass }, null, 2),
);
console.log(`기록: ${join(cfg.root, 'out', 'eval', 'latest-again.json')}`);
if (!pass) process.exitCode = 1;
