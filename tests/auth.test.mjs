import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, test } from 'node:test';

import { createAuth } from '../server/auth.mjs';
import { loginStore } from '../server/login-store.mjs';
import { gameServer } from '../server/http.mjs';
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
  assert.equal((await auth.friends(account))[0].id, 'friend-1');
  assert.equal((await auth.invite(account, 'friend-1')).id, 'friend-1');
  assert.equal(fixture.chatExchanges, 1);
  await auth.logout(account);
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

test('friends reuses a bounded Chat connection but always checks current relationships', async () => {
  const fixture = await fixtureServer({ permission: 'player' });
  const { auth, account } = await signIn(fixture);
  const [first, concurrent] = await Promise.all([auth.friends(account), auth.friends(account)]);
  assert.deepEqual(first, [{ id: 'friend-1', name: '별이', loginId: null, status: 'unknown' }]);
  assert.deepEqual(concurrent, [{ id: 'friend-1', name: '별이', loginId: null, status: 'unknown' }]);
  fixture.friendName = '새별';
  assert.deepEqual(await auth.friends(account), [{ id: 'friend-1', name: '새별', loginId: null, status: 'unknown' }]);
  assert.deepEqual(await auth.invite(account, 'friend-1'), { id: 'friend-1', name: '새별', loginId: null, status: 'unknown' });
  await assert.rejects(auth.invite(account, 'stranger'), { status: 403 });
  await assert.rejects(auth.invite(account, account.id), { status: 400 });
  fixture.mode = 'removed';
  await assert.rejects(auth.invite(account, 'friend-1'), { status: 403 });
  assert.equal(fixture.chatExchanges, 1);
  assert.equal(fixture.chatRevocations, 0);
  await auth.logout(account);
  assert.equal(fixture.chatRevocations, 1);
  assert.equal(fixture.authRevocations, 1);
  await assert.rejects(auth.refresh(account), (error) => error.status === 401);
});

test('an authenticated visitor retains social access after a role change', async () => {
  const fixture = await fixtureServer({ accessLifetime: 30, permission: 'superadmin' });
  const { auth, account } = await signIn(fixture);
  assert.equal((await auth.invite(account, 'friend-1')).id, 'friend-1');
  fixture.permission = 'visitor';
  assert.equal((await auth.invite(account, 'friend-1')).id, 'friend-1');
  assert.equal(account.role, 'visitor');
  assert.equal(fixture.chatExchanges, 2);
  await auth.logout(account);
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

test('only a supported issuer can start one passive login from a top-level game page', async (t) => {
  const fixture = await fixtureServer();
  const server = gameServer(fixture.env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = (path, cookie = '') => fetch(base + path, {
    redirect: 'manual', headers: { accept: 'text/html', cookie },
  });
  const cookie = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  assert.equal((await page('/?error=cancelled')).status, 200);
  assert.equal((await page('/?guest=1')).status, 200);
  assert.equal((await page('/', 'afterroomSignedOut=1')).status, 200);
  assert.equal((await page('/api/state')).status, 200);

  const first = await page('/');
  assert.equal(first.status, 303);
  const url = new URL(first.headers.get('location'));
  assert.equal(url.origin, fixture.origin);
  assert.equal(url.searchParams.get('prompt'), 'none');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.has('nonce'));
  const jar = cookie(first);
  const callback = await page('/auth/callback?error=login_required&state=' + url.searchParams.get('state'), jar);
  assert.equal(callback.headers.get('location'), '/');
  assert.equal((await page('/', jar)).status, 200);
  assert.equal((await (await page('/api/state', jar)).json()).me.role, 'guest');
  assert.equal(fixture.refreshRequests, 0);

  const paused = await page('/');
  const pausedParams = new URL(paused.headers.get('location')).searchParams;
  const optedOut = cookie(paused) + '; afterroomSignedOut=1';
  const cancelled = await page('/auth/callback?code=valid&state=' + pausedParams.get('state'), optedOut);
  assert.equal(cancelled.headers.get('location'), '/');
  assert.equal(cancelled.headers.has('set-cookie'), false);
  assert.equal((await (await page('/api/state', optedOut)).json()).me.role, 'guest');

  const manual = await page('/auth/login', jar);
  assert.equal(new URL(manual.headers.get('location')).searchParams.has('prompt'), false);
  const next = await page('/index.html');
  const params = new URL(next.headers.get('location')).searchParams;
  fixture.expected = { nonce: params.get('nonce') };
  const signed = await page('/auth/callback?code=valid&state=' + params.get('state'), cookie(next));
  assert.equal(signed.headers.get('location'), '/');
  assert.equal((await page('/', cookie(signed))).status, 200);
  assert.equal((await (await page('/api/state', cookie(signed))).json()).me.id, 'account-1');

  // An interrupted redirect must not suppress SSO for the rest of the browser session.
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const abandoned = await page('/');
  const abandonedJar = cookie(abandoned);
  now += 65_000;
  assert.equal((await page('/', abandonedJar)).status, 200, 'preserve a live transaction in another tab');
  now += 240_000;
  const retry = await page('/', abandonedJar);
  assert.equal(retry.status, 303, 'retry when the earlier transaction has expired');
  assert.notEqual(new URL(retry.headers.get('location')).searchParams.get('state'),
    new URL(abandoned.headers.get('location')).searchParams.get('state'));

  for (const mode of ['legacy', 'wrong-discovery', 'disabled-client', 'untrusted-callback', 'mismatched-state']) {
    fixture.mode = mode;
    assert.equal(await createAuth(fixture.env).supportsSilentLogin(), false);
  }
});

test('stored sign-ins require both the session cookie and server secret and expire on time', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const saved = loginStore(db, 'server-secret');
    const key = 'a'.repeat(32);
    const user = { id: 'one', authenticationMethod: 'local' };
    const until = Date.now() + 60000;
    saved.save(key, until, user, 'fixture-refresh');
    assert.deepEqual(saved.load(key), { ...user, expires: until, refreshToken: 'fixture-refresh' });
    assert.equal(saved.load('b'.repeat(32)), null);
    assert.equal(loginStore(db, 'different-secret').load(key), null);
    assert.equal(saved.load(key), null);
    saved.save(key, until, user, 'fixture-refresh');
    db.exec('UPDATE browser_logins SET sealed=zeroblob(80)');
    assert.equal(saved.load(key), null);
    saved.save(key, Date.now() - 1, user, 'fixture-refresh');
    assert.equal(saved.load(key), null);
    saved.save(key, Date.now() - 1, user, 'fixture-refresh');
    saved.purge();
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM browser_logins').get().count, 0);
  } finally { db.close(); }
});

test('persistent OhAuth session resumes once across concurrent requests and cannot return after logout or revocation', async (t) => {
  const fixture = await fixtureServer();
  const dir = mkdtempSync(join(tmpdir(), 'afterroom-login-'));
  const publicOrigin = 'https://room.lafamila.xyz';
  let server, base;
  async function stop() {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
  }
  async function start() {
    server = gameServer({ ...fixture.env, DATA_DIR: dir, PUBLIC_ORIGIN: publicOrigin,
      AFTERROOM_OIDC_REDIRECT_URI: publicOrigin + '/auth/callback' });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  }
  t.after(async () => {
    await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const jar = new Map();
  const cookies = () => [...jar.entries()].map(pair => pair.join('=')).join('; ');
  async function request(path, body) {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'manual',
      headers: { cookie: cookies(), origin: publicOrigin, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=');
      jar.set(name, value);
    }
    return response;
  }
  async function login() {
    const start = await request('/auth/login');
    const params = new URL(start.headers.get('location')).searchParams;
    fixture.expected = { nonce: params.get('nonce') };
    const callback = await request('/auth/callback?code=valid&state=' + params.get('state'));
    assert.equal(callback.headers.get('location'), '/');
    const cookie = callback.headers.getSetCookie().find(value => value.startsWith('afterroom='));
    assert.match(cookie, /HttpOnly; SameSite=Lax; Secure; Max-Age=604800/);
    assert.doesNotMatch(cookie, /refresh-|access-|account-1/);
  }
  const state = async () => (await request('/api/state')).json();
  await start();
  const guest = (await state()).me;
  const stale = cookies();
  await login();
  const late = await fetch(base + '/api/state', {headers: {cookie: stale}});
  assert.equal(late.status, 401);
  assert.equal(late.headers.has('set-cookie'), false);
  assert.equal((await state()).me.id, 'account-1');
  const signedIn = jar.get('afterroom');
  await stop();
  const database = readFileSync(join(dir, 'afterroom.sqlite'));
  assert.equal(database.includes(signedIn), false);
  assert.equal(database.includes('refresh-0'), false);
  await start();
  fixture.mode = 'keys-unavailable';
  assert.equal((await request('/api/state')).status, 503);
  assert.equal(fixture.refreshRequests, 0, 'a cold service should fetch verification keys before rotating');
  fixture.mode = 'valid';
  const restored = await Promise.all([state(), state(), state()]);
  assert.equal(fixture.refreshRequests, 1);
  for (const snapshot of restored) {
    assert.deepEqual(snapshot.me, { id: 'account-1', name: '구름', role: 'visitor' });
    assert.doesNotMatch(JSON.stringify(snapshot), /access_token|refresh_token|refresh-0|client_secret/);
  }
  await stop();
  await start();
  assert.equal((await state()).me.id, 'account-1');
  assert.equal(fixture.lastRefreshToken, 'refresh-1');
  assert.equal((await (await request('/api/action', {type: 'logout'})).json()).me.id, guest.id);
  assert.equal(fixture.authRevocations, 1);
  const staleCookie = 'afterroom=' + signedIn;
  const otherTab = await fetch(base + '/', {
    redirect: 'manual', headers: { cookie: staleCookie, accept: 'text/html' },
  });
  assert.equal(otherTab.status, 200);
  assert.equal(otherTab.headers.has('set-cookie'), false);
  const discarded = await fetch(base + '/api/state', { headers: { cookie: staleCookie } });
  assert.equal(discarded.status, 401);
  assert.equal(discarded.headers.has('set-cookie'), false);
  assert.equal((await state()).me.id, guest.id);
  assert.equal(fixture.refreshRequests, 2);
  await login();
  await stop();
  await start();
  fixture.mode = 'changed-subject';
  assert.equal((await state()).me.id, guest.id);
  assert.equal((await state()).me.id, guest.id);
  assert.equal(fixture.refreshRequests, 3);
  fixture.mode = 'valid';
  await login();
  await stop();
  await start();
  fixture.mode = 'unavailable';
  assert.equal((await request('/api/state')).status, 503);
  fixture.mode = 'valid';
  assert.equal((await state()).me.id, 'account-1');
  await stop();
  await start();
  fixture.mode = 'revoked';
  assert.equal((await state()).me.id, guest.id);
  assert.equal((await state()).me.id, guest.id);
  assert.equal(fixture.refreshRequests, 6);
  fixture.mode = 'valid';
  await login();
  const previousCookie = jar.get('afterroom');
  await stop();
  await start();
  fixture.mode = 'unavailable';
  assert.equal((await (await request('/api/action', { type: 'logout' })).json()).me.id, guest.id);
  await stop();
  await start();
  jar.set('afterroom', previousCookie);
  assert.equal((await state()).me.id, guest.id);
  assert.equal(fixture.refreshRequests, 6);
  fixture.mode = 'valid';
  await login();
  jar.delete('afterroomGuest');
  const differentGuest = await (await request('/api/action', { type: 'logout' })).json();
  assert.notEqual(differentGuest.me.id, guest.id, 'deleted guest cookie must not restore the old wallet');
  assert.ok(jar.has('afterroomGuest'));
  assert.equal((await state()).me.id, differentGuest.me.id);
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
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(response, 200, {
        issuer: fixture.mode === 'wrong-discovery' ? 'https://unexpected.invalid' : fixture.origin,
        prompt_values_supported: fixture.mode === 'legacy' ? ['select_account'] : ['select_account', 'none'],
      });
    }
    if (url.pathname === '/oauth/authorize') {
      assert.equal(request.headers.cookie, undefined);
      assert.equal(request.headers.authorization, undefined);
      assert.equal(url.searchParams.get('prompt'), 'none');
      if (fixture.mode === 'disabled-client') return json(response, 400, {error: 'unauthorized_client'});
      const destination = new URL(fixture.mode === 'untrusted-callback'
        ? 'https://other.invalid/auth/callback' : url.searchParams.get('redirect_uri'));
      destination.searchParams.set('state', fixture.mode === 'mismatched-state' ? 'wrong' : url.searchParams.get('state'));
      destination.searchParams.set('error', 'login_required');
      response.writeHead(302, { location: destination.href }).end();
      return;
    }
    if (url.pathname === '/oauth/jwks') {
      if (fixture.mode === 'keys-unavailable') return json(response, 503, {});
      return json(response, 200, { keys: [jwk] });
    }
    if (url.pathname === '/oauth/token') {
      const body = JSON.parse(await readBody(request));
      if (body.grant_type === 'authorization_code') fixture.codeVerifier = body.code_verifier;
      if (body.grant_type === 'refresh_token') {
        fixture.refreshRequests += 1;
        fixture.lastRefreshToken = body.refresh_token;
        if (fixture.mode === 'revoked') return json(response, 400, {error: 'invalid_grant'});
        if (fixture.mode === 'unavailable') return json(response, 503, {error: 'unavailable'});
      }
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
