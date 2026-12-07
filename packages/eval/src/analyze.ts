/**
 * 일치율이 왜 낮은지 저장된 평가 결과로 따진다. 모델을 부르지 않는다.
 * 입력: out/eval/latest.json (records[].expression 가 들어 있어야 한다)
 */
import { readFileSync } from 'node:fs';
import type { Expression } from '@genesis/core';
import { bindKeys, bindPathKeys } from '@genesis/express';

interface Rec {
  key: string;
  run: number;
  expression: Expression | null;
}

const pct = (n: number): string => `${(n * 100).toFixed(1)}%`;
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** 5회에 걸친 집합들의 교집합·합집합 비율. 1 이면 매번 같은 집합이다. */
function overlap(sets: string[][]): { jaccard: number; core: number; union: number } {
  const union = new Set<string>();
  for (const s of sets) for (const v of s) union.add(v);
  const core = [...union].filter((v) => sets.every((s) => s.includes(v)));
  return { jaccard: union.size ? core.length / union.size : 1, core: core.length, union: union.size };
}

export function analyze(path: string): void {
  const report = JSON.parse(readFileSync(path, 'utf8')) as { records: Rec[] };
  const byKey = new Map<string, Rec[]>();
  for (const r of report.records) {
    if (!r.expression) continue;
    (byKey.get(r.key) ?? byKey.set(r.key, []).get(r.key)!).push(r);
  }
  const keys = [...byKey.keys()].sort();

  const pathJac: number[] = [];
  const pairJac: number[] = [];
  const primJac: number[] = [];
  const counts: number[] = [];
  const coreShare: number[] = [];
  let channelSame = 0;
  let channelTotal = 0;
  const rows: string[] = [];

  for (const key of keys) {
    const runs = byKey.get(key)!.sort((a, b) => a.run - b.run);
    // 평가 본체와 같은 정의를 쓴다. 각자 세면 두 수치가 비교되지 않는다.
    const paths = runs.map((r) => bindPathKeys(r.expression!));
    const pairs = runs.map((r) => bindKeys(r.expression!));
    const prims = runs.map((r) => [...new Set(r.expression!.form.map((f) => f.primitive))].sort());

    const op = overlap(paths);
    const oq = overlap(pairs);
    const or_ = overlap(prims);
    pathJac.push(op.jaccard);
    pairJac.push(oq.jaccard);
    primJac.push(or_.jaccard);
    for (const p of paths) counts.push(p.length);
    coreShare.push(op.union ? op.core / op.union : 1);

    // 같은 경로를 여러 번 썼을 때 결(channel)이 같았는지
    const byPath = new Map<string, Set<string>>();
    for (const r of runs) {
      for (const b of r.expression!.bind) {
        (byPath.get(b.path) ?? byPath.set(b.path, new Set()).get(b.path)!).add(b.channel);
      }
    }
    for (const [p, chans] of byPath) {
      const used = paths.filter((s) => s.includes(p)).length;
      if (used >= 2) {
        channelTotal++;
        if (chans.size === 1) channelSame++;
      }
    }

    rows.push(
      `  ${key.padEnd(26)} 경로 고정 ${String(op.core).padStart(2)}/${String(op.union).padStart(2)}` +
        `  (${pct(op.jaccard).padStart(6)})   자리·결까지 ${String(oq.core).padStart(2)}/${String(oq.union).padStart(2)}` +
        `  단위 ${String(or_.core).padStart(2)}/${String(or_.union).padStart(2)}`,
    );
  }

  console.log('# 일치율 원인 분석 (모델 호출 없음)\n');
  console.log(`대상: ${keys.length}개 입력 × 5회\n`);
  console.log('## 1. 같은 입력에서 고른 데이터 경로가 얼마나 겹치나');
  console.log(`  경로만 비교        평균 ${pct(mean(pathJac))}  (5회 모두 쓴 경로 / 한 번이라도 쓴 경로)`);
  console.log(`  붙는 자리+결+경로  평균 ${pct(mean(pairJac))}  (지문의 bind 성분과 같은 정의)`);
  console.log(`  그리기 단위 비교   평균 ${pct(mean(primJac))}`);
  console.log(`  한 번에 잇는 경로 수  평균 ${mean(counts).toFixed(2)}개  (최소 ${Math.min(...counts)}, 최대 ${Math.max(...counts)})`);
  console.log(
    `\n## 2. 같은 경로를 두 번 이상 썼을 때 결(channel)이 같았나\n` +
      `  ${channelSame}/${channelTotal} = ${pct(channelTotal ? channelSame / channelTotal : 1)}`,
  );
  console.log('\n## 3. 입력별 상세');
  for (const r of rows) console.log(r);
}

const file = process.argv[2] ?? 'out/eval/latest.json';
analyze(file);
