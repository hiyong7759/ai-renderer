import { readFileSync, readdirSync, statSync } from 'node:fs';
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
    .filter((d) => statSync(join(base, d)).isDirectory())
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
