# Afterroom 운영 배포

공개 주소는 `https://room.lafamila.xyz`다. Synology 리버스 프록시가 HTTPS를 처리하고 NAS의 `127.0.0.1:3055`로 전달한다. Docker의 `teddy-infra` 네트워크에서 Afterroom 컨테이너 하나만 실행한다. NAS에는 Bash, Git, curl, Docker와 저장소 읽기 권한이 필요하다. Node 24는 이미지에 들어 있다.

## 1. OhAuth와 Chat 준비

1. [OhAuth 로그인](https://auth.lafamila.xyz/login)에서 최고 관리자 계정으로 OTP 인증을 마친 후 [서비스 신청](https://auth.lafamila.xyz/service)에 [afterroom-onboarding.json](../deploy/afterroom-onboarding.json)을 가져온다. 관리자 세션이 없으면 신청 페이지에서 404가 반환될 수 있다.
2. 서비스 키는 `afterroom`, 유형은 `game`, 클라이언트는 `afterroom-web`이다. 로그인 콜백은 `https://room.lafamila.xyz/auth/callback`, 로그아웃 후 복귀 주소는 `https://room.lafamila.xyz/`로 등록한다. 이미 승인된 서비스라면 기존 신청을 수정하고 필요한 기존 URI를 보존한다.
3. 승인 시 한 번 표시되는 **OIDC 클라이언트 비밀값**을 보관한다. 잃어버린 경우 해당 클라이언트 비밀값을 회전하고 새 값을 사용한다. 신청 수정 전용 `requestSecret`이나 Chat 서비스용 키는 여기에 쓰지 않는다.
4. Chat 관리 콘솔을 사용하는 경우 `afterroom`의 **전체·친구·접속 상태**를 켠다. 이전 버전은 Chat 서버의 `AUTH_ALLOWED_SERVICE_KEYS`에 기존 항목을 유지하면서 `afterroom`을 추가하고, 값이 바뀐 경우에만 Chat을 재배포한다. 게임 내 채팅과 친구 초대에는 Chat의 메시지 및 전용 이벤트 기능이 필요 없다.
5. Afterroom에 로그인한 모든 계정은 별도 승급 없이 친구를 추가하고 대기실로 초대할 수 있다. Chat에 아직 등록되지 않은 계정까지 전역 검색하려면 Chat 서버의 OhAuth 계정 검색 권한(`account.search`)이 필요하다. Afterroom에는 별도 서비스 자격 증명을 추가하지 않는다.

같은 브라우저의 Afterroom 로그인 복원은 게임만 갱신해도 동작한다. 게임 기록 없이 OhAuth 로그인만 남은 사용자를 자동으로 연결하려면 OhAuth도 `prompt=none`을 지원하는 버전으로 배포한다. 이전 게임 버전의 메모리 세션은 이관되지 않는다. 구형 OhAuth와 함께 사용할 때는 각 브라우저에서 처음 한 번 로그인한다. 자세한 동작은 [인증 안내](auth.md)를 참고한다.

### 기존 설치 업그레이드

OhAuth를 먼저 갱신할 때는 현재 NAS의 Auth 스키마를 확인한다. 자동 로그인 기능 자체에는 새 마이그레이션이 없다. 이전 서비스 카탈로그·관리자 OTP 버전을 건너뛴 경우 DB를 먼저 백업하고 Auth의 `AddServiceCatalogWebhookEvents20261230000001`까지 기존 마이그레이션을 적용한다. 운영 Auth 가이드를 따른다. 기존 서비스 신청, 콜백 주소와 비밀값은 유지한다.

NAS에서 기존 중앙 실행 파일을 사용하는 경우 아래와 같이 계획을 먼저 확인한다. 이미 필요한 버전의 Auth가 실행 중이면 Auth 단계는 생략한다.

```bash
cd /volume1/www/_System
git -C auth-api-nest config --local core.fileMode false
git -C afterroom-mono-node config --local core.fileMode false
bash ./deploy-auth-prod.sh --dry-run
bash ./deploy-afterroom-prod.sh --dry-run
```

백업과 설정을 확인한 뒤 실제 배포를 진행한다. 공개 설정의 `prompt_values_supported`에 `none`이 표시되는지 확인한다.

```bash
cd /volume1/www/_System
bash ./deploy-auth-prod.sh
curl -fsS https://auth.lafamila.xyz/.well-known/openid-configuration
bash ./deploy-afterroom-prod.sh
curl -fsS https://room.lafamila.xyz/health
```

## 2. NAS에서 최초 한 번 실행

```bash
cd /volume1/www/_System
git clone https://github.com/lafamila/afterroom-mono-node.git
cd afterroom-mono-node
git config --local core.fileMode false
docker network inspect teddy-infra
bash scripts/deploy-afterroom-prod.sh --init-env
vi .env
```

이미 복제한 저장소에서는 clone을 생략한다. `--init-env`는 [운영 템플릿](../deploy/afterroom.env.example)을 권한 600으로 복사하며 기존 파일을 덮어쓰지 않는다. 기존 `.env`가 있으면 템플릿과 키를 대조한다. Docker용 `KEY=value` 형식으로 작성하고 비밀값에 따옴표를 붙이지 않는다.

| 설정 | 운영 값 |
| --- | --- |
| `AFTERROOM_OIDC_CLIENT_SECRET` | OhAuth에서 발급받은 실제 값으로 빈칸을 채운다. |
| `PUBLIC_ORIGIN` | `https://room.lafamila.xyz` 뒤에 슬래시를 붙이지 않는다. |
| `AFTERROOM_OIDC_REDIRECT_URI` | `https://room.lafamila.xyz/auth/callback` |
| `AUTH_SERVICE_KEY` / `AFTERROOM_OIDC_CLIENT_ID` | `afterroom` / `afterroom-web` |
| `AUTH_ISSUER_URL` / `AUTH_PUBLIC_BASE_URL` | 둘 다 `https://auth.lafamila.xyz` |
| `AUTH_API_BASE_URL` / `AUTH_JWKS_URL` | `https://auth.lafamila.xyz` / `https://auth.lafamila.xyz/oauth/jwks` |
| `CHAT_API_URL` | `http://teddy-chat-api:3044` |
| `NODE_ENV` / `HOST` / `PORT` | `production` / `0.0.0.0` / `3055` |
| `DATA_DIR` / `TZ` | `/app/.data` / `Asia/Seoul` |
| `AFTERROOM_OIDC_TRANSACTION_TTL_SECONDS` / `AUTH_HTTP_TIMEOUT_MS` | `300` / `5000` |

기본값은 컨테이너에서 Auth의 공개 HTTPS 주소에 도달할 수 있고 Chat이 같은 네트워크에서 `teddy-chat-api:3044`로 응답하는 환경을 가정한다. 이 이름이 다르면 `CHAT_API_URL`을 실제 Chat 서비스의 기본 주소로 바꾼다. 게임 서버가 경로 `/api`를 붙이므로 여기에는 넣지 않는다. 별도 `.env.build`, 서버용 DB 비밀번호, Redis 설정은 필요 없다.

### 도트 탐사 이벤트

출시 전에는 [public/index.html](../public/index.html)의 `#shell`에 `data-pixel-menu="false"`를 둔다. 홈과 대기실의 도트 메뉴만 숨기며 서버의 이벤트 강제 적용과 방별 전환은 유지된다. 출시할 때 이 값을 `true`로 바꿔 배포하면 아래 서버 설정에 따라 메뉴가 표시된다.

두 설정이 없어도 기존 배포 스크립트를 그대로 사용할 수 있다. 운영 저장소의 `.env`에서 값을 바꾼 뒤 아래 배포 절차로 컨테이너를 다시 만들면 적용된다.

이번 버전의 저장소 스크립트는 기존 컨테이너를 중지하기 전에 두 값의 형식을 확인한다. `_System`에서 별도로 관리하는 실행 파일은 저장소를 갱신해도 자동으로 바뀌지 않는다. 독립 복사본을 쓰는 경우 해당 파일의 사전 검사에도 같은 검증을 반영하거나, 최신 저장소에서 아래 3절의 명령을 실행한다.

| 운영 방식 | `AFTERROOM_PIXEL_EVENT` | `AFTERROOM_PIXEL_ROOMS` |
| --- | --- | --- |
| 3D로 시작하며 메뉴 공개 후에는 도트 튜토리얼과 방장 선택 가능 | `optional` (기본) | 빈 값 |
| 이벤트 기간에 모든 경기와 튜토리얼을 도트로 시작 | `on` | 빈 값 |
| 특정 방에 들어갔을 때만 도트로 변경 | `off` | 예시 `2,5,7` |
| 이벤트와 도트 선택 메뉴를 모두 끄고 3D만 제공 | `off` | 빈 값 |

방 번호는 0부터 29까지의 내부 ID다. 방문 순서나 탐사일지에서 직접 매긴 번호와는 무관하다. 0은 시작 방이고 일반 경기의 마지막 방은 방 수에서 1을 뺀 ID다. 튜토리얼의 ID는 0~3이며 1이 마지막 방이다. 해당 경기에 없는 ID는 적용되지 않는다. 지정한 방은 과거·현재 모두 도트로 표시하고, 나갈 때는 다음 방의 설정으로 돌아간다. 방 지정이 전체 설정보다 우선하므로 `off`와 함께 지정해도 작동한다.

예를 들어 튜토리얼 마지막 방에서만 전환을 시험하려면 별도의 로컬 테스트 서버에서 아래 명령을 실행한다. 같은 설정으로 일반 경기를 시작하면 일반 경기의 1번 방도 도트로 보인다.

```sh
AFTERROOM_PIXEL_EVENT=off AFTERROOM_PIXEL_ROOMS=1 npm start
```

## 3. 배포와 업데이트

활성 경기는 컨테이너 교체 시 종료된다. 같은 볼륨과 OIDC 클라이언트 비밀값을 유지하면 재접속 시 유효한 로그인 정보를 복원한다. 백업에는 암호화한 로그인 복원 정보도 포함되므로 접근을 제한한다. 경기를 마친 후 배포한다.

```bash
cd /volume1/www/_System/afterroom-mono-node
bash scripts/deploy-afterroom-prod.sh --dry-run
bash scripts/deploy-afterroom-prod.sh
```

`--dry-run`은 작업 계획만 출력한다. 실제 실행하면 로컬 변경이 없는 `main`에서 `git pull --ff-only origin main`을 실행하고, 커밋된 파일로 Docker 이미지를 빌드한다. 실제 `.env`는 빌드에 포함되지 않는다. 기존 컨테이너를 멈추기 전에 격리된 컨테이너에서 운영 설정과 데이터 경로의 쓰기 권한을 검사한다. 이 단계는 비밀값의 유효성이나 외부 서비스의 가동 여부까지 확인하지 않는다.

| 셸에서 변경 가능한 값 | 기본값 |
| --- | --- |
| `AFTERROOM_ENV_FILE` | 저장소 루트의 `.env` |
| `AFTERROOM_DOCKER_NETWORK` | `teddy-infra` |
| `AFTERROOM_HOST_PORT` | `3055` |
| `AFTERROOM_CONTAINER` | `afterroom-mono-node` |
| `AFTERROOM_IMAGE` | `afterroom-mono-node:latest` |
| `AFTERROOM_DATA_VOLUME` | `afterroom-data` |
| `AFTERROOM_READY_TIMEOUT_SECONDS` | `90` |

위 값은 명령 앞에 환경변수로 전달한다. 예를 들어 `AFTERROOM_HOST_PORT=13055 bash scripts/deploy-afterroom-prod.sh`는 NAS의 13055번을 사용한다. 이 경우 프록시 대상 포트도 함께 바꾼다. 컨테이너 내부는 계속 3055번이다.

## 4. 도메인과 확인

DNS에서 `room.lafamila.xyz`를 운영 진입점에 연결하고 해당 호스트가 포함된 TLS 인증서를 적용한다. Synology 리버스 프록시에서 원본 `HTTPS room.lafamila.xyz:443`을 대상 `HTTP 127.0.0.1:3055`로 연결한다. 모든 경로와 쿼리를 그대로 전달하고 `Host`, 원래의 `Origin`, `Cookie`와 `Set-Cookie`를 보존한다. `/auth/`와 `/api/`는 캐시하지 않는다.

```bash
curl -fsS http://127.0.0.1:3055/health
curl -fsS https://room.lafamila.xyz/health
docker ps --filter 'name=^/afterroom-mono-node$'
docker logs --tail 30 afterroom-mono-node
```

두 상태 확인 응답은 모두 `{"ok":true}`여야 한다. 새로고침 후 로그인 유지와 두 계정의 친구 요청·응답, 접속 상태, 대기실 초대·참가를 별도로 확인한다. 403이 발생하면 공개 주소와 프록시의 Origin 전달 설정을 대조한다.

## 5. 데이터와 복구

SQLite 파일과 WAL은 `afterroom-data` 볼륨의 `/app/.data`에 저장된다. 최초 실행 시 스키마를 자동 생성한다. 별도 DB 생성이나 수동 마이그레이션은 없다. 기존 볼륨이 다른 경우에는 기존 이름으로 `AFTERROOM_DATA_VOLUME`을 지정한다. 기존 데이터를 확인하지 않고 새 볼륨으로 바꾸지 않는다.

새 컨테이너의 시작이나 상태 확인이 실패하면 이전 컨테이너를 복구한다. 운영 이미지 태그는 상태 확인을 통과한 뒤에만 갱신한다. SQLite 내용은 이전 시점으로 되돌리지 않는다. 중요한 업데이트 전에는 게임을 중지하고 저장소 밖에 볼륨 전체를 백업한다. 백업하는 동안에도 볼륨을 삭제하지 않는다.

```bash
umask 077
mkdir -p /volume1/docker/afterroom/backups
docker stop -t 30 afterroom-mono-node
docker cp afterroom-mono-node:/app/.data "/volume1/docker/afterroom/backups/$(date +%Y%m%d-%H%M%S)"
docker start afterroom-mono-node
```

배포가 비정상 종료됐다면 `docker ps -a`에서 `.candidate`와 `.previous`를 확인한다. 같은 볼륨을 사용하는 두 게임 서버를 동시에 시작하지 않는다. 실행 중인 배포가 없고 복구가 끝났을 때만 잔여 `.git/afterroom-deploy.lock` 디렉터리를 정리한다.
