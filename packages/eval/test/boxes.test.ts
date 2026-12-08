import { describe, expect, it } from 'vitest';
import { sameExceptShift, type Box } from '../src/boxes.js';

/**
 * 24-32의 배운 것: **자를 만든 사람이 그 자를 검증할 수 없다.**
 * 그래서 이 자는 **일부러 망가뜨린 입력에서 미달이 나오는지**부터 잰다.
 */
const b = (id: string, y: number, h = 100, w = 390, x = 0): Box => ({ id, x, y, w, h });

describe('안 밀림 자 — 일부러 망가뜨려 본다', () => {
  const before = [b('가', 0), b('나', 100), b('다', 200)];

  it('아무것도 안 바뀌면 통과', () => {
    expect(sameExceptShift(before, before, '나')).toBe(true);
  });

  it('대상이 길어져 아래가 그만큼 내려가는 것은 정상이다', () => {
    const after = [b('가', 0), { ...b('나', 100), h: 160 }, b('다', 260)];
    expect(sameExceptShift(before, after, '나')).toBe(true);
  });

  it('대상 위쪽이 움직이면 미달', () => {
    const after = [b('가', 8), b('나', 108), b('다', 208)];
    expect(sameExceptShift(before, after, '나')).toBe(false);
  });

  it('아래쪽이 서로 다른 만큼 움직이면 미달 (옆이 밀린 것)', () => {
    const after = [b('가', 0), b('나', 100), { ...b('다', 240), h: 90 }];
    expect(sameExceptShift(before, after, '나')).toBe(false);
  });

  it('대상 아닌 묶음의 너비가 달라지면 미달', () => {
    const after = [b('가', 0), b('나', 100), { ...b('다', 200), w: 300 }];
    expect(sameExceptShift(before, after, '나')).toBe(false);
  });

  it('묶음이 늘거나 줄면 미달', () => {
    expect(sameExceptShift(before, [b('가', 0), b('나', 100)], '나')).toBe(false);
  });

  it('차례가 바뀌면 미달', () => {
    expect(sameExceptShift(before, [b('나', 0), b('가', 100), b('다', 200)], '나')).toBe(false);
  });
});
