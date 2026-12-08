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
        ? `글자그대로 ${r.same ? '같음' : '다름'}` +
          `  (다시 물었으면 ${r.would_drift === null ? '못 물어봄' : r.would_drift ? '달라졌다' : '그대로였다'})`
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
// 이 줄만 보면 아무것도 증명하지 못한다 — 저장본을 그대로 쓰니 같을 수밖에 없다.
// 옆에 **무엇을 막고 있는지**를 같이 적는다 (24-32).
const drifted = marked.filter((r) => r.would_drift === true).length;
// **0이면 통과가 아니라 "못 쟀음" 이다** — 중요 표시가 무엇을 막는지 못 쟀다는 뜻이다(24-36).
console.log(
  `${pad('  └ 막은 흔들림', 16)} ${drifted}/${marked.length}  ` +
    (drifted > 0
      ? '(다시 물었으면 이만큼 달라졌다 — 중요 표시가 그걸 막았다)'
      : '**못 쟀음** (다시 물어도 그대로였다 — 막는 것이 있는지 알 수 없다)'),
);
console.log(`${pad('행위 유지', 16)} ${plain.filter((r) => r.act_kept).length}/${plain.length}  (기준 전부)  ${act ? '통과' : '미달'}`);
console.log(`${pad('경로 유지', 16)} ${n3(path)}  (기준 ${g.bind_path_kept})  ${path >= g.bind_path_kept ? '통과' : '미달'}`);
console.log(`${pad('자리 유지', 16)} ${n3(slot)}  (기준 ${g.primitive_kept})  ${slot >= g.primitive_kept ? '통과' : '미달'}`);
const pass = same && act && path >= g.bind_path_kept && slot >= g.primitive_kept;
// 흔들림이 0인 회차는 **"중요 표시 같음" 칸을 잰 것이 아니다.** 통과라고 부르지 않는다.
const measured = drifted > 0;
console.log(
  `결과: ${!pass ? '관문 5 미달' : measured ? '관문 5 통과' : '관문 5 — 통과하되 중요 표시는 못 쟀음'}`,
);

mkdirSync(join(cfg.root, 'out', 'eval'), { recursive: true });
writeFileSync(
  join(cfg.root, 'out', 'eval', 'latest-again.json'),
  JSON.stringify({ version: 'again-0.1', rows, pass }, null, 2),
);
console.log(`기록: ${join(cfg.root, 'out', 'eval', 'latest-again.json')}`);
if (!pass) process.exitCode = 1;
