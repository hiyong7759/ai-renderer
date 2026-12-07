/** 눈으로 보기: pnpm eval:preview <구성안.json> [--out out/preview] [--view phone] */
import { loadConfig } from '@genesis/core';
import { join } from 'node:path';
import { runPreview } from './preview.js';

const argv = process.argv.slice(2);
const get = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const file = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1]?.startsWith('--') !== true);
if (!file) {
  console.error('쓰임: pnpm eval:preview <구성안.json> [--out out/preview] [--view phone]');
  process.exitCode = 2;
} else {
  const cfg = loadConfig();
  const out = get('out') ?? join(cfg.root, 'out', 'preview');
  const lines = await runPreview(file, out, get('view') ?? 'phone');
  console.log('');
  for (const l of lines) console.log(l);
}
