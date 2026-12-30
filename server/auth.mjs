import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from 'node:crypto';

import { loginLifetime, loginStore } from './login-store.mjs';

const SERVICE_CLAIM = 'https://lafamila.xyz/claims/service';
const METHOD_CLAIM = 'https://lafamila.xyz/claims/authentication_method';
const CATEGORY_CLAIM = 'https://lafamila.xyz/claims/service_category';
const REQUIRED_SCOPE = new Set(['openid', 'profile', 'email', 'service.permission']);
const ALLOWED_ROLES = new Set(['visitor', 'player', 'superadmin']);
const ALLOWED_METHODS = new Set(['local', 'google', 'naver', 'kakao']);
const KAKAO_GAME_MESSAGE = '카카오로 로그인한 경우 정책상 게임서비스는 이용할 수 없습니다. 다른 방식으로 로그인해주세요.';

export function createAuth(env = process.env, db = null) {
  const config = readConfig(env);
  const privateAccounts = new WeakMap();
  const logins = config.enabled && db ? loginStore(db, config.clientSecret) : null;
  logins?.purge();
  const jwks = new Map();
  let jwksFetchedAt = 0;
  let discoveryUntil = 0, discovery;

  async function request(url, init = {}, fallback = '인증 서비스에 연결할 수 없습니다.') {
    try {
      return await fetch(url, {
        ...init,
        redirect: 'manual',
        signal: init.signal ?? AbortSignal.timeout(config.timeoutMs),
      });
    } catch {
      throw authError(503, fallback);
    }
  }

  async function jsonRequest(url, init, fallback) {
    const response = await request(url, init, fallback);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const policyCode = body?.code ?? body?.errorCode;
      if (policyCode === 'AUTHENTICATION_METHOD_NOT_ALLOWED') {
        throw authError(401, KAKAO_GAME_MESSAGE);
      }
      if (policyCode === 'AUTHENTICATION_METHOD_REAUTHENTICATION_REQUIRED') {
        throw authError(401, '로그인 정보를 다시 확인해 주세요.');
      }
      throw authError(response.status >= 400 && response.status < 600 ? response.status : 502, fallback);
    }
    return body;
  }

  async function fetchJwks() {
    const response = await request(config.jwksUrl, {}, '로그인 서명 키를 확인할 수 없습니다.');
    if (!response.ok) throw authError(503, '로그인 서명 키를 확인할 수 없습니다.');
    const body = await response.json().catch(() => ({}));
    if (!Array.isArray(body?.keys)) throw authError(503, '로그인 서명 키 응답이 올바르지 않습니다.');
    jwks.clear();
    for (const key of body.keys) {
      if (key && typeof key === 'object' && typeof key.kid === 'string') jwks.set(key.kid, key);
    }
    jwksFetchedAt = Date.now();
  }

  async function getJwk(kid) {
    if (Date.now() - jwksFetchedAt >= 300_000 || !jwks.has(kid)) await fetchJwks();
    return jwks.get(kid);
  }

  async function verifyJwt(token, audience) {
    const parts = typeof token === 'string' ? token.split('.') : [];
    if (parts.length !== 3) throw authError(401, '로그인 토큰 형식이 올바르지 않습니다.');
    let header;
    let payload;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw authError(401, '로그인 토큰을 읽을 수 없습니다.');
    }
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid || !payload) {
      throw authError(401, '로그인 토큰 서명 정보가 올바르지 않습니다.');
    }
    const jwk = await getJwk(header.kid);
    if (!jwk || jwk.kty !== 'RSA' || (jwk.use && jwk.use !== 'sig') || (jwk.alg && jwk.alg !== 'RS256')) {
      throw authError(401, '로그인 토큰 서명 키를 찾을 수 없습니다.');
    }
    let valid = false;
    try {
      valid = verify(
        'RSA-SHA256',
        Buffer.from(`${parts[0]}.${parts[1]}`),
        createPublicKey({ key: jwk, format: 'jwk' }),
        Buffer.from(parts[2], 'base64url'),
      );
    } catch {
      valid = false;
    }
    if (!valid) throw authError(401, '로그인 토큰 서명이 올바르지 않습니다.');
    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== config.issuerUrl) throw authError(401, '로그인 토큰 발급자가 올바르지 않습니다.');
    if (payload.aud !== audience) throw authError(401, '로그인 토큰 대상이 올바르지 않습니다.');
    if (!Number.isFinite(payload.exp) || payload.exp <= now) throw authError(401, '로그인 토큰이 만료되었습니다.');
    if (payload.nbf !== undefined && (!Number.isFinite(payload.nbf) || payload.nbf > now + 5)) throw authError(401, '아직 사용할 수 없는 로그인 토큰입니다.');
    if (!Number.isFinite(payload.iat) || payload.iat > now + 60) throw authError(401, '로그인 토큰 발급 시간이 올바르지 않습니다.');
    return payload;
  }

  async function verifyAccessToken(token, previous) {
    const claims = await verifyJwt(token, `service:${config.serviceKey}`);
    const service = claims[SERVICE_CLAIM];
    if (!service || typeof service !== 'object' || Array.isArray(service) || service.key !== config.serviceKey) {
      throw authError(401, '게임 서비스 권한 정보가 올바르지 않습니다.');
    }
    if (!ALLOWED_ROLES.has(service.permission)) throw authError(403, '게임 서비스 권한이 올바르지 않습니다.');
    const scopes = new Set(typeof claims.scope === 'string' ? claims.scope.split(/\s+/).filter(Boolean) : []);
    if ([...REQUIRED_SCOPE].some((scope) => !scopes.has(scope))) throw authError(401, '로그인 토큰 범위가 부족합니다.');
    const authenticationMethod = claims[METHOD_CLAIM];
    const serviceCategory = claims[CATEGORY_CLAIM];
    if (!ALLOWED_METHODS.has(authenticationMethod) || serviceCategory !== 'game') {
      throw authError(401, '로그인 정보를 다시 확인해 주세요.');
    }
    if (authenticationMethod === 'kakao') {
      throw authError(401, KAKAO_GAME_MESSAGE);
    }
    if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.name !== 'string' || !claims.name.trim()) {
      throw authError(401, '로그인 계정 정보가 올바르지 않습니다.');
    }
    if (previous && (claims.sub !== previous.id || authenticationMethod !== previous.authenticationMethod)) {
      throw authError(401, '로그인 계정을 다시 확인해 주세요.');
    }
    return {
      id: claims.sub,
      name: claims.name.trim(),
      role: service.permission,
      authenticationMethod,
      serviceCategory,
      expiresAt: claims.exp * 1000,
    };
  }

  async function exchangeToken(fields, fallback) {
    return jsonRequest(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    }, fallback);
  }

  // Older OhAuth releases only support interactive authorization. Never redirect
  // a guest to an unsupported provider or take endpoints from discovery.
  async function supportsSilentLogin() {
    if (!config.enabled) return false;
    if (Date.now() >= discoveryUntil) {
      discoveryUntil = Date.now() + 60_000;
      discovery = request(config.discoveryUrl, {
        signal: AbortSignal.timeout(Math.min(config.timeoutMs, 1500)),
      }).then(async response => {
        if (!response.ok) {
          await response.body?.cancel();
          return false;
        }
        const doc = await response.json();
        return doc?.issuer === config.issuerUrl && Array.isArray(doc.prompt_values_supported) &&
          doc.prompt_values_supported.includes('none');
      }).catch(() => false);
    }
    return discovery;
  }

  function login(session, silent = false) {
    assertEnabled(config);
    if (!session || typeof session !== 'object') throw authError(500, '로그인 세션을 시작할 수 없습니다.');
    const state = randomToken(32);
    const verifier = randomToken(48);
    const nonce = randomToken(32);
    session.oidcTransaction = { state, verifier, nonce, silent, expiresAt: Date.now() + config.transactionTtlMs };
    const url = new URL(config.authorizeUrl);
    if (silent) url.searchParams.set('prompt', 'none');
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', config.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', [...REQUIRED_SCOPE].join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', sha256(verifier));
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async function callback(session, callbackUrl) {
    assertEnabled(config);
    if (!session || typeof session !== 'object' || !callbackUrl || typeof callbackUrl.searchParams?.get !== 'function') {
      throw authError(400, '로그인 응답이 올바르지 않습니다.');
    }
    const transaction = session.oidcTransaction;
    if (!transaction || transaction.expiresAt <= Date.now()) throw authError(400, '로그인 요청이 만료되었습니다.');
    const state = callbackUrl.searchParams.get('state');
    if (!state || !safeEqual(state, transaction.state)) throw authError(400, '로그인 요청 상태가 일치하지 않습니다.');
    delete session.oidcTransaction;
    const error = callbackUrl.searchParams.get('error');
    if (error) {
      if (transaction.silent && ['login_required', 'interaction_required', 'consent_required', 'account_selection_required', 'invalid_request'].includes(error)) return null;
      throw authError(401, callbackUrl.searchParams.get('error_code') === 'AUTHENTICATION_METHOD_NOT_ALLOWED'
        ? KAKAO_GAME_MESSAGE
        : '로그인이 취소되었거나 승인되지 않았습니다.');
    }
    const code = callbackUrl.searchParams.get('code');
    if (!code) throw authError(400, '로그인 승인 코드가 없습니다.');
    const token = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      code,
      code_verifier: transaction.verifier,
    }, '로그인 토큰을 교환할 수 없습니다.');
    let account;
    try {
      if (!validTokenResponse(token) || typeof token.id_token !== 'string') {
        throw authError(502, '로그인 토큰 응답이 올바르지 않습니다.');
      }
      const identityClaims = await verifyJwt(token.id_token, config.clientId);
      if (typeof identityClaims.nonce !== 'string' || !safeEqual(identityClaims.nonce, transaction.nonce)) {
        throw authError(401, '로그인 응답 식별값이 일치하지 않습니다.');
      }
      account = await verifyAccessToken(token.access_token);
      if (identityClaims.sub !== account.id) throw authError(401, '로그인 계정 정보가 일치하지 않습니다.');
    } catch (error) {
      if (typeof token?.refresh_token === 'string') await revokeAuthToken(token.refresh_token);
      throw error;
    }
    const expiresAt = Math.min(account.expiresAt, Date.now() + token.expires_in * 1000);
    account.expiresAt = expiresAt;
    privateAccounts.set(account, {
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresAt,
      refreshPromise: null,
      chatSessions: new Set(),
    });
    return account;
  }

  function remember(account, session) {
    const secret = requirePrivateAccount(account);
    secret.session = session;
    secret.until = Date.now() + loginLifetime * 1000;
    logins?.save(session, secret.until, account, secret.refreshToken);
  }

  // A restored identity is provisional until refresh() verifies a fresh signed token.
  // Attach it synchronously so concurrent tabs share a single refresh rotation.
  function resume(session) {
    const record = logins?.load(session);
    if (!record) return null;
    const account = { id: record.id, authenticationMethod: record.authenticationMethod };
    privateAccounts.set(account, {
      session, until: record.expires, expiresAt: 0, refreshToken: record.refreshToken,
      refreshPromise: null,
      chatSessions: new Set(),
    });
    return account;
  }

  async function refresh(account) {
    assertEnabled(config);
    const secret = requirePrivateAccount(account);
    if (secret.until <= Date.now()) {
      await logout(account);
      throw authError(401, '로그인 세션이 만료되었습니다.');
    }
    if (secret.expiresAt - Date.now() > 60_000) return account;
    if (secret.refreshPromise) return secret.refreshPromise;
    secret.refreshPromise = (async () => {
      let token;
      try {
        // A cold service must be able to verify the new access token before
        // consuming its only stored refresh token.
        if (!jwks.size || Date.now() - jwksFetchedAt >= 300_000) await fetchJwks();
        requirePrivateAccount(account);
        token = await exchangeToken({
          grant_type: 'refresh_token',
          client_id: config.clientId,
          client_secret: config.clientSecret,
          refresh_token: secret.refreshToken,
        }, '로그인 세션을 갱신할 수 없습니다.');
        if (!validTokenResponse(token)) throw authError(502, '로그인 갱신 응답이 올바르지 않습니다.');
        const updated = await verifyAccessToken(token.access_token, account);
        requirePrivateAccount(account); // Logout may have completed during rotation.
        if (secret.session) logins?.save(secret.session, secret.until, updated, token.refresh_token);
        Object.assign(account, updated);
        secret.accessToken = token.access_token;
        secret.refreshToken = token.refresh_token;
        secret.expiresAt = Math.min(updated.expiresAt, Date.now() + token.expires_in * 1000);
        account.expiresAt = secret.expiresAt;
        return account;
      } catch (error) {
        if (error.status === 503 && validTokenResponse(token) && privateAccounts.get(account) === secret) {
          // The issuer rotated keys during the exchange. Keep the successor for
          // retry, but never accept unverified identity or access claims.
          secret.refreshToken = token.refresh_token;
          secret.expiresAt = 0;
          if (secret.session) logins?.save(secret.session, secret.until, account, secret.refreshToken);
        } else if (typeof token?.refresh_token === 'string') {
          await revokeAuthToken(token.refresh_token);
        }
        if ([400, 401, 403].includes(error?.status)) {
          if (secret.session) logins?.forget(secret.session);
          privateAccounts.delete(account);
        }
        throw error;
      } finally {
        secret.refreshPromise = null;
      }
    })();
    return secret.refreshPromise;
  }

  function requirePlayer(account) {
    const secret = requirePrivateAccount(account);
    if (account.role !== 'player' && account.role !== 'superadmin') {
      throw authError(403, '친구 초대에는 플레이어 권한이 필요합니다.');
    }
    return secret;
  }

  async function friends(account) {
    assertEnabled(config);
    if (!config.chatApiUrl) throw authError(503, '친구 서비스를 사용할 수 없습니다.');
    await refresh(account);
    const secret = requirePlayer(account);
    const exchange = await jsonRequest(new URL('/api/session/exchange', config.chatApiUrl), {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret.accessToken}` },
    }, '친구 서비스에 연결할 수 없습니다.');
    let chat;
    try {
      requirePlayer(account);
      chat = parseChatSession(exchange, account, config.serviceKey, secret.expiresAt);
    } catch (error) {
      if (typeof exchange?.token === 'string' && exchange.token) await revokeChatToken(exchange.token, config, request);
      throw error;
    }
    secret.chatSessions.add(chat);
    try {
      const body = await jsonRequest(new URL('/api/friends', config.chatApiUrl), {
        headers: { Authorization: `Bearer ${chat.token}` },
      }, '친구 목록을 불러올 수 없습니다.');
      requirePlayer(account);
      if (!Array.isArray(body?.friends)) throw authError(502, '친구 목록 응답이 올바르지 않습니다.');
      return body.friends.map((friend) => {
        if (!friend || typeof friend.id !== 'string' || !friend.id || typeof friend.name !== 'string') {
          throw authError(502, '친구 목록 응답이 올바르지 않습니다.');
        }
        return { id: friend.id, name: friend.name };
      });
    } finally {
      await revokeChat(secret, config, request, chat);
    }
  }

  // Called both when the host sends an invite and when the recipient accepts.
  // The game holds the actual invitation and checks room ownership and expiry.
  async function invite(account, friendId) {
    if (!friendId || typeof friendId !== 'string' || friendId === account?.id) {
      throw authError(400, '친구 목록에서 상대를 선택해 주세요.');
    }
    const friend = (await friends(account)).find(({ id }) => id === friendId);
    requirePlayer(account);
    if (!friend) throw authError(403, '친구 관계를 확인할 수 없습니다.');
    return friend;
  }

  async function logout(account) {
    const secret = privateAccounts.get(account);
    privateAccounts.delete(account);
    if (!secret) return;
    if (secret.session) logins?.forget(secret.session);
    await Promise.all([...secret.chatSessions].map((chat) => revokeChat(secret, config, request, chat)));
    await revokeAuthToken(secret.refreshToken);
    secret.accessToken = '';
    secret.refreshToken = '';
    secret.expiresAt = 0;
  }

  function requirePrivateAccount(account) {
    const secret = account && typeof account === 'object' ? privateAccounts.get(account) : null;
    if (!secret) throw authError(401, '로그인이 필요합니다.');
    return secret;
  }

  async function revokeAuthToken(token) {
    if (!token) return;
    try {
      await request(config.revokeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
    } catch {
      // The app session is already destroyed. Remote revocation is best effort.
    }
  }

  return {
    enabled: config.enabled, login, supportsSilentLogin, callback, refresh, remember, resume, purge: () => logins?.purge(), logout,
    friends, invite,
  };
}

function readConfig(env) {
  const issuerUrl = cleanOrigin(env.AUTH_ISSUER_URL ?? 'http://localhost:3032', 'AUTH_ISSUER_URL');
  const publicBaseUrl = cleanOrigin(env.AUTH_PUBLIC_BASE_URL ?? issuerUrl, 'AUTH_PUBLIC_BASE_URL');
  const apiBaseUrl = cleanOrigin(env.AUTH_API_BASE_URL ?? issuerUrl, 'AUTH_API_BASE_URL');
  const publicOrigin = cleanOrigin(env.PUBLIC_ORIGIN ?? 'http://localhost:3055', 'PUBLIC_ORIGIN');
  const clientId = env.AFTERROOM_OIDC_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.AFTERROOM_OIDC_CLIENT_SECRET?.trim() ?? '';
  const redirectUri = env.AFTERROOM_OIDC_REDIRECT_URI?.trim() || `${publicOrigin}/auth/callback`;
  if (redirectUri !== `${publicOrigin}/auth/callback`) throw new Error('AFTERROOM_OIDC_REDIRECT_URI must match PUBLIC_ORIGIN + /auth/callback');
  if (env.AUTH_SERVICE_KEY && env.AUTH_SERVICE_KEY !== 'afterroom') throw new Error('AUTH_SERVICE_KEY must be afterroom');
  if (env.NODE_ENV === 'production') {
    if (!clientId || !clientSecret || !env.CHAT_API_URL?.trim()) throw new Error('Production requires OhAuth and CHAT_API_URL');
    if (![issuerUrl, publicBaseUrl, publicOrigin].every((url) => url.startsWith('https://'))) {
      throw new Error('Production requires HTTPS for browser and issuer URLs');
    }
  }
  return {
    enabled: Boolean(clientId && clientSecret),
    issuerUrl,
    discoveryUrl: new URL('/.well-known/openid-configuration', apiBaseUrl),
    authorizeUrl: new URL('/oauth/authorize', publicBaseUrl),
    tokenUrl: new URL('/oauth/token', apiBaseUrl),
    revokeUrl: new URL('/oauth/revoke', apiBaseUrl),
    jwksUrl: new URL(env.AUTH_JWKS_URL?.trim() || '/oauth/jwks', apiBaseUrl),
    serviceKey: 'afterroom',
    clientId,
    clientSecret,
    redirectUri,
    transactionTtlMs: positiveInteger(env.AFTERROOM_OIDC_TRANSACTION_TTL_SECONDS, 300) * 1000,
    timeoutMs: positiveInteger(env.AUTH_HTTP_TIMEOUT_MS, 5000),
    chatApiUrl: env.CHAT_API_URL?.trim() ? cleanOrigin(env.CHAT_API_URL, 'CHAT_API_URL') : null,
  };
}

function parseChatSession(value, account, serviceKey, sourceExpiresAt) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw authError(502, '친구 세션 응답이 올바르지 않습니다.');
  const chatAccount = value.account;
  const expiresAt = Date.parse(value.expiresAt);
  if (typeof value.token !== 'string' || !value.token || typeof value.sessionId !== 'string' || !value.sessionId ||
      value.serviceKey !== serviceKey || !chatAccount || typeof chatAccount !== 'object' ||
      chatAccount.id !== account.id || !Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > sourceExpiresAt) {
    throw authError(502, '친구 세션 응답이 올바르지 않습니다.');
  }
  return { token: value.token, sessionId: value.sessionId, expiresAt };
}

async function revokeChat(secret, config, request, chat) {
  secret.chatSessions.delete(chat);
  if (!chat || !config.chatApiUrl) return;
  await revokeChatToken(chat.token, config, request);
}

async function revokeChatToken(token, config, request) {
  try {
    await request(new URL('/api/session/current', config.chatApiUrl), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Chat sessions are short-lived and remain bounded by the source access token.
  }
}

function validTokenResponse(value) {
  return value?.token_type === 'Bearer' && typeof value.access_token === 'string' && value.access_token &&
    typeof value.refresh_token === 'string' && value.refresh_token && Number.isFinite(value.expires_in) && value.expires_in > 0;
}

function assertEnabled(config) {
  if (!config.enabled) throw authError(503, 'OhAuth 로그인이 아직 설정되지 않았습니다.');
}

function authError(status, message) {
  return Object.assign(new Error(message), { status });
}

function cleanOrigin(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${name} must be an absolute URL`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} must be an HTTP(S) origin`);
  }
  return url.origin;
}

function positiveInteger(value, fallback) {
  const number = Number(value ?? fallback);
  if (!Number.isSafeInteger(number) || number <= 0) return fallback;
  return number;
}

function randomToken(bytes) {
  return randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('base64url');
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}
