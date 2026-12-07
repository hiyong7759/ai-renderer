---
version: output-0.2
---
- 반드시 emit_expression 도구로만 답한다. 그 밖의 글은 쓰지 않는다.
- 정해진 칸 밖의 칸을 새로 만들지 않는다. 덧붙일 말이 있으면 why 에만 쓴다.
- act 는 행위 목록 중 하나를 고른다.

### form (형태)
- form 은 항목들의 배열이다. 글자 하나로 내지 않는다. 최소 한 개는 담는다.
- 각 항목에 고유한 id 를 준다.
- 포함 관계는 parent 에 부모 항목의 id 를 적는다.
- 가장 바깥 항목은 parent 칸 자체를 쓰지 않는다. null 이나 빈 글자를 넣지 않는다.
- 항목 안에 쓸 수 있는 칸은 id, primitive, parent, shape, anchor, material, input, perception 뿐이다.
- bind 와 relations 는 항목 안에 넣지 않는다. 둘 다 가장 바깥 칸이다.

### bind (데이터 연결)
- bind 는 가장 바깥의 배열이다. 각 항목에 primitive_id, path, channel 을 모두 채운다.
- primitive_id 는 form 항목의 id 와 같아야 한다.
- path 는 주어진 binds 에 있는 글자를 그대로 옮겨 적는다. 줄이거나 지어내지 않는다.
- channel 은 다음 중에서만 고른다: {{bind_channels}}
- channel 이름은 지각 단위 이름과 다르다. 지각 단위 이름을 channel 에 넣지 않는다.
- 숫자나 글자 값을 직접 쓰지 않는다. why 에도 쓰지 않는다.

### perception (지각)
- perception 값은 0~1 이다.

### proposal (제안)
- 기존 원소로 못 하겠을 때만 쓴다. kind, name, reason 을 담은 묶음으로 쓴다. 글자 하나로 내지 않는다.

### 이어받기
- parents 가 있으면 그 형태를 이어받고 adapt_axes 에 적힌 축만 바꾼다.
