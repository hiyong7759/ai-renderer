/** 관문 4 (말로 고치기) 를 잰다. 모델을 부른다. */
import { anthropicCaller, type ModelCaller } from '@genesis/express';
import { listenTool } from '@genesis/listen';
import { loadConfig } from '@genesis/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSay } from './say.js';

const arg = (name: string, dflt: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : dflt;
};

async function main(): Promise<void> {
  const cfg = loadConfig();
  const key = process.env['GENESIS_ANTHROPIC_KEY'];
  const expressCaller = anthropicCaller(cfg, { apiKey: key });
  const listenCaller = anthropicCaller(cfg, { apiKey: key, tool: listenTool(cfg) });
  // 도구가 둘이다. 말 알아듣기는 말 도구로, 발현은 구성안 도구로 부른다.
  const caller: ModelCaller = async (call) =>
    call.system.startsWith('너는 사람이 한 말을')
      ? listenCaller(call)
      : expressCaller(call);

  const biome = arg('biome', 'phone_quick');
  const view = arg('view', 'phone');
  const { rows, html } = await runSay(caller, biome, view);

  const pad = (s: string, n: number): string => {
    let w = 0;
    for (const ch of s) w += /[ᄀ-퟿＀-￯]/.test(ch) ? 2 : 1;
    return s + ' '.repeat(Math.max(0, n - w));
  };
  console.log(`\n관문 4 — 말로 고치기 (${biome}/${view})\n`);
  const yn = (v: boolean | null): string => (v === null ? '—' : v ? 'O' : 'X');
  for (const r of rows) {
    console.log(`  ${pad(r.id, 12)} "${r.words}"`);
    console.log(`  ${pad('', 12)}   읽음: ${r.read}`);
    console.log(
      `  ${pad('', 12)}   요청: ${r.asks.join(', ') || '(없음)'}${
        r.dropped.length ? `  떨어뜨림: ${r.dropped.join(', ')}` : ''
      }`,
    );
    console.log(
      `  ${pad('', 12)}   원문보존 ${yn(r.kept_words)}  알아들음 ${yn(r.understood)}  ` +
        `고침 ${yn(r.applied)}${r.already ? ' (이미 됨)' : ''}  그개체만 ${yn(r.only_target)}  안밀림 ${yn(r.no_shove)}  ` +
        `요청지킴 ${yn(r.ask_met)}${r.undone === null ? '' : `  되돌아감 ${yn(r.undone)}`}` +
        `${r.note ? `  (${r.note})` : ''}`,
    );
  }

  const n = rows.length;
  // **고친 것만 센다.** 아무것도 안 바꾸면 "그 개체만 바뀌었다" 가 저절로 참이 된다.
  // 그래서 전에는 모델이 여덟 번 다 실패해도 8/8 통과가 나왔다 (24-32).
  const did = rows.filter((r) => r.applied);
  // 이미 그 상태였던 것(화면으로 확인)은 고칠 것이 없었으므로 분모에서 뺀다. 따로 적는다.
  const already = rows.filter((r) => r.already && r.understood);
  const want = rows.filter((r) => r.expect !== 'none').length - already.length;
  const need = Math.ceil(want * 0.75);
  const count = (f: (r: typeof rows[number]) => boolean | null): number =>
    did.filter((r) => f(r) === true).length;

  const g = {
    원문보존: { got: rows.filter((r) => r.kept_words).length, of: n, need: n },
    알아들음: { got: rows.filter((r) => r.understood).length, of: n, need },
    고침: { got: did.length, of: want, need },
    그개체만: { got: count((r) => r.only_target), of: did.length, need: did.length },
    안밀림: { got: count((r) => r.no_shove), of: did.length, need: did.length },
    요청지킴: { got: count((r) => r.ask_met), of: did.length, need: did.length },
  };
  console.log('');
  if (already.length > 0)
    console.log(`이미 됨       ${already.length}건  (요청한 상태가 이미 화면에 있었다 — 고침의 분모에서 뺐다: ${already.map((r) => r.id).join(', ')})`);
  for (const [k, v] of Object.entries(g)) {
    const ok = v.got >= v.need;
    console.log(`${pad(k, 12)} ${v.got}/${v.of}  (기준 ${v.need})  ${ok ? '통과' : '미달'}`);
  }
  // 고친 것이 기준에 못 미치면 나머지가 다 O 여도 통과가 아니다.
  const pass = Object.values(g).every((v) => v.got >= v.need) && did.length >= need;
  console.log(`결과: ${pass ? '관문 4 통과' : '관문 4 미달'}`);

  const out = join(cfg.root, 'out', 'say');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${biome}-${view}.html`), html);
  writeFileSync(
    join(cfg.root, 'out', 'eval', 'latest-say.json'),
    JSON.stringify({ version: 'say-0.2', rows, gates: g, pass }, null, 2),
  );
  console.log(`기록: ${join(cfg.root, 'out', 'eval', 'latest-say.json')}`);
  console.log(`화면: ${join(out, `${biome}-${view}.html`)}`);
  if (!pass) process.exitCode = 1;
}

void main();
