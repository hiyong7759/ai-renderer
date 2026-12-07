import { createHash } from 'node:crypto';

/**
 * 정규화 JSON: 객체 키를 사전순으로 정렬해 직렬화한다.
 * 같은 내용이면 항상 같은 문자열 → 같은 해시(재현성 전제).
 */
export function canonical(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error(`정규화 불가 숫자: ${String(value)}`);
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(normalize);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined) continue;
    out[key] = normalize(v);
  }
  return out;
}

export function sha256(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

/** 유전자 id = form_spec 정규화 JSON의 SHA-256 앞 16자 (SPEC 3.5) */
export function geneId(formSpec: unknown): string {
  return sha256(canonical(formSpec)).slice(0, 16);
}
