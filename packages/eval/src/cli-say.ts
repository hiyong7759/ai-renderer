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
  for (const r of rows) {
    console.log(`  ${pad(r.id, 12)} "${r.words}"`);
    console.log(`  ${pad('', 12)}   읽음: ${r.read}`);
    console.log(
      `  ${pad('', 12)}   요청: ${r.asks.join(', ') || '(없음)'}${
        r.dropped.length ? `  떨어뜨림: ${r.dropped.join(', ')}` : ''
      }`,
    );
    console.log(
      `  ${pad('', 12)}   원문보존 ${r.kept_words ? 'O' : 'X'}  알아들음 ${
        r.understood ? 'O' : 'X'
      }  그개체만 ${r.only_target ? 'O' : 'X'}  요청지킴 ${r.ask_met ? 'O' : 'X'}${
        r.undone === null ? '' : `  되돌아감 ${r.undone ? 'O' : 'X'}`
      }${r.note ? `  (${r.note})` : ''}`,
    );
  }

  const n = rows.length;
  const g = {
    원문보존: rows.filter((r) => r.kept_words).length,
    알아들음: rows.filter((r) => r.understood).length,
    그개체만: rows.filter((r) => r.only_target).length,
    요청지킴: rows.filter((r) => r.ask_met).length,
  };
  console.log('');
  // 통과 기준: 원문 보존과 "그 개체만" 은 타협 없다(문턱). 알아듣기는 모델이라 흔들린다.
  const hard = g.원문보존 === n && g.그개체만 === n && g.요청지킴 === n;
  const soft = g.알아들음 >= Math.ceil(n * 0.75);
  for (const [k, v] of Object.entries(g)) {
    const need = k === '알아들음' ? `기준 ${Math.ceil(n * 0.75)}/${n}` : `기준 ${n}/${n}`;
    const ok = k === '알아들음' ? soft : v === n;
    console.log(`${pad(k, 12)} ${v}/${n}  (${need})  ${ok ? '통과' : '미달'}`);
  }
  console.log(`결과: ${hard && soft ? '관문 4 통과' : '관문 4 미달'}`);

  const out = join(cfg.root, 'out', 'say');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${biome}-${view}.html`), html);
  writeFileSync(
    join(cfg.root, 'out', 'eval', 'latest-say.json'),
    JSON.stringify({ version: 'say-0.1', rows, gates: g, pass: hard && soft }, null, 2),
  );
  console.log(`기록: ${join(cfg.root, 'out', 'eval', 'latest-say.json')}`);
  console.log(`화면: ${join(out, `${biome}-${view}.html`)}`);
  if (!(hard && soft)) process.exitCode = 1;
}

void main();
