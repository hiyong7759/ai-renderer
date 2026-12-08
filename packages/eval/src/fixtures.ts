import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface FixtureRequest {
  id: string;
  utterance: string;
  act_hint?: string;
}

export interface Fixture {
  id: string;
  dir: string;
  data: unknown;
  data_kind: string;
  requests: FixtureRequest[];
}

export interface Environments {
  environments: Record<string, Record<string, number | string>>;
}

export function loadFixtures(root: string): Fixture[] {
  const base = join(root, 'fixtures');
  return readdirSync(base)
    // 고정 세트는 requests.json 을 가진 폴더만이다.
    // fixtures/ 아래에는 다른 쓰임의 폴더도 있다(포털 자료, 말 모음).
    .filter((d) => statSync(join(base, d)).isDirectory() && existsSync(join(base, d, 'requests.json')))
    .sort()
    .map((d) => {
      const reqs = JSON.parse(readFileSync(join(base, d, 'requests.json'), 'utf8')) as {
        data_kind: string;
        requests: FixtureRequest[];
      };
      return {
        id: d,
        dir: join(base, d),
        data: JSON.parse(readFileSync(join(base, d, 'data.json'), 'utf8')),
        data_kind: reqs.data_kind,
        requests: reqs.requests,
      };
    });
}

export function loadEnvironments(root: string): Environments {
  return JSON.parse(readFileSync(join(root, 'fixtures', 'environments.json'), 'utf8')) as Environments;
}
