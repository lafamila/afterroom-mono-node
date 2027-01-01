import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseEnv } from 'node:util'
import { fileURLToPath } from 'node:url'
import { onboarding } from '../scripts/auth-onboarding.mjs'
import { createAuth } from '../server/auth.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')
const production = read('deploy/afterroom.env.example')
const origin = 'https://room.lafamila.xyz'

test('NAS template matches runtime keys and the exact production OhAuth request', () => {
  const env = parseEnv(production)
  assert.deepEqual(Object.keys(env).sort(), Object.keys(parseEnv(read('.env.example'))).sort())
  assert.equal(env.PUBLIC_ORIGIN, origin)
  assert.equal(env.AFTERROOM_OIDC_CLIENT_SECRET, '')
  assert.throws(() => createAuth(env), /Production requires/)
  const auth = createAuth({ ...env, AFTERROOM_OIDC_CLIENT_SECRET: 'test-only' })
  assert.ok(auth.enabled)
  const request = JSON.parse(read('deploy/afterroom-onboarding.json'))
  assert.deepEqual(request, onboarding(origin))
  assert.equal(request.serviceKey, env.AUTH_SERVICE_KEY)
  assert.equal(request.oidcClients[0].clientId, env.AFTERROOM_OIDC_CLIENT_ID)
  assert.deepEqual(request.oidcClients[0].redirectUris, [env.AFTERROOM_OIDC_REDIRECT_URI])
  assert.equal(env.DATA_DIR, '/app/.data')
})

test('the offline container preflight rejects mistyped pixel settings before opening the data directory', () => {
  const script = read('scripts/deploy-afterroom-prod.sh').split("<<'JS'\n")[1].split('\nJS\n')[0]
  const secret = 'synthetic-test-client-secret'
  for (const [key, bad] of [['AFTERROOM_PIXEL_EVENT', 'yes'], ['AFTERROOM_PIXEL_ROOMS', '0,30']]) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-'], {
      cwd: root, encoding: 'utf8', input: script,
      env: { ...parseEnv(production), AFTERROOM_OIDC_CLIENT_SECRET: secret, [key]: bad },
    })
    assert.equal(result.status, 1)
    assert.ok(result.stderr.includes(key), result.stderr)
    assert.ok(!(result.stdout + result.stderr).includes(secret))
  }
})

test('deployment preview is offline and init never replaces an existing secret', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'afterroom deploy '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, '.env')
  const run = (...args) => spawnSync('bash', [join(root, 'scripts/deploy-afterroom-prod.sh'), ...args], {
    cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, AFTERROOM_ENV_FILE: file },
  })
  assert.equal(run('--init-env').status, 0)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(readFileSync(file, 'utf8'), production)
  const marker = 'synthetic-secret-for-test'
  writeFileSync(file, 'AFTERROOM_OIDC_CLIENT_SECRET=' + marker)
  assert.notEqual(run('--init-env').status, 0)
  const plan = run('--dry-run')
  assert.equal(plan.status, 0)
  assert.ok(plan.stdout.includes('127.0.0.1:3055:3055'))
  assert.ok(plan.stdout.includes('afterroom-data:/app/.data'))
  assert.ok(!(plan.stdout + plan.stderr).includes(marker))
  assert.equal(readFileSync(file, 'utf8'), 'AFTERROOM_OIDC_CLIENT_SECRET=' + marker)
  assert.equal(run('--unknown').status, 2)
  assert.equal(run('').status, 2)
  assert.equal(run('--dry-run', '--init-env').status, 2)
})
