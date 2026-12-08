import { describe, expect, it } from 'vitest';
import { asData, collect, collectOne, parseFeed, type Fetcher } from '../src/index.js';
import { loadConfig } from '@genesis/core';

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[계약서 검토 요청]]></title><link>https://a/1</link>
<pubDate>Mon, 08 Dec 2026 09:30:00 +0900</pubDate><description>수정본 &amp; 첨부</description></item>
<item><title>주간 보고 취합</title><link>https://a/2</link><pubDate>Sun, 07 Dec 2026 18:00:00 +0900</pubDate></item>
</channel></rss>`;

const ok = (body: string): Fetcher => async () => ({ ok: true, status: 200, body });
const dead: Fetcher = async () => ({ ok: false, status: 0, body: 'ENOTFOUND' });

describe('수집 — 입구', () => {
  it('공개 피드에서 제목·주소·때·요약만 꺼낸다', () => {
    const items = parseFeed(RSS);
    expect(items).toHaveLength(2);
    expect(items[0]!.title).toBe('계약서 검토 요청');
    expect(items[0]!.link).toBe('https://a/1');
    // 값을 고치지 않는다 — 엔티티만 풀고 그대로 둔다
    expect(items[0]!.summary).toBe('수정본 & 첨부');
    expect(items[1]!.at).toContain('07 Dec 2026');
  });

  it('막힌 곳은 던지지 않고 까닭을 들고 돌아온다', async () => {
    const g = await collectOne({ id: '소식', kind: 'feed', url: 'https://x' }, { root: '.', fetcher: dead });
    expect(g.data).toBeNull();
    expect(g.why).toContain('닿지 못했다');
  });

  it('한 군데가 막혀도 나머지는 그대로 들어온다', async () => {
    const got = await collect(
      [
        { id: 'a', kind: 'feed', url: 'https://ok' },
        { id: 'b', kind: 'feed', url: 'https://ok' },
      ],
      { root: '.', fetcher: ok(RSS) },
    );
    expect(Object.keys(asData(got))).toEqual(['a', 'b']);
  });

  it('공개 API 는 pick 으로 가지를 고르고 limit 으로 자른다', async () => {
    const body = JSON.stringify({ data: { rows: [1, 2, 3, 4, 5] } });
    const g = await collectOne(
      { id: 'r', kind: 'json', url: 'https://x', pick: 'data.rows', limit: 3 },
      { root: '.', fetcher: ok(body) },
    );
    expect(g.data).toEqual([1, 2, 3]);
  });

  it('없는 가지를 고르면 지어내지 않고 없다고 한다', async () => {
    const g = await collectOne(
      { id: 'r', kind: 'json', url: 'https://x', pick: 'no.such' },
      { root: '.', fetcher: ok('{"a":1}') },
    );
    expect(g.data).toBeNull();
    expect(g.why).toContain('없다');
  });

  it('설정에 적힌 곳을 전부 가져온다 (지금은 손으로 넣은 것)', async () => {
    const cfg = loadConfig();
    const got = await collect(cfg.sources.sources as never, { root: cfg.root });
    expect(got.every((g) => g.data !== null)).toBe(true);
    expect(got.map((g) => g.id)).toEqual(['일정', '할일', '지출', '날씨', '메일']);
  });
});
