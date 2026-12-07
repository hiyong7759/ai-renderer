/** M2 렌더 평가 실행기: pnpm eval:render [--count 24] */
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
    const x = v as { viewport: { w: number; h: number }; camera: { scale: number }; drawn: number; overlaps: number; clipped: number; inner_clipped: number };
    console.log(
      `  ${name.padEnd(8)} ${x.viewport.w}x${x.viewport.h}  그려짐 ${x.drawn}  겹침 ${x.overlaps}  잘림 ${x.clipped}  속잘림 ${x.inner_clipped}  배율 ${x.camera.scale}`,
    );
  }
  console.log('');
  console.log(`겹침            ${g.overlaps.got}건  (기준 0)  ${mark(g.overlaps.got === 0)}`);
  console.log(`잘림            ${g.clipped.got}건  (기준 0)  ${mark(g.clipped.got === 0)}`);
  console.log(`속 잘림         ${g.inner_clipped.got}건  (기준 0, 개체 안의 형태가 넘침)  ${mark(g.inner_clipped.got === 0)}`);
  console.log(`좌표 재현       ${g.coords_stable.got ? '같음' : '다름'}  ${mark(g.coords_stable.got)}`);
  console.log(`HTML 재현       ${g.html_stable.got ? '같음' : '다름'}  ${mark(g.html_stable.got)}`);
  console.log(`전부 그려짐     ${g.all_drawn.got ? '예' : '아니오'}  ${mark(g.all_drawn.got)}`);
  console.log(`보는 창 종류    ${g.viewports.got}종  (기준 2종)  ${mark(g.viewports.got >= 2)}`);
  console.log(`결과: ${pass ? 'M2 렌더 통과' : 'M2 렌더 미달'}`);
  console.log(`기록: ${join(dir, 'latest-render.json')}`);
  process.exitCode = pass ? 0 : 1;
}

await main();
