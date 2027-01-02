# afterroom-web-node
- **Lifecycle**: STANDALONE_DEPLOY
- **Status**: draft
- **Port**: 3055
- **Auth**: serviceKey `afterroom`

## 워크스페이스 대원칙
../CLAUDE.md 를 따른다. Node 24, 브라우저 WebGL2 및 Canvas 2D. 테스트는 npm test.

## 인증 결정표
| 항목 | 결정 |
|---|---|
| serviceKey | afterroom, game |
| 등급 | visitor, player, superadmin |
| visitor | 모든 로그인 계정과 동일하게 친구 검색·신청·응답·접속 상태 확인과 게임 초대 가능 |
| superadmin | Auth is_super_admin 기반. 방장 및 친구 검사를 동일 적용 |
| OIDC | confidential authorization code, PKCE S256, nonce, state |
| callback | http://localhost:3055/auth/callback 또는 PUBLIC_ORIGIN 아래 동일 경로 |
| 시작 | GET /auth/login 으로 OhAuth 이동. 홈에서 지원 여부를 확인한 뒤 prompt=none으로 기존 SSO 자동 연결 |
| 검증 | 서버 서명·만료·정책 검사 및 갱신, HttpOnly 세션 쿠키, 최대 7일간 서버 측 암호화 갱신 정보로 재접속 복원 |
| 인가 | 로그인한 방장이 Chat 친구를 게임에 초대한다. 수락 시 관계를 다시 확인한다. 게스트는 코드로 참가한다. |
| 거부 | 해당 세션에 오류 안내, 카카오 게임 제한 준수 |
| 서비스 credential | 별도 없음. 사용자 토큰으로 chat-api-nest 사용 |
| 환경 변수 | .env.example 참조. 브라우저에 비밀값 및 토큰 전송 금지 |

## 검토
public/ 브라우저, server/ 경기 및 세션, modeling/ Blender 모델 생성. npm run lint, npm run typecheck, npm test, npm run test:browser, npm run test:journal, npm run test:sharing, npm run test:eras, npm run test:emotes, npm run test:mobile-recovery, npm run test:deadline, npm run test:spray, npm run test:progression, npm run test:auth, npm run test:friends 순으로 검증. 루트 계획은 ../.idea/completed/AFTERROOM.md. 소스 직접 실행으로 빌드 산출물 없음.

## Build Artifact Retention
[.build-artifacts.json](.build-artifacts.json) 기준. Node는 소스 그대로 실행하며 별도 번들은 없다. Blender 모델 원본, 편집 스크립트와 웹 메시를 함께 유지한다. 플랫폼별 최신 검증 빌드만 보존하는 루트 원칙 25를 따른다.

## 방과 시간대
달리기는 두 모드에 공통으로 적용한다. `server/movement.mjs`는 실제 이동 거리와 경과 시간으로 5초를 한도로 적용하고 소진 후 3초 동안 느린 걸음으로 제한한다. `me.sprint`는 본인에게만 전달한다. `public/rules.mjs`의 `travelDistance`는 서버와 로컬 이동 예측에서 함께 사용한다. `npm run test:sprint`로 두 시점의 실제 입력과 서버 속도를 비교한다.

서버가 시드에 따라 방 연결과 목표 시간대를 정한다. `server/world.mjs`의 `passage`는 문에 `past` 값이 없으면 시간대를 유지하고, 값이 있으면 그 시간대로 전환한다. 소지품의 `shift` 효과는 일반 이동의 결과를 반전한다. 마지막 문은 목표 시간대에서만 탈출 방으로 연결되며, 다른 시간대에서는 그 시간대의 시작 방으로 돌아간다. `server/game.mjs`는 이동과 자명종 판정에 같은 경로를 사용한다. 목표 전화기와 도착 판정은 목표 시간대에만 존재한다. `tests/era-routes.test.mjs`에서 빈손으로 탈출할 수 있는지 경로 탐색과 실제 이동 명령으로 검증한다.

화면은 방의 `propSet`으로 두 소품 세트 중 하나를 선택한다. 바닥, 서랍 안, 손에 들고 있는 물건 모두 같은 기준을 적용한다. 튜토리얼 도움말의 아이템 탭은 3D에서 `public/guide-items/`의 사진을, 도트 모드에서 실제 플레이와 같은 `public/pixel/props.png`를 사용한다. Blender MCP와 도트 원화의 재생성 방법은 [모델링 문서](modeling/README.md)를 따른다.

튜토리얼의 도움말은 처음 입장할 때 자동으로 열린다. `public/tutorial-help.mjs`는 중복 표시를 막기 위해 현재 연습 식별자를 sessionStorage에, 자동 표시를 끈 설정은 사용자별로 localStorage에 둔다. 도움말을 닫아도 연습 메뉴에서 다시 볼 수 있다. PC와 터치 탭, 사진과 설정 저장, 일반 경기의 비노출을 `npm run test:help`로 검증한다.

## 도트 탐사

`server/http.mjs`가 이벤트 정책 및 방장 선택을 검증하고 `server/game.mjs`가 현재 방의 `room.pixel`만 판정한다. `AFTERROOM_PIXEL_EVENT` 기본값은 `optional`이며 `on`과 `off`도 지원한다. `AFTERROOM_PIXEL_ROOMS`는 도트 표시를 강제할 방 ID 목록이다. 서버가 정한 다른 방의 모드와 경로를 사용자에게 미리 노출하지 않는다.

`public/play.mjs`는 단일 이동·상호작용·음향·네트워크 처리를 사용하고 방마다 3D와 `public/pixel/scene.mjs`의 2D 렌더러를 전환한다. 2D 전용 경기에서 WebGL을 초기화하지 않는다. 대화창은 `pixel/talk.mjs`, 스프레이는 `pixel/paint.mjs`와 공용 `spray.mjs`가 담당한다. `npm run test:pixel`, `npm run test:pixel-paint`, `npm run test:pixel-render`로 전환, 입력, 표면 좌표, 화면과 저장 상태를 확인한다.

## 게임 저장
개인 탐사일지(`public/journal.mjs`)는 본인이 그린 도식과 화면 위치만 같은 탭의 sessionStorage에 기록한다. 사용자 ID, 방 코드와 게임 시작 시각으로 경기를 구분한다. 일반 경기의 실제 방·시드·조건으로 지도를 자동 작성하지 않는다. 메모용 소품 `notebook`은 게임 안에서 글을 남기는 별개 물건이다.

`public/room-shapes.mjs`의 도형 순서는 기존 시드와 호환돼야 한다. `public/journal-floor.mjs`는 같은 평면을 일지용 크기로 그린다. `afterroom.journal.v1`의 방 모양 `shape`, 방 중심 기준 사물 좌표 `x, y`, 직접 기록한 `state`는 선택 사항이다. 값이 없는 기존 일지는 사각형과 자동 배치로 읽는다. 사물의 현재 상태와 문 연결의 `condition`은 독립적이다. 실시간 공유 중 드래그 좌표는 일지 전체 기준이며 사물 이동에는 원본 방 ID와 사물 ID를 함께 보낸다. 놓기 전에는 저장 이력과 칠판에 반영하지 않는다.

`POST /api/journal`은 현재 경기 참가자의 동의와 접근 거리를 확인한다. 직접 공유는 같은 방·시간대에서 가까운 두 사람이 요청과 수락을 마친 뒤에만 시작한다. `server/journal-sharing.mjs`는 변경된 도식과 지도 좌표 기준 커서를 교환하고 종료 시 삭제한다. 각 지도 화면의 중심·배율과 실행 취소 이력은 전송하지 않는다. 일반 상태 응답에는 참가자의 공유 상태와 상대 정보만 포함한다.

칠판 앞에서 `readBoard`(E)는 소지품과 게시 이력에 관계없이 작성자 목록 또는 선택한 사본을 반환한다. 열람만으로도 칠판의 문 조건을 충족한다. `saveBoard`(F)는 서버가 확인한 현재 손의 물건이 분필일 때만 내 사본을 저장하거나 교체한다. `server/game.mjs`는 칠판별·작성자별 사본을 경기 동안만 유지하며 과거 기록은 현재에도 반영한다. `server/tutorial-journal.mjs`에 정의한 가상 탐사원의 예시는 튜토리얼에서만 생성한다.

방·소품·세션은 단일 Node 프로세스가 관리한다. 코인, 보유 수량, 투표와 지급 내역은 서버 전용 DATA_DIR의 SQLite에 기록한다. 재시작 복구 시 같은 경기를 두 번 정산하지 않는다. 운영 컨테이너는 /app/.data에 영구 볼륨을 붙인다. 게스트 쿠키와 OhAuth 지갑은 별도 보관한다. 튜토리얼에는 정산·소모 경로가 없다.
