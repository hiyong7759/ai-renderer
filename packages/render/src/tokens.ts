/**
 * 디자인 시스템 토큰 -> CSS 변수 (DECISIONS 24-26·24-27).
 *
 * 값은 전부 `config/design/tokens.json` 에서 온다. 여기서 수치를 짓지 않는다.
 * 변수 이름은 디자인 시스템의 `bundle.css` 가 쓰는 이름과 같아야 한다 (`var(--ink)` 등).
 */
export interface DesignTokens {
  name: string;
  color: {
    themes: { id: string; name: string }[];
    tokens: { name: string; value: Record<string, string> | string; usage?: string }[];
  };
  type: {
    families: Record<string, string>;
    groups: { name: string; family: string; styles: TypeStyle[] }[];
  };
  [family: string]: unknown;
}

export interface TypeStyle {
  name: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: number | string;
  usage?: string;
}

interface PlainFamily {
  tokens: { name: string; value: string | Record<string, string> }[];
}

const isPlainFamily = (v: unknown): v is PlainFamily =>
  !!v && typeof v === 'object' && Array.isArray((v as PlainFamily).tokens);

/** 그 테마의 값. 값이 하나뿐이면 그대로, 테마별이면 골라 쓰고 없으면 첫 테마 것. */
function at(value: string | Record<string, string>, theme: string, first: string): string | null {
  if (typeof value === 'string') return value;
  return value[theme] ?? value[first] ?? null;
}

/** 한 테마의 변수 묶음. 색 말고 다른 갈래는 테마를 가리지 않는다. */
function vars(tokens: DesignTokens, theme: string, firstTheme: string, colorOnly: boolean): string[] {
  const out: string[] = [];
  for (const t of tokens.color.tokens) {
    const v = at(t.value, theme, firstTheme);
    if (v) out.push(`--${t.name}:${v}`);
  }
  if (colorOnly) return out;
  for (const [key, fam] of Object.entries(tokens)) {
    if (key === 'color' || key === 'type' || !isPlainFamily(fam)) continue;
    for (const t of fam.tokens) {
      const v = at(t.value, theme, firstTheme);
      if (v) out.push(`--${t.name}:${v}`);
    }
  }
  for (const [key, stack] of Object.entries(tokens.type.families)) out.push(`--font-${key}:${stack}`);
  return out;
}

/** 토큰 전부를 CSS 로. 첫 테마가 기본, 나머지는 보는 설정에 따라 바뀐다. */
export function tokensCss(tokens: DesignTokens): string {
  const themes = tokens.color.themes;
  const first = themes[0]?.id ?? 'light';
  const lines = [`/* ${tokens.name} — config/design/tokens.json 에서 나온 것. 여기서 짓지 않는다 */`];
  lines.push(`:root{${vars(tokens, first, first, false).join(';')};color-scheme:${first === 'dark' ? 'dark' : 'light'}}`);
  for (const t of themes.slice(1)) {
    const scheme = t.id === 'dark' ? 'dark' : 'light';
    lines.push(
      `@media (prefers-color-scheme:${scheme}){:root:not([data-theme="${first}"]){` +
        `${vars(tokens, t.id, first, true).join(';')};color-scheme:${scheme}}}`,
    );
    lines.push(
      `:root[data-theme="${t.id}"]{${vars(tokens, t.id, first, true).join(';')};color-scheme:${scheme}}`,
    );
  }
  return lines.join('\n');
}

/** 글자 단 하나를 CSS `font` 값으로. 없으면 null. */
export function typeFont(tokens: DesignTokens, name: string): string | null {
  for (const g of tokens.type.groups) {
    const s = g.styles.find((x) => x.name === name);
    if (s) return `${s.fontWeight} ${s.fontSize}/${s.lineHeight} var(--font-${g.family})`;
  }
  return null;
}

/** 이름으로 토큰 값 하나. 설정에서 읽는다는 뜻을 지키려 코드가 값을 적지 않게 한다. */
export function tokenValue(tokens: DesignTokens, name: string): string | null {
  const first = tokens.color.themes[0]?.id ?? 'light';
  for (const t of tokens.color.tokens) if (t.name === name) return at(t.value, first, first);
  for (const [key, fam] of Object.entries(tokens)) {
    if (key === 'color' || key === 'type' || !isPlainFamily(fam)) continue;
    for (const t of fam.tokens) if (t.name === name) return at(t.value, first, first);
  }
  return null;
}
