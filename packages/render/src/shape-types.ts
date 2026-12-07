/**
 * 렌더러가 쓰는 만큼만 적은 구조 요약 타입.
 * express 패키지를 끌어오지 않으려고 여기서 좁게 다시 적는다.
 */
export type { Expression } from '@genesis/core';

export interface ShapeNodeLike {
  path: string;
  type?: string;
  min?: number;
  max?: number;
  count?: number;
}

export interface DataShapeLike {
  nodes: ShapeNodeLike[];
}
