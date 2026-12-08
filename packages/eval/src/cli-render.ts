/** 관문 2 렌더 평가 실행기: pnpm eval:render [--count 24] */
import { join } from 'node:path';
import { parseRenderArgs, runRender } from './render.js';

const mark = (ok: boolean): string => (ok ? '통과' : '미달');

async function main() {
  const args = parseRenderArgs(process.argv.slice(2));
  const { report, pass, dir } = await runRender(args);
  const g = report.gates;
  console.log('');
  console.log(`렌더 설정 ${report.versions.render} / 개체 ${args.count}개`);
  for (const [name, v] of Object.entries(report.views)) {
    const x = v as { viewport: { w: number; h: number }; drawn: number; overlaps: number; clipped: number; inner_clipped: number; inner_clipped_ids?: string[] };
    console.log(
      `  ${name.padEnd(28)} ${x.viewport.w}x${x.viewport.h}  ${x.drawn >= 0 ? `묶음 ${x.drawn}  ` : ''}작은 손잡이 ${x.overlaps}  가로넘침 ${x.clipped}  글자잘림 ${x.inner_clipped}`,
    );
    for (const c of (x.inner_clipped_ids ?? []).slice(0, 6)) console.log(`      └ ${c}`);
  }
  for (const p of g.portal.problems) console.log(`  기록 문제  ${p}`);
  console.log('');
  console.log(`작은 손잡이     ${g.tap_too_small.got}건  (기준 0, 손가락이 닿는 크기 아래)  ${mark(g.tap_too_small.got === 0)}`);
  console.log(`가로 넘침       ${g.side_overflow.got}건  (기준 0, 세로 스크롤은 정상)  ${mark(g.side_overflow.got === 0)}`);
  console.log(`글자 잘림       ${g.text_clipped.got}건  (기준 0, 끝까지 읽혀야 한다)  ${mark(g.text_clipped.got === 0)}`);
  // 좌표 재현은 **화면에 안 가는 숫자**를 재고 있었다. 번역기를 보통 UI 로 다시 쓴 뒤
  // (24-23) 자리잡기는 세로 흐름이라 좌표를 쓰지 않는다. 재는 척하는 줄을 지운다(24-32).
  console.log(`HTML 재현       ${g.html_stable.got ? '같음' : '다름'}  ${mark(g.html_stable.got)}`);
  console.log(`전부 그려짐     ${g.all_drawn.got ? '예' : '아니오'}  ${mark(g.all_drawn.got)}`);
  console.log(`포털 출력      ${g.portal.got === 0 ? '지금 코드의 것' : '문제 ' + g.portal.got + '건'}  ${mark(g.portal.got === 0)}`);
console.log(`보는 창 종류    ${g.viewports.got}종  (기준 2종)  ${mark(g.viewports.got >= 2)}`);
  console.log(`결과: ${pass ? '관문 2 렌더 통과' : '관문 2 렌더 미달'}`);
  console.log(`기록: ${join(dir, 'latest-render.json')}`);
  process.exitCode = pass ? 0 : 1;
}

await main();
