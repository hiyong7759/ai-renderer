import { describe, expect, it } from 'vitest';
import { loadConfig, parseIdeal } from '../src/index.js';

const cfg = loadConfig();

describe('config 로더', () => {
  it('모든 설정 파일에 version 이 있다', () => {
    expect(cfg.ideal.version).toMatch(/^ideal-/);
    expect(cfg.elements.version).toMatch(/^elements-/);
    expect(cfg.principles.version).toMatch(/^principles-/);
    expect(cfg.personas.version).toMatch(/^personas-/);
    expect(cfg.biomes.version).toMatch(/^biomes-/);
  });

  it('이상향 본문에서 앞머리를 떼어낸다', () => {
    expect(cfg.ideal.body.startsWith('---')).toBe(false);
    expect(cfg.ideal.body).toContain('이상향');
  });

  it('version 이 없으면 거부한다', () => {
    expect(() => parseIdeal('# 제목\n내용')).toThrow();
    expect(() => parseIdeal('---\nname: x\n---\n본문')).toThrow();
  });

  it('원소 목록이 비어 있지 않다', () => {
    for (const key of ['acts', 'primitives', 'perception', 'materials', 'relations', 'forbidden'] as const) {
      expect(cfg.elements[key].length).toBeGreaterThan(0);
    }
  });

  it('모델 ID·온도·프롬프트 버전은 설정에서 온다', () => {
    expect(cfg.principles.model.expression_model).toBeTruthy();
    expect(cfg.principles.model.temperature).toBe(0);
    expect(cfg.principles.model.prompt_version).toBeTruthy();
  });

  it('기후대는 환경 축 이름만 쓴다', () => {
    const axes = new Set(cfg.principles.environment_axes);
    for (const [name, biome] of Object.entries(cfg.biomes.biomes)) {
      for (const axis of Object.keys(biome)) {
        if (axis === 'note') continue;
        expect(axes.has(axis), `${name}.${axis}`).toBe(true);
      }
    }
  });
});
