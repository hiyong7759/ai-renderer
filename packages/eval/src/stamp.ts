/**
 * 기록이 **어느 코드로** 만들어졌는지 찍는 도장(24-39, 4차 검증).
 * 의미 자가 `out/` 에 남은 옛 기록을 재고도 몰랐다 — 같은 커밋에서 같은 명령이 미달과 통과를 둘 다 냈다.
 * 도장 = HEAD 커밋 + 아직 커밋하지 않은 코드·설정 변경의 해시. 다르면 그 기록은 지금 코드의 것이 아니다.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export function codeStamp(root: string): string {
  const git = (...args: string[]): string => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
    } catch {
      return '';
    }
  };
  const head = git('rev-parse', 'HEAD').trim() || 'no-git';
  const dirty = git('diff', 'HEAD', '--', 'config', 'schema', 'packages/core/src', 'packages/express/src', 'packages/render/src', 'packages/listen/src', 'packages/collect/src');
  const tail = dirty === '' ? '' : `+${createHash('sha256').update(dirty).digest('hex').slice(0, 8)}`;
  return `${head.slice(0, 12)}${tail}`;
}
