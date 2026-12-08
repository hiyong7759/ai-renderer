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

  // 검증 세션 지적: 이 시험은 높이까지 바꿔 놓아 **높이 검사에 먼저 걸렸다**.
  // 아래를 둘로 늘리고 **높이는 그대로 둔 채 y 만 다르게** 해야 이 갈래를 진짜로 잰다(24-35).
  it('아래쪽이 서로 다른 만큼 움직이면 미달 (옆이 밀린 것)', () => {
    const four = [b('가', 0), b('나', 100), b('다', 200), b('라', 300)];
    const grown = [b('가', 0), { ...b('나', 100), h: 140 }, b('다', 240), b('라', 360)];
    expect(sameExceptShift(four, grown, '나')).toBe(false); // 라가 20 더 밀렸다
  });

  // 24-35: 밀린 양은 **대상이 자란 만큼**이어야 한다. 아니면 사이가 벌어진 것이다.
  it('대상이 안 자랐는데 아래가 내려가면 미달 (사이가 벌어진 것)', () => {
    const after = [b('가', 0), b('나', 100), b('다', 220)];
    expect(sameExceptShift(before, after, '나')).toBe(false);
  });

  it('대상이 줄었는데 아래가 내려가면 미달 (방향이 반대다)', () => {
    const after = [b('가', 0), { ...b('나', 100), h: 60 }, b('다', 240)];
    expect(sameExceptShift(before, after, '나')).toBe(false);
  });

  it('대상이 줄면 아래는 그만큼 올라온다', () => {
    const after = [b('가', 0), { ...b('나', 100), h: 60 }, b('다', 160)];
    expect(sameExceptShift(before, after, '나')).toBe(true);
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
