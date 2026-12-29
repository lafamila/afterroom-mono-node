# AFTERROOM

문 너머에서 본 것을 동료에게 전하고, 모두 함께 마지막 방을 찾아 탈출하는 1~6인 협동 탐사 게임.

## 바로 실행

Node.js 24 이상과 WebGL 2 지원 브라우저가 필요하다. 실행용 npm 패키지나 Blender 설치 없이 시작할 수 있다.

```sh
cd afterroom-web-node
npm start
```

[로컬 게임](http://127.0.0.1:3055)에서 대기실을 만들고 다른 브라우저나 시크릿 창으로 여섯 자리 코드에 참가한다. 한 브라우저 프로필의 탭은 같은 참가자다. 게스트 이름은 홈의 로그인 메뉴에서 바꾼다. 혼자 시작할 수도 있다.

**기존 계정으로 친구 초대**는 [OhAuth·Chat 연동 안내](docs/auth.md)를 따른다. 두 서비스가 빌드된 이 워크스페이스에서는 `npm run dev:social`로 격리된 실제 서비스와 서로 친구인 임시 두 계정을 실행할 수 있다. 출력된 게임 주소에서 각각 로그인한다. 호스트가 친구를 고르면 상대 홈의 편지 버튼에 5분 동안 초대가 뜬다. 초대 수락 때도 친구 관계를 확인한다. Ctrl+C로 격리 환경을 종료한다.

## 탐사

방장이 시드, 방 수(5~30개), 제한 시간(무제한 또는 5·10·15·20·30·60분)을 정한다. 같은 시드와 방 수로 다시 시작하면 같은 세계를 탐사할 수 있다.

- **WASD / Shift** 이동·달리기. 화면 클릭 후 마우스로 둘러본다. 방향키와 드래그도 가능하다.
- **E / F / Q / R** 사용·들기·놓기·소지품 사용.
- **Enter / Esc** 채팅·메뉴. 채팅은 10초 동안 보인다.
- **모바일** 왼쪽 스틱으로 이동하고 오른쪽 화면을 드래그한다. 스틱을 끝까지 밀면 달린다. 물건이나 문 앞에 나타나는 동작을 탭한다. 손에 든 물건은 직접 탭해 사용하고, 두 손가락으로 화면을 탭하면 메뉴가 열린다.
- **스프레이**를 들고 가까운 벽을 클릭하거나 터치해 그린다. 누른 채 움직이면 선이 이어진다. R 또는 손에 든 캔을 탭해 그리기와 시점 이동을 전환한다. 마우스 오른쪽 버튼을 누르고 드래그해 둘러볼 수도 있다.

## 실행 구조와 검증

서버가 이동 속도·충돌과 상호작용 거리, 목적지, 남은 시간, 채팅 수신자를 판정한다. 브라우저가 본인 시점의 상태를 약 160ms 간격으로 동기화한다. 벽 그림은 방별로 최근 약 1,536개 좌표를 유지하며 한도를 넘으면 오래된 선 조각부터 지운다. 방 정보, 기록, 세션은 단일 Node 프로세스의 메모리에 있다. 새로고침해도 같은 세션으로 복귀한다. 3분 이상 통신이 끊기면 방에서 제외되고, 방장이 나가면 남은 첫 참가자에게 권한이 넘어간다. 서버를 재시작하면 경기가 초기화된다. 별도 DB 마이그레이션이나 시드 적재는 없다.

```sh
npm run lint
npm run typecheck
npm test
npm run test:browser
npm run test:spray
npm run test:auth
```

타입 검사는 tsc와 로컬 또는 이웃 Auth 프로젝트의 Node 타입을 사용한다. 브라우저 검사는 기존 Playwright Core와 대응 Chromium이 필요하며 `PLAYWRIGHT_CORE_PATH`에 index.mjs 절대 경로를 지정할 수 있다. 같은 변수를 설정하고 npm test를 실행하면 Chromium 오디오 렌더 검사도 포함된다. `SHOT_DIR`에는 화면을 저장할 기존 디렉터리를 지정한다. 인증 통합 검사의 선행 조건은 [인증 문서](docs/auth.md)를 참고한다.

## 컨테이너

```sh
docker build -t afterroom-web-node:local .
docker run --rm -p 127.0.0.1:3055:3055 --env-file .env -e PORT=3055 -e HOST=0.0.0.0 -e NODE_ENV=production afterroom-web-node:local
```

운영은 HTTPS 공개 주소와 별도 승인된 OIDC 클라이언트, Chat 허용 목록이 필요하다. 리버스 프록시에서 원래 Origin을 유지한다. 컨테이너에서 localhost는 컨테이너 자신을 가리킨다. 상태 확인은 GET /health. 로컬 게스트 연습용 컨테이너는 `docker run --rm -p 127.0.0.1:3055:3055 -e NODE_ENV=development afterroom-web-node:local`로 시작한다.

[Blender MCP 제작 과정·렌더](modeling/README.md) · [Pretendard 라이선스](docs/Pretendard-LICENSE.txt). 메뉴 배경은 생성 이미지이며 실내 화면은 WebGL 2가 실시간으로 그린다. 효과음은 Web Audio로 합성한다.
