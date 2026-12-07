// SPEC 3장 데이터 모델. 화면(page/screen) 개념은 두지 않는다.

/** 환경 벡터: 각 축 0~1 정규화 (config/principles.yaml environment_axes) */
export type Env = Record<string, number>;

export interface World {
  id: string;
  parentWorldId: string | null; // 분기 원본. 창세면 null
  idealVersion: string;
  elementVersion: string;
  headHash: string; // 원인 체인 마지막 해시
  createdAt: string;
}

/** 실체: 데이터 원본에 대한 참조. 값은 복사하지 않는다 */
export interface Reality {
  id: string;
  worldId: string;
  source: string;
  path: string;
  removedAt: string | null; // 있으면 연결된 개체 소멸
}

export type EntityState = 'awake' | 'dormant' | 'receded' | 'removed';

export interface EntityMeta {
  amount: number;
  changeRate: number;
  importance: number;
  relationDensity: number;
  age: number;
  observeFreq: number;
}

export interface Entity {
  id: string;
  worldId: string;
  realityIds: string[];
  act: string;
  genes: string[];
  variation: unknown; // 유전자 대비 변이분(JSON patch)
  why: string;
  meta: EntityMeta;
  pos: { x: number; y: number; scale: number };
  state: EntityState;
  important: boolean; // 지킴(고정)
  lastForm: unknown | null; // important일 때만
  bornCauseId: string;
}

export interface Relation {
  id: string;
  worldId: string;
  from: string;
  to: string;
  kind: string;
  strength: number; // 0~1
}

export type GeneStatus = 'active' | 'dormant' | 'extinct';
export type GeneOrigin = 'genesis' | 'inherited' | 'proposed';

export interface Gene {
  id: string; // form_spec 정규화 JSON의 sha256 앞 16자
  worldId: string;
  act: string;
  formSpec: unknown;
  envRange: Record<string, [number, number]>;
  cost: number;
  compat: string[];
  heldCount: number; // 보유
  active: number; // 활성도 0~1
  lastExpressedAt: string | null;
  status: GeneStatus;
  origin: GeneOrigin;
}

export const CAUSE_TYPES = [
  'genesis',
  'data_change',
  'cycle',
  'relation',
  'user_move',
  'observe',
  'interaction',
  'model_version',
] as const;
export type CauseType = (typeof CAUSE_TYPES)[number];

/** 원인: 추가 전용 해시 체인의 한 고리 */
export interface Cause {
  id: string;
  worldId: string;
  seq: number;
  type: CauseType;
  target: string | null;
  payload: unknown;
  ts: number; // 논리 시각
  prevHash: string;
  hash: string;
}

export type LineageKind = 'birth' | 'growth';

export interface Mutation {
  gene: string;
  axis: string;
  from: number;
  to: number;
  envDiff: number;
}

export interface Lineage {
  entityId: string;
  causeId: string;
  kind: LineageKind;
  parents: string[]; // 창세는 빈 배열, 짝짓기는 여럿
  birthGroup: string | null; // 같은 탄생 사건 묶음
  generation: number;
  inheritedGenes: string[];
  mutations: Mutation[];
  principles: { name: string; inputs: unknown; result: unknown }[];
  modelId: string | null;
  promptVersion: string | null;
  idealVersion: string | null;
}

export interface View {
  userId: string;
  worldId: string;
  camera: { x: number; y: number; zoom: number };
  device: 'phone' | 'tablet' | 'desktop';
}
