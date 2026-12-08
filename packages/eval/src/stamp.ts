/**
 * 기록이 **어느 코드로** 만들어졌는지 찍는 도장(24-39, 4차 검증).
 * 의미 자가 `out/` 에 남은 옛 기록을 재고도 몰랐다 — 같은 커밋에서 같은 명령이 미달과 통과를 둘 다 냈다.
 * 다르면 그 기록은 지금 코드의 것이 아니다.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// **만드는 쪽**만 본다. 자(재는 코드)를 고쳤다고 만든 기록이 낡지는 않는다.
// eval 안에서 기록을 만드는 것은 씨앗 자와 포털뿐이다.
const CODE = [
  'config', 'schema', 'fixtures',
  'packages/core/src', 'packages/express/src', 'packages/render/src', 'packages/listen/src', 'packages/collect/src',
  'packages/eval/src/seed.ts', 'packages/eval/src/cli-seed.ts', 'packages/eval/src/portal.ts',
  'packages/eval/src/cli-portal.ts', 'packages/eval/src/fixtures.ts',
];

/**
 * 도장 = **코드·설정·고정 세트 폴더의 내용** 해시. 커밋 번호가 아니다 —
 * 문서만 고친 커밋은 기록을 낡게 만들지 않는다. 커밋 안 한 변경도 내용에 들어간다.
 */
export function codeStamp(root: string): string {
  const git = (...args: string[]): string => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    } catch {
      return '';
    }
  };
  // 커밋된 나무의 해시 + 아직 커밋 안 한 차이
  const trees = CODE.map((d) => git('rev-parse', `HEAD:${d}`).trim()).join(','); // 폴더면 나무, 파일이면 덩어리 해시
  const dirty = git('diff', 'HEAD', '--', ...CODE);
  return createHash('sha256').update(trees).update(dirty).digest('hex').slice(0, 12);
}
