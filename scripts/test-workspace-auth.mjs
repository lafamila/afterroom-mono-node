#!/usr/bin/env node

import assert from 'node:assert/strict';
import { onboarding as buildRequest } from './auth-onboarding.mjs';
import { createAuth } from '../server/auth.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

process.env.TZ = 'Asia/Seoul';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.dirname(PROJECT);
const AUTH_DIR = path.join(ROOT, 'auth-api-nest');
const CHAT_DIR = path.join(ROOT, 'chat-api-nest');
const ADAPTER_ONLY = process.argv.includes('--adapter-only');
const PLAY = process.argv.includes('--play');
const BROWSER = process.argv.includes('--browser');
assert.ok([ADAPTER_ONLY, PLAY, BROWSER].filter(Boolean).length <= 1,
  '--adapter-only, --play and --browser are mutually exclusive');
const requireFromAuth = createRequire(path.join(AUTH_DIR, 'package.json'));
const { Pool } = requireFromAuth('pg');
const resources = { children: new Set(), pools: new Set(), dockerContainers: new Set(), temporaryRoot: undefined };
const PASSWORD = `Fixture-${randomBytes(18).toString('base64url')}!9`;
const COOKIE_SECRET = randomBytes(32).toString('base64url');
const OTP_KEY = randomBytes(32).toString('base64url');
const DB_PASSWORD = randomBytes(32).toString('base64url');
let cleaning = false;

function sanitizedEnv(overrides = {}) {
  return {
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR,
    LANG: process.env.LANG ?? 'en_US.UTF-8',
    TZ: 'Asia/Seoul',
    ...overrides,
  };
}

function step(message) {
  process.stdout.write(`ok - ${message}\n`);
}

function redact(value) {
  return String(value)
    .replaceAll(DB_PASSWORD, '[redacted]')
    .replaceAll(PASSWORD, '[redacted]')
    .replace(/(clientSecret|refresh_token|access_token|id_token|secret)["'=:\s]+[^\s,"'}]+/gi, '$1=[redacted]')
    .replace(/otpauth:\/\/[^\s"']+/gi, 'otpauth://[redacted]')
    .replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/gi, 'data:image/png;base64,[redacted]')
    .replace(/([?&](?:code|state)=)[^&\s"'<>]+/gi, '$1[redacted]');
}

class ManagedProcess {
  constructor(name, command, args, options) {
    this.name = name;
    this.lines = [];
    this.child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    resources.children.add(this);
    this.child.once('error', (error) => { this.failure = error; });
    const collect = (chunk) => {
      this.lines.push(...stripVTControlCharacters(String(chunk)).split(/\r?\n/).filter(Boolean));
      if (this.lines.length > 300) this.lines.splice(0, this.lines.length - 300);
    };
    this.child.stdout.on('data', collect);
    this.child.stderr.on('data', collect);
    this.exit = new Promise((resolve) => this.child.once('exit', (code, signal) => resolve({ code, signal })));
  }

  tail() { return redact(this.lines.slice(-30).join('\n')); }

  async stop() {
    if (this.child.pid && this.child.exitCode === null && !this.child.killed) {
      this.child.kill('SIGTERM');
      const stopped = await Promise.race([this.exit.then(() => true), delay(5_000, false, { ref: false })]);
      if (!stopped && this.child.exitCode === null) this.child.kill('SIGKILL');
    }
    resources.children.delete(this);
  }
}

class CookieJar {
  constructor() { this.cookies = new Map(); }
  absorb(response) {
    const values = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : (response.headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=]+=[^;,]+)/g);
    for (const value of values) {
      const pair = value.split(';', 1)[0];
      const separator = pair.indexOf('=');
      if (separator < 1) continue;
      const name = pair.slice(0, separator).trim();
      const cookieValue = pair.slice(separator + 1);
      if (cookieValue) this.cookies.set(name, cookieValue);
      else this.cookies.delete(name);
    }
  }
  header() { return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '); }
}

async function request(url, options = {}) {
  const headers = new Headers(options.headers ?? {});
  if (options.jar?.header()) headers.set('cookie', options.jar.header());
  let body = options.body;
  if (body !== undefined && !(body instanceof URLSearchParams) && typeof body !== 'string') {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(body);
  } else if (body instanceof URLSearchParams) {
    headers.set('content-type', 'application/x-www-form-urlencoded');
  }
  const response = await fetch(url, {
    method: options.method ?? (body === undefined ? 'GET' : 'POST'), headers, body, redirect: 'manual', signal: AbortSignal.timeout(10_000),
  });
  options.jar?.absorb(response);
  const text = await response.text();
  const data = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  const expected = options.expected === undefined ? undefined : [].concat(options.expected);
  const accepted = expected ? expected.includes(response.status) : response.ok;
  const safeDetail = data && typeof data === 'object'
    ? JSON.stringify({ error: data.error, message: data.message })
    : String(text).slice(0, 200);
  assert.ok(accepted, `${response.status} ${url}: ${redact(safeDetail)}`);
  return { response, data, text };
}

function extractHidden(html, name) {
  const match = html.match(new RegExp(`name=["']${name}["'][^>]*value=["']([^"']+)["']`));
  assert.ok(match, `hosted auth page omitted ${name}`);
  return match[1];
}

function hostedProviderRedirect(html) {
  return html.match(/<a\b[^>]*\bid=["']authorization-redirect["'][^>]*\bhref=["']([^"']+)["']/i)?.[1]
    ?.replaceAll('&amp;', '&').replaceAll('&#38;', '&');
}

function decodeBase32(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of value.replace(/=+$/g, '').toUpperCase()) {
    const index = alphabet.indexOf(character);
    assert.ok(index >= 0, 'invalid fixture TOTP secret');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  return Buffer.from(bytes);
}

function totp(secret) {
  const counter = Math.floor(Date.now() / 30_000);
  const value = Buffer.alloc(8);
  value.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  value.writeUInt32BE(counter & 0xffffffff, 4);
  const digest = createHmac('sha1', decodeBase32(secret)).update(value).digest();
  const offset = digest.at(-1) & 0x0f;
  const number = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(number % 1_000_000).padStart(6, '0');
}

async function unusedPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      assert(address && typeof address === 'object');
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(check, processHandle, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    if (processHandle?.failure) throw processHandle.failure;
    if (processHandle && processHandle.child.exitCode !== null) throw new Error(`${processHandle.name} exited during startup\n${processHandle.tail()}`);
    try { if (await check()) return; } catch (error) { lastError = error; }
    await delay(100);
  }
  throw new Error(`readiness timeout: ${lastError?.message ?? 'not ready'}\n${processHandle?.tail() ?? ''}`);
}

async function makePool(url) {
  const pool = new Pool({ connectionString: url, max: 3 });
  pool.on('error', (error) => {
    if (!cleaning) process.stderr.write(`fixture pool error: ${redact(error.message)}\n`);
  });
  resources.pools.add(pool);
  return pool;
}

async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  for (const pool of [...resources.pools]) {
    await pool.end().catch(() => undefined);
    resources.pools.delete(pool);
  }
  for (const name of resources.dockerContainers) {
    try { execFileSync('docker', ['stop', '--time', '2', name], { stdio: 'ignore' }); } catch { /* already stopped */ }
    resources.dockerContainers.delete(name);
  }
  for (const child of [...resources.children].reverse()) await child.stop().catch(() => undefined);
  if (resources.temporaryRoot) {
    const safePrefix = `${path.join(os.tmpdir(), 'afterroom-auth-')}`;
    assert.ok(resources.temporaryRoot.startsWith(safePrefix), 'refusing to remove a non-fixture directory');
    await rm(resources.temporaryRoot, { recursive: true, force: true });
  }
}

async function createFixtureAccount(authBase, authPool, label = 'player') {
  const loginId = `${label}-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`;
  const email = `${loginId}@fixture.invalid`;
  const name = label === 'player' ? '달콩' : '별이';
  await request(`${authBase}/api/signup/start`, { body: { email } });
  const code = 'ABC234';
  const codeHash = createHash('sha256').update(`${email}:${code}:${COOKIE_SECRET}`).digest('hex');
  const update = await authPool.query(
    `UPDATE email_verifications SET code_hash=$2
     WHERE id=(SELECT id FROM email_verifications WHERE email=$1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1)`,
    [email, codeHash],
  );
  assert.equal(update.rowCount, 1, 'fixture verification request was not persisted');
  const policies = await request(`${authBase}/api/public/policies`);
  const signup = await request(`${authBase}/api/signup/complete`, {
    body: {
      loginId, name, email, code, password: PASSWORD,
      termsAccepted: true, privacyAccepted: true,
      termsVersion: policies.data.termsVersion, privacyVersion: policies.data.privacyVersion,
      policyDigest: policies.data.policyDigest,
    },
  });
  return { id: signup.data.account.id, loginId, email, name };
}

async function completeHostedLogin(authorizationUrl, authBase, user, jar) {
  const authorize = await request(authorizationUrl, { jar, expected: [200, 302] });
  let redirect = authorize.response.headers.get('location') ?? hostedProviderRedirect(authorize.text);
  if (!redirect) {
    const transaction = extractHidden(authorize.text, 'login_transaction');
    const login = await request(`${authBase}/oauth/login`, {
      jar,
      body: new URLSearchParams({ loginId: user.loginId, password: PASSWORD, login_transaction: transaction }),
      expected: [200, 302],
    });
    redirect = login.response.headers.get('location') ?? hostedProviderRedirect(login.text);
  }
  assert.ok(redirect, 'hosted login did not redirect to the Afterroom callback');
  return new URL(redirect);
}

async function providerOnlyLogin({ authBase, callbackUri, clientSecret, user }) {
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  const authorization = new URL('/oauth/authorize', authBase);
  authorization.search = new URLSearchParams({
    client_id: 'afterroom-web', redirect_uri: callbackUri, response_type: 'code',
    scope: 'openid profile email service.permission', state, nonce,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  }).toString();
  const callback = await completeHostedLogin(authorization, authBase, user, new CookieJar());
  assert.equal(callback.searchParams.get('state'), state, 'provider did not preserve state');
  const token = await request(`${authBase}/oauth/token`, {
    body: {
      grant_type: 'authorization_code', client_id: 'afterroom-web', client_secret: clientSecret,
      redirect_uri: callbackUri, code: callback.searchParams.get('code'), code_verifier: verifier,
    },
  });
  return { callback, tokens: token.data };
}

function profile({ id, name, loginId }) {
  return { id, name, loginId };
}

function checkFriend(friends, person) {
  assert.equal(friends.length, 1);
  const { status, ...account } = friends[0];
  assert.deepEqual(account, profile(person));
  assert.ok(['online', 'away', 'offline', 'unknown'].includes(status));
  return status;
}

async function friendFlow(host, peer, user, friend) {
  const requests = 'friends/requests';
  const search = (by, q) => host.api('friends/search?' + new URLSearchParams({ by, q }));
  for (const by of ['loginId', 'name']) {
    assert.deepEqual(await search(by, friend[by]), { accounts: [profile(friend)] });
  }
  assert.deepEqual(await search('loginId', friend.loginId.slice(0, -1)), { accounts: [] });
  assert.deepEqual(await search('loginId', user.loginId), { accounts: [] });
  step('looked up an exact login ID and Korean name without returning self or partial matches');

  for (const [action, status] of [['cancel', 'cancelled'], ['reject', 'rejected'], ['accept', 'accepted']]) {
    const pending = await host.api(requests, { type: 'request', id: friend.id });
    assert.equal(pending.status, 'pending');
    assert.ok(pending.id);
    const sent = await host.api(requests);
    const received = await peer.api(requests);
    const { id, createdAt } = sent.outgoing[0];
    assert.equal(id, pending.id);
    assert.ok(Number.isFinite(Date.parse(createdAt)));
    assert.deepEqual(sent, { incoming: [], outgoing: [{ id, createdAt, account: profile(friend) }] });
    assert.deepEqual(received, { incoming: [{ id, createdAt, account: profile(user) }], outgoing: [] });
    const actor = action === 'cancel' ? host : peer;
    assert.deepEqual(await actor.api(requests, { type: action, id }), { id, status });
    for (const player of [host, peer]) {
      assert.deepEqual(await player.api(requests), { incoming: [], outgoing: [] });
      if (action !== 'accept') assert.deepEqual((await player.api('friends')).friends, []);
    }
  }
  step('sent, cancelled, rejected and accepted friend requests through both Afterroom inboxes');

  // The Chat event stream registers presence asynchronously after session exchange.
  await waitFor(async () => {
    const toHost = checkFriend((await host.api('friends')).friends, friend);
    const toPeer = checkFriend((await peer.api('friends')).friends, user);
    return toHost === 'online' && toPeer === 'online';
  }, undefined, 5_000);
  step('both players saw their accepted friend online in Afterroom');
}

async function gameFlow({ gameBase, authBase, user, friend, authPool, chatBase, peerChat }) {
  async function login(person) {
    const jar = new CookieJar();
    const start = await request(gameBase + '/auth/login', { jar, expected: [302, 303] });
    const redirect = start.response.headers.get('location');
    assert.equal(new URL(redirect).origin, authBase);
    const callback = await completeHostedLogin(redirect, authBase, person, new CookieJar());
    assert.equal(callback.origin, gameBase);
    const before = jar.header();
    const back = await request(callback, { jar, expected: [302, 303] });
    assert.notEqual(jar.header(), before, 'must rotate game session after login');
    assert.match(back.response.headers.get('set-cookie') ?? '', /HttpOnly/i);
    const api = async (route, body, expected) => (await request(gameBase + '/api/' + route, {
      jar, body, expected, headers: { Origin: gameBase },
    })).data;
    const state = await api('state');
    assert.equal(state.me.role, 'player');
    assert.equal(state.me.name, person.name);
    assert.doesNotMatch(JSON.stringify(state), /access_token|refresh_token|client_secret|@fixture\.invalid/);
    return { api, action: (type, fields) => api('action', { type, ...fields }) };
  }
  const host = await login(user);
  const peer = await login(friend);
  checkFriend((await host.api('friends')).friends, friend);
  const { lobby } = await host.action('create');
  await host.action('invite', { friendId: friend.id });
  const incoming = (await peer.api('state')).invites;
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].code, lobby.code);
  assert.equal(incoming[0].name, user.name);
  const joined = await peer.action('accept', { code: lobby.code });
  assert.equal(joined.lobby.code, lobby.code);
  assert.equal(joined.lobby.players.length, 2);
  assert.equal(joined.invites.length, 0);
  step('two authenticated Afterroom sessions joined the same lobby by friend invitation');
  const started = await host.action('start');
  await host.action('chat', { text: '두 번째 문 앞에서 만나요' });
  const { game } = await peer.api('state');
  assert.equal(game.started, started.game.started);
  assert.equal(game.room.id, started.game.room.id);
  assert.equal(game.chat.at(-1).text, '두 번째 문 앞에서 만나요');
  assert.equal(game.chat.at(-1).name, user.name);
  step('both signed-in players entered one match and exchanged a nearby chat');
  await peer.action('leave');
  await host.action('leave');
  const second = await host.action('create');
  await host.action('invite', { friendId: friend.id });
  await request(chatBase + '/api/friends/' + user.id, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + peerChat },
  });
  await peer.api('action', { type: 'accept', code: second.lobby.code }, 403);
  assert.equal((await peer.api('state')).lobby, null);
  assert.deepEqual((await host.api('friends')).friends, []);
  step('rechecked friendship at acceptance after the recipient removed the host in Chat');
  await host.action('leave');
  await friendFlow(host, peer, user, friend);
  const purchased = await peer.action('buy',{ kind: 'notebook' });
  assert.equal(purchased.wallet.items.notebook,1);
  assert.equal((await host.api('state')).wallet.items.notebook,0);
  const token = (await authPool.query(
    "SELECT family_id FROM token_records WHERE account_id=$1 AND client_id='afterroom-web' AND type='refresh_token' AND status='active' ORDER BY created_at DESC LIMIT 1",
    [friend.id],
  )).rows[0];
  assert.ok(token?.family_id);
  await peer.action('logout');
  // A short-lived fixture token can rotate again at the start of logout.
  // Check the complete session family and its latest refresh token.
  await waitFor(async () => {
    const { rows } = await authPool.query(
      "SELECT status FROM token_records WHERE family_id=$1 AND type='refresh_token' ORDER BY created_at DESC",
      [token.family_id],
    );
    return rows[0]?.status === 'revoked' && !rows.some((row) => row.status === 'active');
  }, undefined, 5_000);
  await waitFor(async () => checkFriend((await host.api('friends')).friends, friend) === 'offline', undefined, 5_000);
  step('game logout revoked the provider refresh token and removed Afterroom presence');
  assert.equal((await peer.api('state')).wallet.items.notebook,0);
  const returning = await login(friend);
  assert.deepEqual((await returning.api('state')).wallet,purchased.wallet);
  await returning.action('logout');
  await host.action('logout');
  step('inventory persisted across OhAuth login sessions and remained isolated from other players and guests');
}

async function main() {
  resources.temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'afterroom-auth-'));
  const dataDir = path.join(resources.temporaryRoot, 'postgres');
  const pgPort = await unusedPort();
  const authPort = await unusedPort();
  const callbackPort = await unusedPort();
  const chatPort = await unusedPort();
  const redisPort = await unusedPort();
  const authBase = `http://127.0.0.1:${authPort}`;
  const callbackUri = `http://127.0.0.1:${callbackPort}/auth/callback`;
  const chatBase = `http://127.0.0.1:${chatPort}`;
  const gameBase = `http://127.0.0.1:${callbackPort}`;
  const pwfile = path.join(resources.temporaryRoot, 'db-password');
  await writeFile(pwfile, DB_PASSWORD + '\n', { mode: 0o600 });
  execFileSync('initdb', ['-D', dataDir, '--auth=scram-sha-256', '--username=afterroom_fixture',
    '--pwfile=' + pwfile, '--no-locale', '--encoding=UTF8'], { stdio: 'ignore', env: sanitizedEnv() });
  const postgres = new ManagedProcess('fixture-postgres', 'postgres', [
    '-D', dataDir, '-k', '', '-h', '127.0.0.1', '-p', String(pgPort), '-c', 'fsync=off', '-c', 'synchronous_commit=off',
  ], { cwd: resources.temporaryRoot, env: sanitizedEnv() });
  const databaseUrl = `postgres://afterroom_fixture:${DB_PASSWORD}@127.0.0.1:${pgPort}/postgres`;
  await waitFor(async () => {
    const probe = new Pool({ connectionString: databaseUrl, max: 1 });
    try { await probe.query('SELECT 1'); return true; } finally { await probe.end(); }
  }, postgres);
  step(`started disposable PostgreSQL on loopback port ${pgPort}`);

  await symlink(path.join(AUTH_DIR, 'public'), path.join(resources.temporaryRoot, 'public'), 'dir');
  const authProcess = new ManagedProcess('auth-api-nest', 'node', [path.join(PROJECT, 'scripts/fixture-auth.mjs')], {
    cwd: resources.temporaryRoot,
    env: sanitizedEnv({
      NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(authPort), ISSUER_URL: authBase,
      DATABASE_URL: databaseUrl, RUN_MIGRATIONS: 'false', COOKIE_SECRET,
      ADMIN_OTP_ENCRYPTION_KEY: OTP_KEY, SIGNUP_EMAIL_CODE_PEPPER: COOKIE_SECRET,
      CORS_ORIGINS: `http://127.0.0.1:${callbackPort}`,
      SOCIAL_GOOGLE_CLIENT_ID: '', SOCIAL_GOOGLE_CLIENT_SECRET: '',
      SOCIAL_KAKAO_CLIENT_ID: '', SOCIAL_KAKAO_CLIENT_SECRET: '',
      SOCIAL_NAVER_CLIENT_ID: '', SOCIAL_NAVER_CLIENT_SECRET: '',
      SMTP_HOST: '', SMTP_USER: '', SMTP_PASSWORD: '',
    }),
  });
  await waitFor(async () => (await fetch(`${authBase}/.well-known/openid-configuration`)).ok, authProcess);
  step(`started the real auth-api-nest build on loopback port ${authPort}`);

  const adminJar = new CookieJar();
  const bootstrap = await request(`${authBase}/api/admin/bootstrap/start`, {
    body: {
      loginId: `admin-${Date.now().toString(36)}`, name: 'Fixture Superadmin',
      email: `admin-${Date.now().toString(36)}@fixture.invalid`, password: PASSWORD,
    },
  });
  const adminSession = await request(`${authBase}/api/admin/bootstrap/complete`, {
    jar: adminJar, body: { challengeId: bootstrap.data.challengeId, otpCode: totp(bootstrap.data.otpSecret) },
  });
  step('bootstrapped an isolated fixture superadmin');

  const savedOnboarding = buildRequest(gameBase);
  assert.equal(savedOnboarding.serviceKey, 'afterroom', 'saved onboarding serviceKey drifted');
  assert.equal(savedOnboarding.category, 'game', 'saved onboarding category drifted');
  assert.equal(savedOnboarding.oidcClients?.length, 1, 'saved onboarding must define exactly one client');
  const fixtureOnboarding = {
    ...savedOnboarding,
    requesterName: 'Afterroom isolated E2E',
    requesterEmail: 'afterroom-e2e@fixture.invalid',
    oidcClients: savedOnboarding.oidcClients.map((client) => ({
      ...client,
      // Force the adapter-only refresh. HTTP sessions must outlive the 60s
      // refresh window to exercise Chat reuse and keep one presence stream.
      accessTokenTtlSeconds: PLAY ? 900 : ADAPTER_ONLY ? 45 : 300,
      refreshTokenTtlSeconds: PLAY ? 43200 : 600,
    })),
  };
  const onboarding = await request(`${authBase}/api/service-onboarding-requests`, { body: fixtureOnboarding });
  const approval = await request(`${authBase}/api/admin/service-onboarding-requests/${onboarding.data.request.id}/approve`, {
    jar: adminJar, body: {},
  });
  const clientSecret = approval.data.secrets.find((item) => item.kind === 'oidc_client')?.clientSecret;
  assert.ok(clientSecret, 'auth approval omitted the one-time OIDC client secret');
  step('approved a fixture-only game service and confidential S256 client');

  const authPool = await makePool(databaseUrl);
  await authPool.query('CREATE DATABASE afterroom_chat_fixture');
  const chatDatabaseUrl = new URL('/afterroom_chat_fixture', databaseUrl).href;
  const redisContainer = `afterroom-auth-${process.pid}-${randomBytes(3).toString('hex')}`;
  resources.dockerContainers.add(redisContainer);
  const redis = new ManagedProcess('fixture-redis', 'docker', [
    'run', '--pull=never', '--rm', '--name', redisContainer,
    '-p', `127.0.0.1:${redisPort}:6379`, 'redis:8.2-m01-alpine3.22',
    'redis-server', '--save', '', '--appendonly', 'no',
  ], { cwd: PROJECT, env: sanitizedEnv() });
  await waitFor(() => new Promise((resolve, reject) => {
    const socket = net.connect(redisPort, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', reject);
  }), redis);
  step(`started disposable Redis on loopback port ${redisPort}`);

  const chatProcess = new ManagedProcess('chat-api-nest', 'node', [path.join(CHAT_DIR, 'dist/main.js')], {
    cwd: resources.temporaryRoot,
    env: sanitizedEnv({
      NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(chatPort),
      DATABASE_URL: chatDatabaseUrl, REDIS_URL: `redis://127.0.0.1:${redisPort}`,
      REDIS_PREFIX: `afterroom-e2e-${process.pid}`, AUTH_ISSUER_URL: authBase,
      AUTH_API_BASE_URL: authBase, AUTH_JWKS_URL: `${authBase}/oauth/jwks`,
      AUTH_ALLOWED_SERVICE_KEYS: 'afterroom', CHAT_SESSION_TTL_SECONDS: '120',
    }),
  });
  await waitFor(async () => (await fetch(`${chatBase}/api/health`)).ok, chatProcess);
  step(`started the real chat-api-nest build on loopback port ${chatPort}`);

  const user = await createFixtureAccount(authBase, authPool, 'player');
  const friend = await createFixtureAccount(authBase, authPool, 'friend');
  step('created two fixture players through the real signup contract');

  const firstDirect = await providerOnlyLogin({ authBase, callbackUri, clientSecret, user });
  const secondDirect = await providerOnlyLogin({ authBase, callbackUri, clientSecret, user: friend });
  if (!BROWSER) {
    const serviceId = approval.data.request.approvedSnapshot.serviceId;
    const permissions = await request(`${authBase}/api/admin/services/${serviceId}/permissions`, { jar: adminJar });
    const playerPermission = permissions.data.find((item) => item.key === 'player');
    assert.ok(playerPermission?.id, 'approved fixture service omitted player permission');
    for (const accessToken of [firstDirect.tokens.access_token, secondDirect.tokens.access_token]) {
      const application = await request(`${authBase}/api/service-applications`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { serviceKey: 'afterroom', requestedPermissionKey: 'player', message: 'Fixture friend access' },
      });
      await request(`${authBase}/api/admin/service-applications/${application.data.id}/approve`, {
        jar: adminJar,
        body: {
          targetPermissionDefinitionId: playerPermission.id,
          reviewerAccountId: adminSession.data.account.id,
        },
      });
    }
    step('promoted both fixture accounts to player through the real service application flow');
  }
  const firstChat = await request(`${chatBase}/api/session/exchange`, {
    headers: { Authorization: `Bearer ${firstDirect.tokens.access_token}` }, body: {},
  });
  const secondChat = await request(`${chatBase}/api/session/exchange`, {
    headers: { Authorization: `Bearer ${secondDirect.tokens.access_token}` }, body: {},
  });
  // Exchange imports both profiles into the fixture's directory. Browser users
  // establish their own friendship using only the rendered Afterroom controls.
  if (!BROWSER) {
    const friendRequest = await request(`${chatBase}/api/friend-requests`, {
      headers: { Authorization: `Bearer ${firstChat.data.token}` }, body: { accountId: friend.id },
    });
    await request(`${chatBase}/api/friend-requests/${friendRequest.data.id}/accept`, {
      headers: { Authorization: `Bearer ${secondChat.data.token}` }, body: {},
    });
    step('exchanged real Chat sessions and accepted a real friendship');
  }

  const authEnv = {
    PUBLIC_ORIGIN: gameBase,
    AUTH_ISSUER_URL: authBase, AUTH_PUBLIC_BASE_URL: authBase, AUTH_API_BASE_URL: authBase,
    AUTH_JWKS_URL: `${authBase}/oauth/jwks`, AUTH_SERVICE_KEY: 'afterroom',
    AFTERROOM_OIDC_CLIENT_ID: 'afterroom-web', AFTERROOM_OIDC_CLIENT_SECRET: clientSecret,
    AFTERROOM_OIDC_REDIRECT_URI: callbackUri, CHAT_API_URL: chatBase,
  };
  let gameProcess;
  async function startGame() {
    if (gameProcess) await gameProcess.stop();
    gameProcess = new ManagedProcess('afterroom-web-node', 'node', ['server/index.mjs'], {
      cwd: PROJECT,
      env: sanitizedEnv({
        ...authEnv, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(callbackPort),
        DATA_DIR: path.join(resources.temporaryRoot, 'game-data'),
      }),
    });
    await waitFor(async () => (await fetch(`${gameBase}/api/state`)).ok, gameProcess);
    step(`started the real Afterroom server on loopback port ${callbackPort}`);
  }

  if (!ADAPTER_ONLY) await startGame();
  if (BROWSER) {
    const { runFriendsBrowser } = await import('./test-friends-browser.mjs');
    await runFriendsBrowser({ gameBase, authBase, players: [profile(user), profile(friend)], password: PASSWORD, restart: startGame });
    return;
  }

  if (PLAY) {
    process.stdout.write(`\nAfterroom disposable playground\nURL: ${gameBase}\n`);
    process.stdout.write(`Player 1: ${user.loginId}\nPlayer 2: ${friend.loginId}\nPassword: ${PASSWORD}\n`);
    process.stdout.write('Use two private browser sessions. Press Ctrl-C here to remove every fixture.\n\n');
    await new Promise(() => {});
  }

  const integration = createAuth(authEnv);
  assert.equal(integration.enabled, true, 'createAuth must enable when all OIDC settings are present');
  const rejectedSession = {};
  const rejectedAuthorization = integration.login(rejectedSession);
  const rejectedCallback = await completeHostedLogin(rejectedAuthorization, authBase, user, new CookieJar());
  const validState = rejectedCallback.searchParams.get('state');
  rejectedCallback.searchParams.set('state', `${validState}wrong`);
  await assert.rejects(
    integration.callback(rejectedSession, rejectedCallback),
    (error) => error instanceof Error && 'status' in error && error.status === 400 && /상태/.test(error.message),
    'Afterroom must reject a callback whose state does not match the browser transaction',
  );
  assert.ok(rejectedSession.oidcTransaction, 'state mismatch destroyed the pending legitimate transaction');
  rejectedCallback.searchParams.set('state', validState);
  const recoveredAccount = await integration.callback(rejectedSession, rejectedCallback);
  await integration.logout(recoveredAccount);
  assert.equal(rejectedSession.oidcTransaction, undefined, 'successful callback retained a replayable transaction');
  step('rejected a state mismatch, then completed and consumed the legitimate browser transaction');

  const session = {};
  const authorizationUrl = integration.login(session);
  assert.equal(typeof authorizationUrl, 'string');
  const callback = await completeHostedLogin(authorizationUrl, authBase, user, new CookieJar());
  const account = await integration.callback(session, callback);
  assert.equal(account.id, user.id);
  assert.equal(account.role, 'player', 'approved friend access must be carried by the signed Auth claim');
  assert.equal(JSON.stringify(account).includes(clientSecret), false, 'account object leaked the client secret');
  assert.equal(JSON.stringify(account).includes(PASSWORD), false, 'account object leaked the fixture password');
  step('completed the hosted flow through Afterroom createAuth and preserved player claims');

  const friends = await integration.friends(account);
  assert.equal((await integration.invite(account, friend.id)).name, friend.name);
  checkFriend(friends, friend);
  step('loaded the accepted friendship and checked the invitation through Afterroom createAuth');

  const refreshed = await integration.refresh(account);
  assert.equal(refreshed.id, user.id, 'refresh changed the account identity');
  await integration.logout(account);
  await assert.rejects(integration.refresh(account), (error) => error instanceof Error && 'status' in error && error.status === 401);
  step(ADAPTER_ONLY ? 'rotated and revoked the real provider session through Afterroom createAuth'
    : 'ended the provider and Chat sessions through Afterroom createAuth');

  if (!ADAPTER_ONLY) await gameFlow({ gameBase, authBase, user, friend, authPool, chatBase, peerChat: secondChat.data.token });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    void cleanup().finally(() => {
      if (PLAY) step('cleaned every fixture process and temporary file');
      process.exit(signal === 'SIGINT' ? 0 : 143);
    });
  });
}

try {
  await main();
  await cleanup();
  step('cleaned every fixture process and temporary file');
} catch (error) {
  await cleanup();
  process.stderr.write(`${redact(error?.stack ?? error)}\n`);
  process.exitCode = 1;
}
