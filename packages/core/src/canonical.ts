import { createHash } from 'node:crypto';

/**
 * 정규화 JSON: 객체 키를 사전순으로 정렬해 같은 값이면 항상 같은 문자열이 나오게 한다.
 * undefined는 빠지고, 숫자가 아닌 NaN/Infinity는 거부한다(재현성 보장).
 */
export function canonical(value: unknown): string {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'number') {
    if (!Number.isFinite(value as number)) throw new Error('canonical: 유한하지 않은 숫자');
    return JSON.stringify(value);
  }
  if (t === 'string' || t === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(',')}]`;
  if (t === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
  }
  throw new Error(`canonical: 지원하지 않는 값 (${t})`);
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 유전자 id: form_spec 정규화 JSON의 sha256 앞 16자 (SPEC 3.5) */
export function geneId(formSpec: unknown): string {
  return sha256(canonical(formSpec)).slice(0, 16);
}
