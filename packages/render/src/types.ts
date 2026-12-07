/**
 * 렌더러 인터페이스 (SPEC 6).
 * 엔진과 상호작용 코드는 이 인터페이스에만 기댄다.
 * 1차 구현체는 HTML/CSS 이고, 나중에 Canvas·WebGPU 구현체를 같은 자리에 끼운다.
 */
import type { Camera, Expression, Placed } from '@genesis/core';

/** 그릴 개체 하나: 어떤 구성안을, 어느 자리에. */
export interface RenderEntity {
  id: string;
  expression: Expression;
  /** 선택된 개체는 테두리로 드러낸다 (SPEC 6.1) */
  selected?: boolean;
  /** 중요 표시 */
  important?: boolean;
}

export interface RenderLayout {
  placed: Placed[];
  camera: Camera;
}

/** 보는 창. 화면이 아니라 "지금 어디를 얼마나 보고 있는가" 이다. */
export interface View {
  viewport: { w: number; h: number };
  camera: Camera;
}

export interface Renderer {
  mount(root: unknown): void;
  render(entities: readonly RenderEntity[], layout: RenderLayout, view: View): void;
  patch(entityId: string, expression: Expression): void;
  /** 그 지점에 있는 개체 id. 없으면 null. */
  hitTest(point: { x: number; y: number }): string | null;
}
