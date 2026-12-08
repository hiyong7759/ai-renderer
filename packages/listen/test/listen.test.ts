import { describe, expect, it } from 'vitest';
import { loadConfig } from '@genesis/core';
import { checkAsks, listen } from '../src/index.js';

const cfg = loadConfig();
const caller = (input: unknown) => async () => ({
  tool_input: input,
  stop_reason: null,
  usage: null,
  model_id: 'test',
});

const req = {
  words: '메일에 날짜도 보여줘',
  entities: [{ id: '메일' }, { id: '일정' }],
  selected: '메일',
  binds: ['목록[].제목', '목록[].받은때'],
};

describe('말 알아듣기', () => {
  it('사람 말은 글자 그대로 남는다 (원칙 8)', async () => {
    const out = await listen(
      cfg,
      caller({ read: '날짜를 보여달라는 말', target: '메일', asks: [{ kind: 'show', path: '목록[].받은때' }] }),
      req,
      '2026-12-08T00:00:00Z',
    );
    expect(out.said?.words).toBe(req.words);
    expect(out.said?.asks).toHaveLength(1);
  });

  // 24-32: 해석이 길다고 답 전체를 버리면 사람이 한 말까지 같이 잃는다.
  it('해석 한 줄이 길면 버리지 않고 자른다', async () => {
    const out = await listen(
      cfg,
      caller({ read: '가'.repeat(300), target: '메일', asks: [] }),
      req,
      '2026-12-08T00:00:00Z',
    );
    expect(out.ok).toBe(true);
    expect(out.said?.words).toBe(req.words);
    expect(out.said?.read.length).toBeLessThanOrEqual(cfg.principles.say.read_max);
  });

  it('자료에 없는 경로는 엔진이 떨어뜨리고 까닭을 말한다 (원칙 5)', () => {
    const got = checkAsks([{ kind: 'show', path: '지어낸.경로' }], req.binds);
    expect(got.asks).toHaveLength(0);
    expect(got.dropped[0]?.why).toContain('없다');
  });

  it('목록에 없는 개체를 가리키면 고른 개체로 돌아간다', async () => {
    const out = await listen(
      cfg,
      caller({ read: '아무거나', target: '없는개체', asks: [{ kind: 'scale', dir: 1 }] }),
      req,
      '2026-12-08T00:00:00Z',
    );
    expect(out.said?.target).toBe('메일');
  });
});
