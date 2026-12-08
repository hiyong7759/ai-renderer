/**
 * 공개 피드(RSS·Atom)를 읽는다. 라이브러리를 쓰지 않는다 — 우리가 쓰는 것은 네 가지뿐이고,
 * 그것만 꺼내는 데 다른 것을 끌어오면 갈아끼우기가 무거워진다.
 *
 * 꺼내는 것: 제목 · 주소 · 때 · 한 줄 요약. **값을 고치지 않는다** — 들어온 그대로 둔다.
 */
const un = (s: string): string =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/<[^>]*>/g, '')
    .trim();

const tag = (block: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? un(m[1]!) : null;
};

const href = (block: string): string | null => {
  const direct = tag(block, 'link');
  if (direct) return direct;
  const m = /<link[^>]*href="([^"]+)"/i.exec(block);
  return m ? m[1]! : null;
};

export interface FeedItem {
  title: string;
  link: string | null;
  at: string | null;
  summary: string | null;
}

export function parseFeed(xml: string, limit = 20): FeedItem[] {
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  const out: FeedItem[] = [];
  for (const b of blocks) {
    const title = tag(b, 'title');
    if (!title) continue;
    out.push({
      title,
      link: href(b),
      at: tag(b, 'pubDate') ?? tag(b, 'updated') ?? tag(b, 'published'),
      summary: tag(b, 'description') ?? tag(b, 'summary'),
    });
    if (out.length >= limit) break;
  }
  return out;
}
