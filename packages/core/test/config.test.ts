import { mkdtempSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configVersions, loadConfig, parseIdeal } from '../src/index.js';

const CONFIG = resolve(__dirname, '../../../config');

describe('설정 로더', () => {
  it('저장소의 config/를 읽고 버전을 모두 가짐', () => {
    const c = loadConfig(CONFIG);
    const v = configVersions(c);
    for (const k of Object.keys(v)) expect(v[k as keyof typeof v]).toBeTruthy();
    expect(c.principles.model.temperature).toBe(0);
    expect(c.elements.materials.length).toBeGreaterThan(0);
  });

  it('temperature가 0이 아니면 거부(무작위 금지)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
    cpSync(CONFIG, dir, { recursive: true });
    const p = join(dir, 'principles.yaml');
    writeFileSync(p, readFileSync(p, 'utf8').replace('temperature: 0', 'temperature: 0.7'));
    expect(() => loadConfig(dir)).toThrow(/temperature/);
  });

  it('금지 어휘가 원소에 섞이면 거부', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
    cpSync(CONFIG, dir, { recursive: true });
    const p = join(dir, 'elements.yaml');
    writeFileSync(p, readFileSync(p, 'utf8').replace('  - hold ', '  - card '));
    expect(() => loadConfig(dir)).toThrow(/금지 어휘/);
  });

  it('ideal.md 머리말 파싱', () => {
    expect(parseIdeal('---\nversion: ideal-9\n---\n본문')).toEqual({ version: 'ideal-9', text: '본문' });
    expect(() => parseIdeal('본문만')).toThrow();
  });
});
