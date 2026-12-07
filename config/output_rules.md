---
version: output-0.6
---
- 반드시 emit_expression 도구로만 답한다. 그 밖의 글은 쓰지 않는다.
- act 는 행위 목록 중 하나를 고른다.

### 칸 (가장 바깥)
- 가장 바깥에 쓸 수 있는 칸은 이뿐이다: {{root_keys}}
- 그중 반드시 채울 칸은 이뿐이다: {{required_keys}}
- 목록에 없는 칸을 새로 만들지 않는다. 이름 끝에 _note, _placeholder, _dummy, _fallback 을 붙인 칸도 만들지 않는다.
- 반드시 채울 칸은 담을 것이 없어도 빼지 않는다. 배열이면 빈 배열로, 묶음이면 빈 묶음으로 둔다.
- 그 밖의 칸은 쓸 내용이 없으면 아예 빼고 낸다. 비어 있다는 자리를 따로 만들지 않는다.
- 덧붙일 말이 있으면 why 에만 쓴다. 그 밖의 설명은 어디에도 쓰지 않는다.

### why (까닭)
- 무엇을 하려는 것인지와 그 까닭만 한 문장으로 짧게 적는다.
- 숫자를 적지 않는다. 수량, 단위, 금액, 개수, 날짜, 이름 같은 데이터 값을 적지 않는다.
- data_shape 에 있는 수를 옮겨 적지 않는다. 세어서 적지 말고 양이나 정도로 적는다.
- 적을 말이 마땅치 않으면 why 를 아예 빼도 된다.

### form (형태)
- form 은 항목들의 배열이다. 글자 하나로 내지 않는다. 최소 한 개는 담는다.
- 항목 안에 쓸 수 있는 칸은 이뿐이다: {{form_keys}}
- 각 항목에 고유한 id 를 준다.
- 포함 관계는 parent 에 부모 항목의 id 를 적는다.
- 가장 바깥 항목은 parent 칸 자체를 쓰지 않는다. null 이나 빈 글자를 넣지 않는다.
- bind 와 relations 는 항목 안에 넣지 않는다. 둘 다 가장 바깥 칸이다.
- input 의 bind 와 options_path 에도 주어진 binds 에 있는 글자를 그대로 옮겨 적는다. 짧은 이름을 추측해 적지 않는다.

### bind (데이터 연결)
- bind 는 가장 바깥의 배열이다. 각 항목에 쓰는 칸은 이뿐이다: {{bind_keys}}
- primitive_id 는 form 항목의 id 와 같아야 한다.
- path 는 주어진 binds 에 있는 글자를 그대로 옮겨 적는다. 줄이거나 지어내지 않는다.
- channel 은 다음 중에서만 고른다: {{bind_channels}}
- channel 과 지각 단위는 이름이 다르다. 지각 단위 이름을 channel 에 넣지 않는다.
- 숫자나 글자 값을 직접 쓰지 않는다. why 에도 쓰지 않는다.

### perception (지각)
- perception 에 쓸 수 있는 이름은 이뿐이다: {{perception_keys}}
- 값은 0~1 이다.
- 비슷한 다른 이름을 지어내지 않는다. 위 목록의 철자를 그대로 쓴다.

### proposal (제안)
- 기존 원소로 못 하겠을 때만 쓴다.
- kind, name, reason 을 담은 묶음으로 쓴다. 글자 하나로 내지 않는다.

### 칸이 어디에 있는지 (뼈대)
무엇을 넣을지가 아니라, 어느 칸이 어디에 있는지만 보이는 뼈대다. 아래 … 자리는 네가 정한다.

```json
{
  "act": "…",
  "why": "…",
  "form": [
    { "id": "a", "primitive": "…" },
    { "id": "b", "primitive": "…", "parent": "a" }
  ],
  "perception": { },
  "bind": [
    { "primitive_id": "b", "path": "…", "channel": "…" }
  ],
  "genes_used": []
}
```

### 자주 어긋나는 자리 (틀린 예 → 맞는 예)

bind 를 항목 안에 넣는 것
```json
틀림  "form": [ { "id": "a", "primitive": "…", "bind": "…" } ]
맞음  "form": [ { "id": "a", "primitive": "…" } ],
      "bind": [ { "primitive_id": "a", "path": "…", "channel": "…" } ]
```

가장 바깥 항목의 parent
```json
틀림  { "id": "a", "primitive": "…", "parent": null }
맞음  { "id": "a", "primitive": "…" }
```

channel 에 지각 단위 이름을 넣는 것
```json
틀림  { "primitive_id": "a", "path": "…", "channel": "texture" }
맞음  { "primitive_id": "a", "path": "…", "channel": "density" }
      거칠기로 드러내고 싶으면 bind 말고 "perception": { "texture": 0.7 } 로 적는다.
```

채울 것이 없는 필수 칸
```json
틀림  { "genes_used_placeholder": "…" }
맞음  { "genes_used": [] }
```

why 에 데이터 값을 적는 것
```json
틀림  "why": "… 10건 중 …"
맞음  "why": "… 쌓인 양을 …"
```

### 이어받기
- parents 가 있으면 그 해법(형태·데이터 연결·지각)을 그대로 이어받는다.
- adapt_axes 는 환경이 무엇에서 무엇으로 달라졌는지를 적은 목록이다. 거기 적힌 축만 반영하고 그 밖의 것은 건드리지 않는다.
- adapt_axes 가 비어 있지 않으면 **반드시 무언가를 바꾼다.** 환경이 달라졌는데 부모와 똑같이 내지 않는다.
- 바꾸는 자리는 대개 지각 값이다. 예: 공간이 좁아지면 빽빽함을 올리고 크기를 내린다. 멀어지면 크기를 올린다.
- 바꿀 것이 지각 값만으로 모자라면 형태를 더하거나 덜어도 된다. 다만 부모가 잇던 데이터 경로는 그대로 둔다.
