/** SPEC 3장 데이터 모델. 화면/페이지 개념은 두지 않는다. */

export type EntityState = 'awake' | 'dormant' | 'receded' | 'removed';
export type GeneStatus = 'active' | 'dormant' | 'extinct';
export type GeneOrigin = 'genesis' | 'inherited' | 'proposed';
export type ObserverKind = 'human' | 'virtual';

export type CauseType =
  | 'genesis'
  | 'data_change'
  | 'cycle'
  | 'relation'
  | 'user_move'
  | 'observe'
  | 'interaction'
  | 'model_version';

export interface World {
  id: string;
  parent_world_id: string | null;
  ideal_version: string;
  element_version: string;
  head_hash: string | null;
  created_at: string;
}

export interface Reality {
  id: string;
  world_id: string;
  source: string;
  path: string;
  removed_at: string | null;
}

export interface EntityMeta {
  amount: number;
  change_rate: number;
  importance: number;
  relation_density: number;
  age: number;
  observe_freq: number;
}

export interface Entity {
  id: string;
  world_id: string;
  reality_ids: string[];
  act: string;
  genes: string[];
  variation: unknown;
  why: string;
  meta: EntityMeta;
  pos: { x: number; y: number; scale: number };
  state: EntityState;
  important: boolean;
  last_form: unknown | null;
  born_cause_id: string;
}

export interface Relation {
  id: string;
  world_id: string;
  from: string;
  to: string;
  kind: string;
  strength: number;
}

export interface Gene {
  id: string;
  world_id: string;
  act: string;
  form_spec: unknown;
  env_range: Record<string, [number, number]>;
  cost: number;
  compat: string[];
  held_count: number;
  active: number;
  last_expressed_at: string | null;
  status: GeneStatus;
  origin: GeneOrigin;
}

export interface Cause {
  id: string;
  world_id: string;
  seq: number;
  prev_hash: string | null;
  hash: string;
  type: CauseType;
  target: string | null;
  payload: unknown;
  ts: number;
}

export interface Lineage {
  entity_id: string;
  cause_id: string;
  kind: 'birth' | 'growth';
  birth_group: string;
  generation: number;
  parents: string[];
  inherited_genes: string[];
  mutations: { gene: string; axis: string; from: number; to: number; env_diff: number }[];
  principles: { name: string; inputs: unknown; result: unknown }[];
  model_id: string;
  prompt_version: string;
  ideal_version: string;
  fallback?: 'parent_form' | null;
}

/** 환경 벡터: 축 이름은 config(principles.environment_axes)에서 읽는다. */
export type Environment = Record<string, number | string>;

export interface View {
  user_id: string;
  world_id: string;
  camera: { x: number; y: number; zoom: number };
  device: string;
}

export interface PendingCause {
  entity_id: string;
  cause_id: string;
  seq: number;
}
