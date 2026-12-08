/** 씨앗 평가: pnpm eval:seed [--biome phone_quick] */
import { loadConfig } from '@genesis/core';
import { anthropicCaller } from '@genesis/express';
import { mkdirSync, writeFileSync } from 'node:fs';
import { codeStamp } from './stamp.js';
import { join } from 'node:path';
import { runSeed } from './seed.js';

const argv = process.argv.slice(2);
const get = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const cfg = loadConfig();
const caller = anthropicCaller(cfg, { apiKey: process.env['GENESIS_ANTHROPIC_KEY'] });
const biome = get('biome');
const report = await runSeed(caller, biome ? [biome] : undefined);
const mark = (ok: boolean): string => (ok ? '통과' : '미달');

console.log('');
console.log(`씨앗 ${report.version} / 돌린 수 ${report.rows.length}`);
for (const r of report.rows) {
  console.log(
    `  ${r.biome.padEnd(13)} ${r.seed.padEnd(14)} 형태 ${String(r.form).padStart(2)}  ` +
      `관계 ${r.relations}(물려줄 것 ${r.owed})  연결 ${String(r.binds).padStart(2)}  ${r.source}` +
      (r.kept ? '' : '  ← 관계 떨어뜨림'),
  );
  // 되돌림이 났으면 **왜** 났는지 바로 아래 적는다. 자가 이유를 말해야 고칠 수 있다(24-37).
  if (r.source === 'fallback_parent' || r.source === 'retry') {
    for (const why of [...new Set(r.issues)].slice(0, 3)) console.log(`      └ ${why}`);
  }
}
const g = report.gates;
console.log('');
console.log(`관계 이어받음   ${g.relations_kept.got}/${g.relations_kept.need}  ${mark(g.relations_kept.got === g.relations_kept.need)}`);
console.log(`데이터에 닿음   ${g.data_bound.got}/${g.data_bound.need}  ${mark(g.data_bound.got === g.data_bound.need)}`);
console.log(`되돌림 없음     ${g.no_fallback.got}/${g.no_fallback.need}  ${mark(g.no_fallback.got === g.no_fallback.need)}`);
console.log(`행위 덮음       ${g.acts_covered.got}/${g.acts_covered.need}  ${mark(g.acts_covered.got === g.acts_covered.need)}`);
// 첫 시도 성공률 — 문턱은 아니다. 세 번 걸려 겨우 통과한 세계와 한 번에 통과한 세계를 구분해 보이려고(4차 검증).
const first = report.rows.filter((r) => r.source === 'model').length;
console.log(`첫 시도 성공   ${first}/${report.rows.length}  (진단)`);
console.log(`결과: ${report.pass ? '씨앗 통과' : '씨앗 미달'}`);

const dir = join(cfg.root, 'out', 'eval');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'latest-seed.json'), JSON.stringify({ stamp: codeStamp(cfg.root), ...report }, null, 2));
console.log(`기록: ${join(dir, 'latest-seed.json')}`);
process.exitCode = report.pass ? 0 : 1;
