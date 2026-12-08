/**
 * 진짜 브라우저에 띄워 묶음들의 네모를 잰다 (관문 4의 "안 밀림").
 *
 * 글자만 견주면 **한 묶음이 길어져 옆이 밀리는 것**을 못 잡는다. 그건 HTML 이 아니라
 * 자리잡기의 결과이므로 띄워 봐야만 보인다 (독립 검증 세션의 지적, 24-32).
 */
import { createRequire } from 'node:module';

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PageLike {
  setViewportSize(s: { width: number; height: number }): Promise<void>;
  setContent(html: string, o?: Record<string, unknown>): Promise<void>;
  evaluate<T>(fn: () => T): Promise<T>;
  close(): Promise<void>;
}
interface BrowserLike {
  newPage(): Promise<PageLike>;
  close(): Promise<void>;
}

export interface Shots {
  measure(html: string): Promise<Box[]>;
  close(): Promise<void>;
}

export const boxes = {
  async open(viewport = { width: 390, height: 844 }): Promise<Shots> {
    const require_ = createRequire(import.meta.url);
    const { chromium } = require_('playwright') as {
      chromium: { launch(o?: Record<string, unknown>): Promise<BrowserLike> };
    };
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.setViewportSize(viewport);
    return {
      async measure(html: string): Promise<Box[]> {
        await page.setContent(html, { waitUntil: 'load' });
        return page.evaluate(() =>
          Array.prototype.slice.call(document.querySelectorAll('[data-entity]')).map((el: Element) => {
            const r = (el as HTMLElement).getBoundingClientRect();
            return {
              id: (el as HTMLElement).dataset['entity'] ?? '',
              x: Math.round(r.x),
              y: Math.round(r.y),
              w: Math.round(r.width),
              h: Math.round(r.height),
            };
          }),
        );
      },
      async close() {
        await page.close();
        await browser.close();
      },
    };
  },
};

/**
 * 대상 말고는 제자리인가.
 *
 * 세로로 흐르는 화면이므로 **대상이 길어지면 아래는 내려가는 것이 정상**이다.
 * 그러니 이렇게 잰다 — 대상 **위쪽**은 꼼짝해선 안 되고, **아래쪽**은 크기(너비·높이)가
 * 그대로인 채로 **다 같은 만큼만** 내려가야 한다. 하나라도 다르게 움직이면 밀린 것이다.
 */
export function sameExceptShift(before: Box[], after: Box[], target: string): boolean {
  const at = before.findIndex((b) => b.id === target);
  if (at < 0) return before.length === after.length;
  if (before.length !== after.length) return false;
  // **밀린 양은 대상이 자란 만큼이어야 한다.** 그러지 않으면 사이 간격이 벌어졌거나
  // 엉뚱한 방향으로 움직인 것이다 (검증 세션 지적, 24-35).
  const grew = after[at]!.h - before[at]!.h;
  for (let i = 0; i < before.length; i++) {
    const a = before[i]!;
    const b = after[i]!;
    if (a.id !== b.id) return false;
    if (a.id === target) continue;
    if (a.x !== b.x || a.w !== b.w || a.h !== b.h) return false;
    if (i < at) {
      if (a.y !== b.y) return false; // 위쪽은 꼼짝 않는다
      continue;
    }
    if (b.y - a.y !== grew) return false; // 아래쪽은 대상이 자란 만큼만
  }
  return true;
}
