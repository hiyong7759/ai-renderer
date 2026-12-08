import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { Seeds } from './seeds.js';

/** 파라미터·어휘·프롬프트·모델 ID는 코드에 두지 않고 여기서 읽는다 (CLAUDE.md 11). */

export interface Elements {
  version: string;
  acts: string[];
  primitives: string[];
  perception: string[];
  materials: string[];
  relations: string[];
  forbidden: string[];
  /** 자료 생김새. **뒤로 갈수록 더 구체적이다** (씨앗 고르기의 동점 규칙). */
  data_shapes: string[];
}

export interface Principles {
  version: string;
  model: {
    expression_model: string;
    judge_model: string;
    prompt_version: string;
    max_retries: number;
    max_output_tokens: number;
    strict_tool_input: boolean;
    effort: string;
  };
  /** 말로 고치기 (관문 4). 사람 말을 들은 뒤 **엔진이** 움직이는 폭. */
  say: { history: number; max_asks: number; read_max: number };
  inherit: {
    parent_biome: string;
    child_biomes: string[];
    repeat: number;
    gates: {
      act_kept: number;
      bind_path_kept: number;
      primitive_kept: number;
      tree_edge_kept: number;
    };
    max_inert_share: number;
  };
  express: {
    max_bind_paths: number;
    max_shape_depth: number;
    scan_array_items: number;
  };
  environment_axes: string[];
  adapt: Record<string, unknown>;
  competition: { capacity: Record<string, number>; min_scale: number };
  propagation: { decay: number; threshold: number; max_hops: number };
  inheritance: { w_env: number; w_rel: number; tie_break: string[] };
  mutation: { threshold: number };
  forgetting: {
    tau_hours: number;
    boost: number;
    extinct_threshold: number;
    extinct_after_hours: number;
  };
  observation: { observe_debounce_ms: number; influence_threshold: number };
}

/** 앞머리(version) + 본문으로 된 설명문. */
export interface Prose {
  version: string;
  body: string;
}

export type Ideal = Prose;

export interface Personas {
  version: string;
  personas: { id: string; desc: string }[];
}

/** 구성안 -> HTML/CSS 번역 수치와 표 (SPEC 6). 렌더러만 읽는다. */
/** 재질 하나의 축 (DECISIONS 21장 재질 라이브러리). 색조만으로는 질감이 안 생긴다. */
export interface MaterialSpec {
  hue: number;
  sat: number;
  rough: number;
  alpha: number;
  edge: number;
  weight: number;
  grain: 'none' | 'band' | 'wave' | 'speck' | 'line';
}

export interface RenderConfig {
  version: string;
  box: {
    base: number;
    min: number;
    max: number;
    per_item: number;
    size_gain: number;
    wide: number;
    tall: number;
    squeeze: number;
  };
  layout: { gap: number; ring: number; probes: number; precision: number };
  camera: { margin: number };
  viewports: Record<string, { w: number; h: number }>;
  act: Record<string, { kind: string; title: string; columns: number }>;
  default_act: { kind: string; title: string; columns: number };
  /** 자리 -> 세계 안 부품. **생김새는 자리가 정한다**(24-28). */
  slot: Record<string, { tag: string; cls: string; mod?: string }>;
  default_slot: { tag: string; cls: string; mod?: string };
  /** 글이 세로로 쌓이는 자리들 (.rw-body 안에 모인다). */
  stacked: string[];
  /** 든 줄 수 -> 줄 높이 갈래 (머티리얼 56/72/88). */
  line_class: Record<string, string>;
  /** 지각(0~1) -> 사다리 칸. 수치는 디자인 시스템이 정하고 여기선 칸 수만 정한다. */
  ladder: { size_steps: number; density_steps: number };
  /** 관계 -> 묶는 부품 (디자인 시스템 Row·List·Compare). */
  axis: Record<string, string>;
  /** 한 줄에 넣을 수 있는 수 등의 한계. */
  limits: { row_items: number };
  /** 온도 -> 뜻이 있는 색 갈래. 문턱값은 설정에서 읽는다. */
  tone: { caution_above: number; quiet_below: number };
  shape: Record<string, string>;
  anchor: Record<string, string>;
  material: Record<string, MaterialSpec>;
  default_material: MaterialSpec;
  bind: { max_repeat: number; max_label: number };
  label: {
    min_px: number;
    max_px: number;
    pad: number;
    number_units: [string, number][];
    decimals: number;
    max_per_entity: number;
  };
  relation: {
    order_axis: string;
    compare_axis: string;
    cause_line: number;
    contain: string;
  };
  perception: {
    warmth_shift: number;
    density_gap: number;
    opening_min: number;
    motion_ms: number;
    emphasis_ring: number;
  };
}

export interface Biomes {
  version: string;
  biomes: Record<string, Record<string, number | string>>;
}

export interface GenesisConfig {
  root: string;
  ideal: Ideal;
  outputRules: Prose;
  /** 사람 말을 알아듣는 규칙 (관문 4). AI 의 일 ③ — 알아듣기만 하고 정하지 않는다. */
  askRules: Prose;
  elements: Elements;
  principles: Principles;
  personas: Personas;
  biomes: Biomes;
  render: RenderConfig;
  /** 1세대 조상 (DECISIONS 18장, 24-24). */
  seeds: Seeds;
  /** 수집 — 어디서 자료를 얻나 (입구). 갈아끼운다. */
  sources: { version: string; sources: unknown[] };
  /**
   * 디자인 시스템에서 내려받은 사본 (DECISIONS 24-26). 원본은 아티팩트다.
   * 저장소 쪽에서 값을 새로 짓지 않는다 — CLAUDE.md 디자인 시스템 규칙.
   */
  design: { tokens: unknown; bundleCss: string };
  expressionSchema: Record<string, unknown>;
  askSchema: Record<string, unknown>;
}

export function repoRoot(): string {
  if (process.env['GENESIS_ROOT']) return resolve(process.env['GENESIS_ROOT']);
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

/** --- 로 감싼 앞머리에서 version을 읽고 본문을 돌려준다. */
export function parseIdeal(raw: string, label = 'ideal.md'): Prose {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!m) throw new Error(`${label}: 앞머리(version)가 없다`);
  const front = parseYaml(m[1]!) as { version?: string };
  if (!front?.version) throw new Error(`${label}: version 누락`);
  return { version: front.version, body: raw.slice(m[0].length).trim() };
}

function readYaml<T>(path: string, label: string): T {
  const parsed = parseYaml(readFileSync(path, 'utf8')) as T & { version?: string };
  if (!parsed || typeof parsed !== 'object' || !parsed.version) {
    throw new Error(`${label}: version 누락`);
  }
  return parsed;
}

let cached: GenesisConfig | null = null;

export function loadConfig(root = repoRoot(), useCache = true): GenesisConfig {
  if (useCache && cached && cached.root === root) return cached;
  const cfg: GenesisConfig = {
    root,
    ideal: parseIdeal(readFileSync(join(root, 'config', 'ideal.md'), 'utf8')),
    outputRules: parseIdeal(
      readFileSync(join(root, 'config', 'output_rules.md'), 'utf8'),
      'output_rules.md',
    ),
    askRules: parseIdeal(
      readFileSync(join(root, 'config', 'ask_rules.md'), 'utf8'),
      'ask_rules.md',
    ),
    elements: readYaml<Elements>(join(root, 'config', 'elements.yaml'), 'elements.yaml'),
    principles: readYaml<Principles>(join(root, 'config', 'principles.yaml'), 'principles.yaml'),
    personas: readYaml<Personas>(join(root, 'config', 'personas.yaml'), 'personas.yaml'),
    biomes: readYaml<Biomes>(join(root, 'config', 'biomes.yaml'), 'biomes.yaml'),
    render: readYaml<RenderConfig>(join(root, 'config', 'render.yaml'), 'render.yaml'),
    seeds: readYaml<Seeds>(join(root, 'config', 'seeds.yaml'), 'seeds.yaml'),
    sources: readYaml<{ version: string; sources: unknown[] }>(
      join(root, 'config', 'sources.yaml'),
      'sources.yaml',
    ),
    design: {
      tokens: JSON.parse(readFileSync(join(root, 'config', 'design', 'tokens.json'), 'utf8')) as unknown,
      bundleCss: readFileSync(join(root, 'config', 'design', 'bundle.css'), 'utf8'),
    },
    expressionSchema: JSON.parse(
      readFileSync(join(root, 'schema', 'expression.schema.json'), 'utf8'),
    ) as Record<string, unknown>,
    askSchema: JSON.parse(
      readFileSync(join(root, 'schema', 'ask.schema.json'), 'utf8'),
    ) as Record<string, unknown>,
  };
  if (useCache) cached = cfg;
  return cfg;
}
