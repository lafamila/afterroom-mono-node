# Afterroom 로그인과 친구 초대

## 로컬에서 두 계정으로 해 보기

다음 명령은 운영용 비밀값 없이 실제 `auth-api-nest`와 `chat-api-nest`를 임시 포트에서 실행한다. Node 24 이상, 두 형제 레포의 `node_modules`와 최신 `dist` 빌드, PATH에 등록된 PostgreSQL의 `initdb`와 `postgres`, Docker와 로컬 이미지 `redis:8.2-m01-alpine3.22`가 필요하다. 이미지가 없을 때 자동으로 내려받지 않는다.

```sh
node scripts/test-workspace-auth.mjs --play
```

1. 터미널에 표시된 게임 주소를 브라우저 두 개 또는 일반 창과 시크릿 창에 각각 연다. 같은 프로필의 탭은 세션을 공유한다.
2. 각 창에서 OhAuth 로그인을 선택하고, 터미널에 표시된 서로 다른 임시 ID와 이번 실행 전용 비밀번호로 로그인한다. 두 계정은 이미 친구다.
3. 첫 플레이어가 대기실을 생성하고 친구 목록에서 두 번째 플레이어를 초대한다. 두 번째 플레이어가 수락하면 두 명이 같은 대기실에 표시된다.
4. 종료할 때 실행한 터미널에서 Ctrl+C를 누르면 임시 서버, 전용 PostgreSQL 디렉터리, Redis 컨테이너가 정리된다. 임시 계정과 친구 관계는 보존되지 않는다.

### 자동 검증

```sh
node --test tests/auth.test.mjs
node scripts/test-workspace-auth.mjs --adapter-only
node scripts/test-workspace-auth.mjs
npm run test:friends
```

첫 명령은 Node만 있으면 실행된다. 서명된 테스트 토큰으로 잘못된 상태값과 nonce, 서명·만료·발급자·대상, 게임 정책, 친구 삭제, 권한 변경, 로그아웃과 토큰 갱신의 동시 처리를 확인한다. 두 번째는 격리 DB에서 실제 서비스 신청·승인, 회원가입, 승급, 친구 요청·수락, OhAuth 로그인·갱신·폐기를 확인한다. 세 번째 명령은 게임 서버의 서로 다른 세션에서 로그인·초대·수락·경기 시작·근거리 채팅을 검증한다. 이어서 두 번째 초대가 보류된 상태에서 친구를 해제하면 수락이 거절되는지, 로그아웃하면 마지막 갱신 토큰이 폐기되는지도 검사한다. `npm run test:friends`는 별도 승급이나 친구 관계가 없는 두 신규 계정으로 실제 데스크톱·모바일 브라우저에서 로그인 복원, 이름·ID 검색, 친구 요청·응답과 방 초대를 확인한다. Playwright Core와 Chromium을 준비한다. 네트워크는 루프백을 사용하고 부모 환경의 DB 주소와 고객 인증 정보는 자식 프로세스에 상속하지 않는다.

## 기존 OhAuth 환경에 연결

`room.lafamila.xyz`는 [운영용 서비스 신청 파일](../deploy/afterroom-onboarding.json)을 그대로 가져올 수 있다. [운영 배포 안내](deployment.md)에 승인 후 설정할 환경변수와 Chat 서비스 설정을 정리했다.

```sh
node scripts/auth-onboarding.mjs > /tmp/afterroom-onboarding.json
PUBLIC_ORIGIN=https://room.lafamila.xyz node scripts/auth-onboarding.mjs > /tmp/afterroom-production.json
```

* 출력한 JSON을 OhAuth 관리자의 `/service` 페이지로 가져와 서비스 신청에 사용한다. 스크립트는 파일 내용만 출력한다. `requesterName`, `requesterEmail`은 가져올 때 로그인한 관리자의 값으로 바뀐다. 이미 승인된 서비스의 주소나 권한을 변경할 때는 업데이트 신청을 사용한다. 한 환경에서 여러 주소를 지원하려면 승인받을 주소 모두를 redirect 목록에 포함한다.
* `afterroom`은 `game` 유형이다. `afterroom-web`은 confidential OIDC 클라이언트이며 리다이렉트 주소는 정확히 `PUBLIC_ORIGIN/auth/callback`이다. 로컬 기본 주소는 `http://localhost:3055/auth/callback`이다. 승인 시 한 번 발급되는 클라이언트 비밀값은 서버의 `AFTERROOM_OIDC_CLIENT_SECRET`에만 넣는다. 신청 수정용 request secret은 게임에 넣지 않는다. 별도 서비스 자격 증명은 필요 없다.
* `.env.example`을 참고하여 게임 서버의 `.env`에 `PUBLIC_ORIGIN`, `AUTH_ISSUER_URL`, `AUTH_PUBLIC_BASE_URL`, `AUTH_API_BASE_URL`, `AUTH_JWKS_URL`, `AFTERROOM_OIDC_CLIENT_ID`, `AFTERROOM_OIDC_CLIENT_SECRET`, `AFTERROOM_OIDC_REDIRECT_URI`, `CHAT_API_URL`을 설정한다. issuer와 사용자에게 보이는 Auth·게임 주소는 운영 환경에서 HTTPS여야 한다. 서버끼리 통신하는 주소에는 신뢰할 수 있는 내부 경로 또는 HTTPS를 사용한다. `AUTH_SERVICE_KEY`는 `afterroom`이다.
* Chat 관리 콘솔에서 `afterroom`의 전체·친구·접속 상태를 활성화한다. 이전 버전의 Chat은 `AUTH_ALLOWED_SERVICE_KEYS`를 확인한다. Auth와 Chat은 같은 발급자와 공개 키를 사용해야 한다. 계정 식별에는 Auth 토큰의 `sub`만 사용한다.
* 최초 로그인으로 부여되는 `visitor`도 친구 검색·추가·응답·상태 확인과 게임 초대·참가가 가능하다. 방장은 Chat 친구만 초대할 수 있다. 비로그인 게스트는 대기실 코드를 사용한다.

## 흐름과 수명

게임은 `GET /auth/login`으로 로그인 요청을 시작한다. 서버 세션에 state, nonce와 PKCE verifier를 저장한다. 콜백의 상태값을 확인한 후 일회용 요청을 소비하고, 승인 코드를 교환해 RS256 서명과 issuer, 만료, ID 토큰의 대상·nonce 및 access token의 `service:afterroom` 대상과 권한을 검증한다. 게임에서 제한된 카카오 로그인은 현재 서명된 인증 방식에 따라 거부한다. 액세스 토큰은 서버 메모리에만 두고 만료 60초 전부터 갱신한다.

로그인한 브라우저에는 최대 7일간 무작위 세션 ID를 담은 HttpOnly·SameSite=Lax 쿠키를 유지한다. HTTPS에서는 Secure도 적용한다. 재시작 후에는 기존 서버 전용 SQLite에서 세션 ID의 해시로 복원 정보를 찾는다. 갱신 토큰·계정 ID·인증 방식은 서버의 OIDC 클라이언트 비밀값과 쿠키를 함께 사용해 세션별로 암호화한다. 복원할 때는 OhAuth가 새로 발급한 토큰을 검증하고 계정과 로그인 방식까지 일치해야 로그인된다. 클라이언트 비밀값 교체, 갱신 만료·거부, 로그아웃 또는 쿠키 삭제 시 기존 게임 인증을 재사용하지 않는다. 첫 방문과 게임 로그인 기록이 없는 브라우저는 아래 절차를 따른다.

### OhAuth 로그인만 남아 있는 경우

홈을 직접 연 브라우저에 게임 로그인 기록이 없으면, 서버가 OhAuth의 공개 설정에서 [OpenID Connect의 비대화형 로그인](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest) 지원 여부를 확인한다. `prompt_values_supported`에 `none`이 있고, 쿠키가 없는 서버의 확인 요청이 등록된 콜백으로 정상 복귀할 때만 최상위 브라우저에서 `prompt=none`으로 이동한다. 기존과 같은 콜백·PKCE·state·nonce·토큰 검증을 통과한 계정만 사용한다. OhAuth 쿠키는 게임에서 읽지 않는다.

OhAuth 세션이 없거나 추가 확인이 필요하면 로그인 화면으로 강제 이동하지 않고 게임 홈의 게스트로 돌아온다. 직접 로그아웃한 경우에는 같은 브라우저의 자동 로그인을 최대 7일간 중지하고 명시적으로 다시 로그인하면 해제한다. 진행 중인 대기실, 경기, API 폴링, 콜백 오류에서는 자동 로그인을 시작하지 않는다. 구형 Auth이거나 지원 여부를 확인할 수 없으면 기존 로그인 버튼을 사용한다. `/?guest=1`로 열면 해당 페이지에서 자동 인증 시도를 건너뛴다. 이미 로그인한 사용자는 프로필에서 로그아웃할 수 있다.

## 친구와 게임 초대

게임 서버가 `POST /api/session/exchange`로 로그인별 Chat 세션을 교환해 계정·서비스·만료 시각을 대조한다. Chat 토큰은 서버 안에서만 재사용한다. 접속 중에는 서버가 `GET /api/events` 스트림을 유지한다. 친구 관계 이벤트가 오면 브라우저가 목록을 다시 조회한다. 대화 내용은 전달하지 않는다. 통신이 끊긴 계정은 유휴 검사 시 연결을 끊고, 로그아웃하거나 인증이 갱신되면 이전 Chat 세션을 폐기한다.

| Afterroom 경로 | 동작 |
|---|---|
| `GET /api/friends` | Chat 친구의 이름, 선택적 로그인 ID, Afterroom 접속 상태를 반환한다. 다른 서비스에만 접속 중이거나 숨김 상태이면 오프라인으로 처리한다. 조회 불가 시에는 상태 미확인으로 표시한다. |
| `GET /api/friends/search?by=loginId&q=…` | 아이디를 정확히 검색한다. 이름은 `by=name`을 사용한다. 이름이 같은 계정은 별도로 표시한다. |
| `GET /api/friends/requests` | 받은 요청과 보낸 요청을 확인한다. |
| `POST /api/friends/requests` | `type=request`는 대상 계정 ID, `accept`·`reject`·`cancel`은 요청 ID를 `id`에 담는다. |
| `POST /api/action` | 대기실 초대와 참가 시마다 친구 관계와 방 상태를 재검증한다. |

검색 범위는 Chat의 계정 디렉터리 설정을 따른다. 디렉터리 자격 증명이 없을 때는 Chat에 이미 알려진 계정만 찾을 수 있다. 경기 중 거리·시간대에 따른 채팅과 오브젝트 메시지는 게임이 직접 처리한다.
