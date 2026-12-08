/** 관문 1 평가 실행기: pnpm eval:gen [--biomes a,b] [--repeat 5] [--cases 01-spend] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '@genesis/core';
import { anthropicCaller } from '@genesis/express';
import { parseArgs, runGen } from './gen.js';

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = loadConfig();
  if (!process.env['ANTHROPIC_API_KEY']) {
    console.error('ANTHROPIC_API_KEY 가 없다. 클라우드 환경 설정의 환경변수에 넣고 새 세션에서 다시 돌린다.');
    process.exitCode = 2;
    return;
  }
  const caller = anthropicCaller(cfg);
  const { report, pass } = await runGen(caller, args);

  const dir = join(cfg.root, args.out);
  mkdirSync(dir, { recursive: true });
  const stamp = report.at.replace(/[:.]/g, '-');
  writeFileSync(join(dir, `gen-${stamp}.json`), JSON.stringify(report, null, 2));
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(report, null, 2));

  const m = report.metrics;
  console.log('');
  console.log(`모델 ${report.versions.model} / 프롬프트 ${report.versions.prompt} / 이상향 ${report.versions.ideal}`);
  console.log(`입력 ${report.totals.units}건 × ${args.repeat}회 = ${report.totals.runs}회`);
  console.log(`스키마 유효율   ${pct(m.schema_valid_rate)}  (기준 95%)`);
  console.log(`반복 일치율     ${pct(m.repeat_consistency)}  (진단용, 통과 기준 아님 — 안정성은 pnpm eval:inherit)`);
  console.log(`금지 어휘       ${m.forbidden_hits}건  (기준 0)`);
  console.log(`재시도 후 성공  ${pct(m.final_ok_rate)} / 실패 ${m.failed_runs}회 / 평균 형태 ${m.avg_form_size.toFixed(1)}개`);
  console.log(`토큰 입력 ${report.totals.input_tokens} 출력 ${report.totals.output_tokens}`);
  if (Object.keys(report.issue_counts).length) console.log('어긋난 곳:', report.issue_counts);
  console.log(`결과: ${pass ? '관문 1 통과' : '관문 1 미달'}`);
  console.log(`기록: ${join(dir, 'latest.json')}`);
  process.exitCode = pass ? 0 : 1;
}


await main();
