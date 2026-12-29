import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';

import { createAuth } from '../server/auth.mjs';
import { onboarding } from '../scripts/auth-onboarding.mjs';

const servers = new Set();

afterEach(async () => {
  await Promise.all([...servers].map((server) => new Promise((resolve) => server.close(resolve))));
  servers.clear();
});

test('production config requires service-matched HTTPS login, Chat, and a secret', () => {
  const origin = 'https://afterroom.example';
  const prod = {
    NODE_ENV: 'production', PUBLIC_ORIGIN: origin, AUTH_ISSUER_URL: 'https://auth.example',
    CHAT_API_URL: 'https://chat.example', AFTERROOM_OIDC_CLIENT_ID: 'afterroom-web',
    AFTERROOM_OIDC_CLIENT_SECRET: 'fixture-secret',
  };
  const spec = onboarding(origin);
  const login = new URL(createAuth(prod).login({}));
  const [oidc] = spec.oidcClients;
  assert.equal(login.searchParams.get('client_id'), oidc.clientId);
  assert.equal(login.searchParams.get('redirect_uri'), oidc.redirectUris[0]);
  assert.equal(login.searchParams.get('scope'), oidc.allowedScopes.join(' '));
  assert.equal(spec.category, 'game');
  assert.equal(spec.serviceKey, 'afterroom');
  assert.equal(spec.permissions[0].key, 'player');
  assert.throws(() => onboarding('http://afterroom.example'), /HTTPS/);
  assert.throws(() => createAuth({ ...prod, AUTH_SERVICE_KEY: 'another' }), /AUTH_SERVICE_KEY/);
  assert.throws(() => createAuth({ ...prod, PUBLIC_ORIGIN: 'http://afterroom.example' }), /HTTPS/);
  assert.throws(() => createAuth({ ...prod, CHAT_API_URL: '' }), /CHAT_API_URL/);
  assert.throws(() => createAuth({ ...prod, AFTERROOM_OIDC_CLIENT_SECRET: '' }), /OhAuth/);
  assert.throws(() => createAuth({ ...prod, AFTERROOM_OIDC_REDIRECT_URI: 'https://other.example/auth/callback' }), /REDIRECT_URI/);
});

test('authorization code login uses browser-bound state, PKCE S256 and nonce', async () => {
  const fixture = await fixtureServer();
  const auth = createAuth(fixture.env);
  const session = {};
  const loginUrl = new URL(auth.login(session));
  assert.equal(loginUrl.pathname, '/oauth/authorize');
  assert.equal(loginUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(loginUrl.searchParams.get('nonce'), session.oidcTransaction.nonce);
  assert.equal(loginUrl.searchParams.get('code_challenge'), fixture.sha256(session.oidcTransaction.verifier));

  fixture.expected = { ...session.oidcTransaction };
  const account = await auth.callback(session, new URL(
    `http://localhost:3055/auth/callback?code=valid&state=${fixture.expected.state}`,
  ));
  assert.deepEqual(account, {
    id: 'account-1',
    name: '구름',
    role: 'visitor',
    authenticationMethod: 'local',
    serviceCategory: 'game',
    expiresAt: account.expiresAt,
  });
  assert.equal(session.oidcTransaction, undefined);
  await assert.rejects(auth.friends(account), { status: 403 });
  await assert.rejects(auth.invite(account, 'friend-1'), { status: 403 });
  assert.equal(fixture.chatExchanges, 0);
  assert.equal(fixture.codeVerifier, fixture.expected.verifier);
  assert.doesNotMatch(JSON.stringify(account), /access-|refresh-/);
  await assert.rejects(
    auth.callback(session, new URL(`http://localhost:3055/auth/callback?code=valid&state=${fixture.expected.state}`)),
    (error) => error.status === 400,
  );
});

test('callback rejects state, nonce, policy, service and signature failures safely', async (t) => {
  for (const [name, mode, pattern] of [
    ['wrong state', 'wrong-state', /상태/],
    ['wrong nonce', 'wrong-nonce', /식별값/],
    ['Kakao game login', 'kakao', /카카오/],
    ['wrong service', 'wrong-service', /권한 정보/],
    ['wrong issuer', 'wrong-issuer', /발급자/],
    ['wrong audience', 'wrong-audience', /대상/],
    ['expired', 'expired', /만료/],
    ['wrong category', 'wrong-category', /다시 확인/],
    ['missing scope', 'missing-scope', /범위/],
    ['wrong signature', 'wrong-signature', /서명/],
  ]) {
    await t.test(name, async () => {
      const fixture = await fixtureServer({ mode });
      const auth = createAuth(fixture.env);
      const session = {};
      auth.login(session);
      fixture.expected = { ...session.oidcTransaction };
      const state = mode === 'wrong-state' ? 'attacker-state' : fixture.expected.state;
      await assert.rejects(
        auth.callback(session, new URL(`http://localhost:3055/auth/callback?code=valid&state=${state}`)),
        (error) => error.status >= 400 && pattern.test(error.message) && !/access-|refresh-|secret/.test(error.message),
      );
      if (mode !== 'wrong-state') assert.equal(fixture.authRevocations, 1);
    });
  }

  await t.test('provider policy callback', async () => {
    const fixture = await fixtureServer();
    const auth = createAuth(fixture.env);
    const session = {};
    auth.login(session);
    await assert.rejects(
      auth.callback(session, new URL(
        `http://localhost:3055/auth/callback?error=access_denied&error_code=AUTHENTICATION_METHOD_NOT_ALLOWED&state=${session.oidcTransaction.state}`,
      )),
      (error) => error.status === 401 && error.message === '카카오로 로그인한 경우 정책상 게임서비스는 이용할 수 없습니다. 다른 방식으로 로그인해주세요.',
    );
  });
});

test('refresh rotation is coalesced and rejects a changed subject', async () => {
  const fixture = await fixtureServer({ accessLifetime: 30 });
  const { auth, account } = await signIn(fixture);
  const [first, second] = await Promise.all([auth.refresh(account), auth.refresh(account)]);
  assert.equal(first, account);
  assert.equal(second, account);
  assert.equal(fixture.refreshRequests, 1);

  fixture.mode = 'changed-subject';
  await assert.rejects(auth.refresh(account), (error) => error.status === 401 && /계정/.test(error.message));
  await assert.rejects(auth.refresh(account), (error) => error.status === 401 && /로그인/.test(error.message));
});

test('friends always gets a current Chat friendship and revokes the short session', async () => {
  const fixture = await fixtureServer({ permission: 'player' });
  const { auth, account } = await signIn(fixture);
  const [first, concurrent] = await Promise.all([auth.friends(account), auth.friends(account)]);
  assert.deepEqual(first, [{ id: 'friend-1', name: '별이' }]);
  assert.deepEqual(concurrent, [{ id: 'friend-1', name: '별이' }]);
  fixture.friendName = '새별';
  assert.deepEqual(await auth.friends(account), [{ id: 'friend-1', name: '새별' }]);
  assert.deepEqual(await auth.invite(account, 'friend-1'), { id: 'friend-1', name: '새별' });
  await assert.rejects(auth.invite(account, 'stranger'), { status: 403 });
  await assert.rejects(auth.invite(account, account.id), { status: 400 });
  fixture.mode = 'removed';
  await assert.rejects(auth.invite(account, 'friend-1'), { status: 403 });
  assert.equal(fixture.chatExchanges, 6);
  assert.equal(fixture.chatRevocations, 6);
  await auth.logout(account);
  assert.equal(fixture.authRevocations, 1);
  await assert.rejects(auth.refresh(account), (error) => error.status === 401);
});

test('an authenticated superadmin loses social access after a role change', async () => {
  const fixture = await fixtureServer({ accessLifetime: 30, permission: 'superadmin' });
  const { auth, account } = await signIn(fixture);
  assert.equal((await auth.invite(account, 'friend-1')).id, 'friend-1');
  fixture.permission = 'visitor';
  await assert.rejects(auth.invite(account, 'friend-1'), { status: 403 });
  assert.equal(account.role, 'visitor');
  assert.equal(fixture.chatExchanges, 1);
});

test('logout racing an in-flight refresh invalidates both tokens', async () => {
  const fixture = await fixtureServer({ accessLifetime: 30 });
  const { auth, account } = await signIn(fixture);
  const pending = assert.rejects(auth.refresh(account), { status: 401 });
  await auth.logout(account);
  await pending;
  assert.equal(fixture.authRevocations, 2);
  await assert.rejects(auth.refresh(account), { status: 401 });
});

test('disabled integration remains explicit and friend responses are identity-bound', async () => {
  const disabled = createAuth({ PUBLIC_ORIGIN: 'http://localhost:3055' });
  assert.equal(disabled.enabled, false);
  assert.throws(() => disabled.login({}), (error) => error.status === 503);

  const fixture = await fixtureServer({ mode: 'wrong-chat-account', permission: 'player' });
  const { auth, account } = await signIn(fixture);
  await assert.rejects(auth.friends(account), (error) => error.status === 502 && /친구 세션/.test(error.message));
  assert.equal(fixture.chatRevocations, 1);
});

async function signIn(fixture) {
  const auth = createAuth(fixture.env);
  const session = {};
  auth.login(session);
  fixture.expected = { ...session.oidcTransaction };
  const account = await auth.callback(session, new URL(
    `http://localhost:3055/auth/callback?code=valid&state=${fixture.expected.state}`,
  ));
  return { auth, account };
}

async function fixtureServer(options = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const jwk = publicKey.export({ format: 'jwk' });
  Object.assign(jwk, { kid: 'fixture-key', use: 'sig', alg: 'RS256' });
  const fixture = {
    mode: options.mode ?? 'valid',
    accessLifetime: options.accessLifetime ?? 600,
    expected: null,
    codeVerifier: null,
    refreshRequests: 0,
    chatExchanges: 0,
    chatRevocations: 0,
    authRevocations: 0,
    friendName: '별이',
    permission: options.permission ?? 'visitor',
    sha256: (value) => createHash('sha256').update(value).digest('base64url'),
  };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, fixture.origin);
    if (url.pathname === '/oauth/jwks') return json(response, 200, { keys: [jwk] });
    if (url.pathname === '/oauth/token') {
      const body = JSON.parse(await readBody(request));
      if (body.grant_type === 'authorization_code') fixture.codeVerifier = body.code_verifier;
      if (body.grant_type === 'refresh_token') fixture.refreshRequests += 1;
      const subject = fixture.mode === 'changed-subject' && body.grant_type === 'refresh_token' ? 'account-2' : 'account-1';
      const now = Math.floor(Date.now() / 1000);
      const common = { iss: fixture.mode === 'wrong-issuer' ? 'urn:other' : fixture.origin, sub: subject, iat: now, exp: fixture.mode === 'expired' ? now - 1 : now + fixture.accessLifetime };
      const idToken = jwt({ ...common, aud: 'afterroom-web', nonce: fixture.mode === 'wrong-nonce' ? 'wrong' : fixture.expected.nonce }, privateKey);
      const accessClaims = {
        ...common,
        aud: fixture.mode === 'wrong-audience' ? 'service:other' : 'service:afterroom',
        scope: fixture.mode === 'missing-scope' ? 'openid' : 'openid profile email service.permission',
        name: '구름',
        email: 'cloud@example.test',
        'https://lafamila.xyz/claims/service': {
          key: fixture.mode === 'wrong-service' ? 'other-service' : 'afterroom',
          permission: fixture.permission,
        },
        'https://lafamila.xyz/claims/authentication_method': fixture.mode === 'kakao' ? 'kakao' : 'local',
        'https://lafamila.xyz/claims/service_category': fixture.mode === 'wrong-category' ? 'other' : 'game',
      };
      const signingKey = fixture.mode === 'wrong-signature' ? otherKey : privateKey;
      return json(response, 200, {
        token_type: 'Bearer',
        expires_in: fixture.accessLifetime,
        id_token: idToken,
        access_token: jwt(accessClaims, signingKey),
        refresh_token: `refresh-${fixture.refreshRequests}`,
      });
    }
    if (url.pathname === '/oauth/revoke') {
      fixture.authRevocations += 1;
      response.writeHead(204).end();
      return;
    }
    if (url.pathname === '/api/session/exchange') {
      fixture.chatExchanges += 1;
      return json(response, 200, {
        token: `chat-${fixture.chatExchanges}`,
        sessionId: `session-${fixture.chatExchanges}`,
        expiresAt: new Date(Date.now() + Math.min(30_000, fixture.accessLifetime * 500)).toISOString(),
        serviceKey: 'afterroom',
        account: { id: fixture.mode === 'wrong-chat-account' ? 'attacker' : 'account-1', loginId: 'cloud', name: '구름' },
      });
    }
    if (url.pathname === '/api/friends') return json(response, 200, { friends: fixture.mode === 'removed' ? [] : [{ id: 'friend-1', loginId: null, name: fixture.friendName }] });
    if (url.pathname === '/api/session/current') {
      fixture.chatRevocations += 1;
      response.writeHead(204).end();
      return;
    }
    response.writeHead(404).end();
  });
  servers.add(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  fixture.origin = `http://127.0.0.1:${address.port}`;
  fixture.env = {
    PUBLIC_ORIGIN: 'http://localhost:3055',
    AUTH_ISSUER_URL: fixture.origin,
    AUTH_PUBLIC_BASE_URL: fixture.origin,
    AUTH_API_BASE_URL: fixture.origin,
    AUTH_JWKS_URL: `${fixture.origin}/oauth/jwks`,
    AUTH_SERVICE_KEY: 'afterroom',
    AFTERROOM_OIDC_CLIENT_ID: 'afterroom-web',
    AFTERROOM_OIDC_CLIENT_SECRET: 'fixture-secret',
    AFTERROOM_OIDC_REDIRECT_URI: 'http://localhost:3055/auth/callback',
    CHAT_API_URL: fixture.origin,
  };
  return fixture;
}

function jwt(payload, key) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'fixture-key' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${body}`), key).toString('base64url');
  return `${header}.${body}.${signature}`;
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}
