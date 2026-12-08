/**
 * 렌더러 인터페이스 (SPEC 6).
 * 엔진과 상호작용 코드는 이 인터페이스에만 기댄다.
 * 1차 구현체는 HTML/CSS 이고, 나중에 Canvas·WebGPU 구현체를 같은 자리에 끼운다.
 */
import type { Expression } from '@genesis/core';

/** 그릴 개체 하나: 어떤 구성안을, 어느 자리에. */
export interface RenderEntity {
  id: string;
  expression: Expression;
  /** 선택된 개체는 테두리로 드러낸다 (SPEC 6.1) */
  selected?: boolean;
  /** 중요 표시 */
  important?: boolean;
  /**
   * 그 개체만의 자료. 포털처럼 묶음마다 다른 곳에서 온 자료를 쓸 때 쓴다.
   * 없으면 판 전체의 자료를 쓴다.
   */
  data?: unknown;
  shape?: unknown;
  /**
   * 묶음의 이름. **포털이 준다** — 어느 자료에서 왔는지는 데이터 안에 없고 모아 온 쪽이 안다.
   * 발현(모델)이 만드는 것이 아니다.
   */
  title?: string;
}

/**
 * 보는 창. **넓이 하나다**(24-37). 화면은 위에서 아래로 흐르므로 좌표도 카메라도 없다.
 * 무한 캔버스 위 "어디를 얼마나 보나" 는 보통 UI 로 다시 쓴 뒤(24-23) 쓰이지 않았다.
 */
export interface View {
  viewport: { w: number; h: number };
}

export interface Renderer {
  mount(root: unknown): void;
  render(entities: readonly RenderEntity[], view: View): void;
  patch(entityId: string, expression: Expression): void;
  /** 그 지점에 있는 개체 id. 없으면 null. */
  hitTest(point: { x: number; y: number }): string | null;
}
