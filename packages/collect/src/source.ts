/**
 * 수집 — 입구 (DECISIONS 2장, MAP 0절 "입구와 출구만 갈아끼운다").
 *
 * 가운데(구성안·상속·검사·자리잡기·번역)는 하나만 만들고, **어디서 자료를 얻나**는
 * 갈아끼운다. 포털은 우리가 모아오고, 프로젝트 안은 이미 거기 있고, 확장은 화면에서 읽는다.
 * 그 셋이 같은 모양으로 들어오게 하는 것이 여기 하는 일이다.
 *
 * **이것은 이 프로젝트의 본론이 아니다**(2장). 본론은 가져온 뒤 어떻게 보여주느냐다.
 * 그래서 쉬운 것부터 — 공개 피드 · 공개 API · 사람이 직접 넣은 것. 로그인은 나중.
 */

/** 자료를 실제로 가져오는 손. 갈아끼운다 — 그물도, 파일도, 가짜도 같은 자리에 꽂힌다. */
export interface Fetcher {
  (url: string): Promise<{ ok: boolean; status: number; body: string }>;
}

export type SourceKind = 'feed' | 'json' | 'hand';

/** 한 군데. `config/sources.yaml` 의 한 줄기. */
export interface Source {
  id: string;
  kind: SourceKind;
  /** feed·json 이 가져올 곳. hand 는 쓰지 않는다. */
  url?: string;
  /** json 에서 어느 가지를 쓸지. 점으로 내려간다. 없으면 통째로. */
  pick?: string;
  /** hand 가 읽을 파일 (저장소 안 상대 경로). */
  file?: string;
  /** 몇 개까지. 넘치면 앞에서 자른다 — 차례는 가져온 그대로다(원칙 2). */
  limit?: number;
}

export interface Gathered {
  id: string;
  kind: SourceKind;
  /** 가져온 자료. 못 가져왔으면 null. */
  data: unknown | null;
  /** 어디서 왔나. 사람에게 그대로 보여준다. */
  from: string;
  /** 못 가져왔으면 왜. 조용히 비우지 않는다. */
  why: string | null;
}

/** 그물로 가져온다. 막히면 던지지 않고 까닭을 들고 돌아온다. */
export const netFetcher: Fetcher = async (url) => {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json, text/xml, */*' } });
    return { ok: res.ok, status: res.status, body: await res.text() };
  } catch (e) {
    return { ok: false, status: 0, body: String(e) };
  }
};
