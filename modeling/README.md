# Afterroom 소품 제작

![칠판, 냉장고, 스탠드, 탐사원, 서류함, 의자, 페인트 스프레이, 빈 캔, 분필 상자, 라디오, 수첩, 자명종, 전화기, 휴대폰, 열린 서랍장, 손잡이와 비상구 밀대의 Blender 렌더](studio.png)

[Afterroom.blend](Afterroom.blend)에 각 소품을 독립 메시로 담았다. Asset Browser에서 꺼내 쓰거나 F12로 전체 장면을 렌더할 수 있다. 게임의 3D 장면은 [public/models](../public/models) 아래의 JSON 파일을 사용한다. Blender와 Python은 모델이나 도움말 이미지를 다시 만들 때만 필요하다.

## Blender MCP로 다시 만들기

Blender 5.0.1, Python 3.13, MCP for Blender 2.7.0으로 확인했다. 아래 명령을 게임 저장소에서 실행한다. Blender는 `BLENDER_BIN`, PATH의 `blender`, macOS 응용 프로그램 폴더 순으로 찾는다. **재생성하면 기존 .blend, studio.png, JSON 파일을 덮어쓴다.** 직접 편집한 사본은 먼저 별도로 저장한다.

```sh
python3.13 -m venv /tmp/afterroom-models
/tmp/afterroom-models/bin/python -m pip install mcp-for-blender==2.7.0
/tmp/afterroom-models/bin/python -B modeling/mcp_build.py
node --test modeling/models.test.mjs
```

기존 워크스페이스에서 같은 버전을 사용한다면 위 첫 세 줄을 `../.dev/puff-rush/mcp-env/bin/python -B modeling/mcp_build.py`로 대체할 수 있다.

[mcp_build.py](mcp_build.py)는 임시 프로필로 Blender를 백그라운드 실행한다. 표준 입출력으로 연결한 MCP 클라이언트에서 `execute_blender_code`를 호출하면 [headless_addon.py](headless_addon.py)가 내장 애드온으로 [build.py](build.py)를 실행한다. 이 어댑터는 루프백 임시 포트에서 지정된 프로젝트 빌드와 상태 조회만 허용한다. 사용자 프로필에 애드온을 설치하지 않는다.

## 메시 계약

- [objects.py](objects.py)에서 물체를 조립하고 [geometry.py](geometry.py)에서 Blender 메시와 WebGL 데이터를 만든다. 쇼케이스 위치와 카메라 회전은 웹 메시에서 제외한다.
- 일반 소품은 바닥 중심을 원점으로 두고 미터 단위를 쓴다. 위는 +Y, 정면은 +Z다. `positions`와 `normals`는 XYZ, `colors`는 0~1 사이의 sRGB를 RGB 순으로 나열한다. `indices`는 삼각형마다 반시계 방향 정점 인덱스 3개를 쓴다.
- 칠판 필기면 중앙은 (0, 1.30, 0.038), 여백을 제외한 면적은 1.58 × 0.95m다. 스탠드 갓의 중심 높이는 1.52m다.
- 스프레이 캔은 지름 0.16m, 높이 0.43m다. 분사구는 +Z 방향이고 출구 중심은 (0, 0.411, 0.0315)다.
- `sprayEmpty.json`은 허리가 찌그러진 금속 캔이다. 크기는 폭 0.175m, 높이 0.343m, 깊이 0.160m다. `chalk.json`은 낱개 분필을 포함한 열린 종이 상자이고 폭 0.273m, 높이 0.280m, 깊이 0.206m다.
- `mobile.json`은 안테나가 달린 흑연색 휴대폰이다. 버튼을 포함한 폭은 0.165m, 높이는 0.38m, 깊이는 0.0935m다. 청록 액정은 정면 (0, 0.222, 0.043)에 있고, sRGB 값은 (0.369, 0.984, 0.843)이다.
- `phone.json`의 `handsetFirst`부터 마지막 정점까지가 수화기다. 전화기 전체 높이는 1.23m, 표시등 정면 중심은 (0, 0.822, 0.282)이고 반지름은 0.014m다.
- `cabinetOpen.json`은 닫힌 `cabinet.json`과 원점을 공유한다. 맨 위 서랍이 +Z 방향으로 0.46m 나와 있다. 소품 바닥 중심을 (0, 1.077, 0.475)에 두면 폭 0.70m, 깊이 0.43m 안에 들어간다. 서랍 안 물건은 렌더러에서 추가한다.
- 문 부품은 게임의 정지 위치에서 손잡이가 움직이는 축을 원점으로 쓴다. `lever.json`은 +Z축을 중심으로 왼쪽으로 0.20m 뻗으며 뒷면은 Z = −0.066m에서 고정판에 닿는다. `pushBar.json`은 중심 기준 폭 0.96m, 높이 0.082m, 깊이 0.065m다. 고정판과 받침은 방에서 생성한다.
- [models.test.mjs](models.test.mjs)는 게임에 등록된 소품과 캐릭터의 바닥 높이, 상호작용 높이, 색상, 법선, 인덱스와 삼각형 방향을 확인한다.

## 탐사원과 소지품

[explorer.py](explorer.py)는 탐사원 본체와 장비를 만들고, [grips.py](grips.py)는 양팔의 기본 자세와 물건을 드는 오른팔 자세 5개, 검지를 뻗은 왼손을 만든다. 오른쪽은 탐사원 좌표의 −X 방향이다. 모든 팔은 본체와 같은 원점을 사용한다. 대체 팔은 Blender의 뷰포트와 스튜디오 렌더에서 숨겨 두었다.

| 메시 | 물체 | 접촉 위치 |
|---|---|---|
| `gripCan` | 스프레이, 빈 캔 | 원통을 감싼 손가락과 반대쪽 엄지 |
| `gripMobile` | 휴대폰 | 액정 아래쪽 본체 양옆 |
| `gripPalm` | 수첩, 분필, 자명종 | 위를 향한 손바닥과 손가락, 자명종의 두 발 |
| `gripHandle` | 라디오 | 상단 가로 손잡이 |
| `gripChair` | 의자 | 두꺼운 등받이 위쪽 모서리 |
| `pointHand` | 방향 가리키기 | 왼쪽 팔꿈치와 손목의 기존 소매 |

- 일반 자세에서 빈손일 때는 `player.json`을 끝까지 그린다. 소지품이 있으면 `restArmFirst`개까지의 **인덱스**를 그리고 해당 오른팔과 소지품을 같은 몸체 변환으로 이어 그린다. 물체의 원점과 배율은 [player.mjs](../public/graphics/player.mjs)의 `grips`에 둔다.
- [geometry.py](geometry.py)의 `m.zone`과 `m.limb`는 부품을 추가할 때 선택한다. Blender의 `dye.*`와 `limb.*` 정점 그룹은 JSON에서 `dyeZones`와 `limbs`로 내보낸다. 각 그룹은 `[첫 정점, 정점 수]` 쌍의 목록이다. 재질이나 법선이 달라져 분할된 정점도 원래 그룹에 포함한다.
- `sockets`는 탐사원 좌표의 관절과 장비 부착점 15개다. 머리 위·얼굴·가슴·벨트·등의 위치, 양쪽 어깨·팔꿈치·골반·무릎·어깨 패치의 위치를 담는다. 염색 영역과 부착점은 렌더링 및 후속 장비 제작을 위한 정보다.
- 모델 검사에서는 실제 게임의 배율과 위치를 사용한다. 소지품 표면과 장갑의 접촉점이 3mm 이내인지, 기본 오른팔만 안전하게 빼고 교체할 수 있는지, 염색과 관절 범위가 겹치거나 빠지지 않는지 검사한다.

## 제스처

[동작 계산](../public/graphics/gestures.mjs)과 [게임 셰이더](../public/graphics/program.mjs)가 걷는 자세에 어깨·팔꿈치·무릎, 허리와 목 회전을 더한다. 후드부터 등 장비 바로 전까지의 정점은 머리와 함께 움직인다. 소지품에는 장갑과 같은 상체 회전을 적용한다.

기본 왼팔과 오른팔의 아래쪽 메시가 그 순서대로 인덱스 배열 끝에 와야 한다. 가리킬 때는 왼쪽 아래팔만 `pointHand.json`으로 바꾼다. [왼손 전용 생성기](mcp_point_hand.py)로 다른 모델에 영향을 주지 않고 이 한 파일만 다시 생성할 수 있다.

```sh
../.dev/puff-rush/mcp-env/bin/python -B modeling/mcp_point_hand.py
node --test modeling/models.test.mjs tests/gesture-render.test.mjs
```

## 과거형 소품

[Afterroom-past.blend](Afterroom-past.blend)와 [웹 메시 14종](../public/models/past/)은 별도 세트다. [past.py](past.py)는 기존 [geometry.py](geometry.py)의 메시 조립·내보내기를 재사용한다. 청록 법랑과 황동을 쓴 스탠드와 냉장고, 호두나무 서랍장, 등살이 있는 의자, 사각 분필, 양각 표지 수첩 등 기존 소품과 형태가 다른 모델을 같은 좌표계로 만든다.

아래 명령은 위와 동일한 Blender MCP 환경에서 과거형 원본과 웹 메시만 교체한다. 직접 편집한 원본이 있다면 먼저 별도 보관한다.

```sh
../.dev/puff-rush/mcp-env/bin/python -B modeling/mcp_past.py
node --test tests/period-models.test.mjs
```

- `--stage <폴더>`를 지정하면 새 메시와 원본을 지정 폴더에서 먼저 검토할 수 있다. `--compare <폴더>`를 추가하면 전체 스튜디오, 가구, 소형 소품, 위에서 본 소품의 비교 렌더를 저장한다. 비교 시트는 위가 현재형, 아래가 과거형이다.
- `cabinetOpen`과 `sprayEmpty`도 과거형을 갖는다. 칠판, 전화기 수화기 경계와 표시등, 열린 서랍의 바닥, 휴대폰 액정 색, 물건을 쥐는 점은 현재형과 같은 게임 좌표를 사용한다.

## 튜토리얼 아이템 사진

두 시대의 메시를 변경했다면 위 Blender MCP 환경에서 사진도 다시 렌더링한다.

```sh
/tmp/afterroom-models/bin/python -B modeling/guide_previews.py
node --test tests/period-models.test.mjs
npm run test:help
```

[guide_previews.py](guide_previews.py)는 웹에서 사용하는 삼각형, 법선, 색상을 Blender로 가져와 소품별로 현재·과거의 각도와 배율을 맞춘다. 기본 상태의 소품 12쌍을 [public/guide-items](../public/guide-items)와 그 아래 `past/`의 320×240 투명 PNG에 덮어쓴다. 이 작업은 게임 메시와 Blender 원본을 수정하지 않는다. 웹 서버는 저장된 이미지를 그대로 제공한다.

## 도트 탐사 에셋

원화와 변환 도구는 이 폴더에 보관한다. Node 24와 FFmpeg가 있는 환경에서 저장소 루트 기준으로 아래 명령을 실행하면 `public/pixel/`의 PNG를 교체한다. 웹 서버와 브라우저에는 완성된 파일만 필요하다.

```sh
node modeling/pixel_explorer.mjs
node modeling/pixel_props.mjs
sh modeling/pixel-room.sh
node --test tests/pixel-explorer.test.mjs tests/pixel-props.test.mjs tests/pixel-field.test.mjs
npm run test:pixel-render
```

- **탐사원**은 [기준 원화](pixel-explorer/master.png)에서 [다섯 방향](pixel-explorer/turn.png), [방호복](pixel-explorer/suit.png), [장비](pixel-explorer/gear.png)를 따로 그렸다. [부품 분리](pixel-explorer/parts.mjs)와 [동작 조립](pixel_explorer.mjs)을 거쳐 8방향의 걷기와 달리기를 각각 12프레임으로 만든다. 상체와 다리를 따로 저장해 동료에게 손짓하거나 물건을 들 때도 걸음이 이어진다. `--proof` 뒤에 기존 폴더를 지정하면 자세 비교 시트가 추가된다. [제작 기록](pixel-explorer/source.txt)에 원화별 참조와 프롬프트를 보관한다.
- **소품**은 [현재](pixel-props-present.png)와 [과거](pixel-props-past.png) 원화에서 각 물건의 외곽을 구한 뒤 종횡비를 유지해 공통 바닥선에 맞춘다. [소품 생성기](pixel_props.mjs)는 기본 12종에 열린 서랍, 빈 캔, 전원, 전화벨, 칠판 기록 수를 반영해 시대마다 25장을 묶는다. [제작 기록](pixel-props.txt)과 두 원화는 도트 전용이다.
- **방과 문**은 [벽지와 카펫](pixel-room.png), [추가 재질](pixel-finishes.png), [문 네 종류의 정면과 옆벽 단면](pixel-doors.png)을 [FFmpeg로 분리·배치](pixel-room.sh)한다. [원본 프롬프트와 배치](pixel-room.txt)를 함께 보존한다. 실제 바닥과 통로는 서버가 제공한 사각형 합집합을 그대로 쓰며 동·서·남·북 벽의 스프레이 위치는 3D와 같은 좌표로 계산한다.
- **글꼴**은 이민서의 [Galmuri](https://github.com/quiple/galmuri) 14와 11 Bold를 사용한다. WOFF2 파일과 함께 [SIL Open Font License 1.1](../public/pixel/OFL.txt)을 배포한다.
