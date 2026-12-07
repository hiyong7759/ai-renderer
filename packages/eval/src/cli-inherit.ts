/** M1 상속 연속성 실행기: pnpm eval:inherit [--cases 01-spend] [--repeat 2] [--concurrency 4] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@genesis/core';
import { anthropicCaller } from '@genesis/express';
import { parseInheritArgs, runInherit } from './inherit.js';

const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
const mark = (got: number, need: number): string => (got >= need ? '통과' : '미달');

async function main() {
  const cfg = loadConfig();
  const args = parseInheritArgs(process.argv.slice(2), cfg);
  if (!process.env['ANTHROPIC_API_KEY']) {
    console.error('ANTHROPIC_API_KEY 가 없다. 클라우드 환경 설정의 환경변수에 넣고 새 세션에서 다시 돌린다.');
    process.exitCode = 2;
    return;
  }
  const { report, pass } = await runInherit(anthropicCaller(cfg), args);

  const dir = join(cfg.root, args.out);
  mkdirSync(dir, { recursive: true });
  const stamp = report.at.replace(/[:.]/g, '-');
  writeFileSync(join(dir, `inherit-${stamp}.json`), JSON.stringify(report, null, 2));
  writeFileSync(join(dir, 'latest-inherit.json'), JSON.stringify(report, null, 2));

  const m = report.metrics;
  const g = report.gates;
  console.log('');
  console.log(`모델 ${report.versions.model} / 프롬프트 ${report.versions.prompt} / effort ${report.versions.effort}`);
  console.log(`부모 기후대 ${report.setup.parent_biome} -> 자식 ${report.setup.child_biomes.join(', ')} × ${report.setup.repeat}회`);
  console.log(`창세 ${m.born}/${m.seeds}건 성공, 자식 ${m.children_valid}/${m.children}건 성공`);
  console.log('');
  console.log(`행위 유지       ${pct(m.act_kept)}  (기준 ${pct(g.act_kept.need)})  ${mark(m.act_kept, g.act_kept.need)}`);
  console.log(`데이터 경로 유지 ${pct(m.bind_path_kept)}  (기준 ${pct(g.bind_path_kept.need)})  ${mark(m.bind_path_kept, g.bind_path_kept.need)}`);
  console.log(`그리기 단위 유지 ${pct(m.primitive_kept)}  (기준 ${pct(g.primitive_kept.need)})  ${mark(m.primitive_kept, g.primitive_kept.need)}`);
  console.log(`포함 관계 유지   ${pct(m.tree_edge_kept)}  (기준 ${pct(g.tree_edge_kept.need)})  ${mark(m.tree_edge_kept, g.tree_edge_kept.need)}`);
  console.log('');
  console.log(`부모와 핵심 구조가 같은 비율 ${pct(m.unchanged_share)}  (기준 아님, 관찰용)`);
  console.log(`지각 값이 움직인 비율 ${pct(m.perception_moved_share)} / 평균 이동폭 ${m.perception_shift.toFixed(3)}`);
  const ig = report.inert_gate;
  console.log(`아무것도 안 바꾼 자식 ${pct(ig.got)}  (상한 ${pct(ig.allow)})  ${ig.got <= ig.allow ? '통과' : '미달'}`);
  console.log(`자식 실패 ${m.failed_children}건`);
  console.log(`토큰 입력 ${report.totals.input_tokens} 출력 ${report.totals.output_tokens}`);
  console.log(`결과: ${pass ? '상속 연속성 통과' : '상속 연속성 미달'}`);
  console.log(`기록: ${join(dir, 'latest-inherit.json')}`);
  process.exitCode = pass ? 0 : 1;
}

await main();
