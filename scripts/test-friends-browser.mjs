// Called from the disposable OhAuth + Chat fixture. Browser storage stays in memory.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { state } from './browser-walk.mjs'

export async function runFriendsBrowser({ gameBase, authBase, players, password, restart }) {
  const { chromium } = await import(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
  const output = process.env.SHOT_DIR
  if (output) await mkdir(output, { recursive: true })
  const origins = new Set([gameBase, authBase])
  for (const origin of origins) assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  const metadata = await (await fetch(authBase + '/.well-known/openid-configuration')).json()
  const silent = metadata.prompt_values_supported?.includes('none')
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  const errors = []

  async function open(mobile, storageState) {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 846 },
      isMobile: mobile, hasTouch: mobile, storageState, serviceWorkers: 'block',
    })
    await context.route('**/*', route =>
      origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    page.on('pageerror', error => errors.push(error.name))
    await page.goto(gameBase)
    await page.locator('#connection.online').waitFor()
    return page
  }

  async function shot(page, name) {
    if (!output) return
    assert.equal(new URL(page.url()).origin, gameBase)
    await page.evaluate(() => document.fonts.ready)
    const device = page.viewportSize().width < 600 ? 'mobile' : 'desktop'
    await page.screenshot({ path: join(output, device + '-' + name + '.png'), fullPage: true, animations: 'disabled' })
  }

  async function signedIn(page, player) {
    await page.locator('#profile').filter({ hasText: player.name }).waitFor()
    const { me } = await state(page)
    assert.equal(me.id, player.id)
    assert.equal(me.role, 'visitor')
  }

  async function login(player, mobile) {
    let page = await open(mobile)
    await page.click('#profile')
    await page.click('#login')
    await page.waitForURL(url => url.origin === authBase && url.pathname === '/oauth/authorize')
    await page.fill('input[name=loginId]', player.loginId)
    await page.fill('input[name=password]', password)
    await page.press('input[name=password]', 'Enter')
    await page.waitForURL(url => url.origin === gameBase && url.pathname === '/' && !url.search)
    await signedIn(page, player)
    await page.reload()
    await signedIn(page, player)
    // Simulate closing the browser. Session-only cookies must not rescue a failed restore.
    const saved = await page.context().storageState()
    saved.cookies = saved.cookies.filter(cookie => cookie.expires > 0)
    assert.ok(saved.cookies.some(cookie => cookie.name === 'afterroom' && cookie.httpOnly))
    await page.context().close()
    if (silent && !mobile) {
      // Simulate visiting with only the existing OhAuth SSO session.
      const sso = { cookies: saved.cookies.filter(c => !c.name.startsWith('afterroom')), origins: [] }
      assert.ok(sso.cookies.length > 0)
      const returning = await open(false, sso)
      await signedIn(returning, player)
      await logout(returning)
      await returning.context().close()
      console.log('ok - existing OhAuth SSO entered the game automatically and respected explicit logout')
    }
    page = await open(mobile, saved)
    await signedIn(page, player)
    assert.equal(await page.locator('#contacts').count(), 0, 'The phonebook belongs to the in-game mobile only')
    assert.ok(await page.locator('#friend-menu').evaluate(button => {
      const icon = button.querySelector('svg').getBoundingClientRect()
      const label = button.querySelector('span').getBoundingClientRect()
      return icon.right <= label.left && button.scrollHeight <= button.clientHeight && document.body.scrollWidth <= innerWidth
    }), 'Friends header must fit on one line')
    await shot(page, 'home')
    return page
  }

  async function contacts(page, tab) {
    await page.click('#friend-menu')
    await page.click('#social [data-tab="' + tab + '"]')
  }

  async function search(page, by, person) {
    await contacts(page, 'search')
    await page.selectOption('#friend-by', by)
    await page.fill('#friend-query', person[by])
    await page.press('#friend-query', 'Enter')
    await page.locator('#social [data-social="request"]').waitFor()
    await page.locator('#friend-body .friend-who strong').filter({ hasText: person.name }).waitFor()
    await shot(page, 'search-' + by)
  }

  async function respond(page, type) {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === gameBase + '/api/friends/requests' && r.request().method() === 'POST'),
      page.click('#social [data-social="' + type + '"]'),
    ])
    assert.equal(response.request().postDataJSON().type, type)
    assert.ok(response.ok(), type + ' failed with HTTP ' + response.status())
    const result = await response.json()
    assert.equal(result.status, { request: 'pending', reject: 'rejected', accept: 'accepted' }[type])
    // The modal refreshes the inbox after POST. Let it finish before reopening a tab.
    const updated = type === 'request' ? '요청 보냄' : '대기 중인 친구 요청이 없습니다.'
    await page.locator('#friend-body').filter({ hasText: updated }).waitFor()
    await page.click('#close')
  }

  async function requestFriend(sender, receiver, by, person, decision) {
    await search(sender, by, person)
    await respond(sender, 'request')
    await contacts(sender, 'requests')
    await sender.locator('#social [data-social="cancel"]').waitFor()
    await shot(sender, 'request-sent')
    await sender.click('#close')
    // The other account stays on the home page until the notification arrives.
    await receiver.locator('#friend-badge').waitFor({ timeout: 10000 })
    assert.equal(await receiver.innerText('#friend-badge'), '1')
    await contacts(receiver, 'requests')
    await receiver.locator('#social [data-social="accept"]').waitFor()
    await receiver.locator('#social [data-social="reject"]').waitFor()
    await shot(receiver, 'request-incoming')
    await respond(receiver, decision)
  }

  async function list(page, friend) {
    await contacts(page, 'list')
    if (friend) {
      await page.locator('#social [data-status="online"]').waitFor()
      await page.locator('#friend-body .friend-who strong').filter({ hasText: friend.name }).waitFor()
    } else {
      await page.locator('#friend-body .friend-empty').filter({ hasText: '아직 추가한 친구가 없습니다.' }).waitFor()
      assert.equal((await page.innerText('#friend-count')).trim(), '0')
    }
    await shot(page, friend ? 'friends-online' : 'friends-empty')
    await page.click('#close')
  }

  async function invite(host, peer, accept) {
    await host.click('#create')
    await host.locator('#lobby:visible').waitFor()
    const code = (await host.innerText('#code')).trim()
    await host.click('#friends')
    await host.locator('#social [data-social="invite"]').waitFor()
    await shot(host, 'lobby-invite')
    await host.click('#social [data-social="invite"]')
    await host.locator('#friend-body .friend-row').filter({ hasText: '초대함' }).waitFor()
    await host.click('#close')
    await peer.click('#invites')
    await peer.locator('#dialog [data-accept]').waitFor()
    assert.equal(await peer.getAttribute('#dialog [data-accept]', 'data-accept'), code)
    await shot(peer, 'game-invitation')
    await peer.click(accept ? '#dialog [data-accept]' : '#dialog [data-decline]')
    await peer.locator('#dialog').waitFor({ state: 'hidden' })
    if (accept) {
      for (const page of [host, peer]) {
        await page.locator('#members .person').nth(1).waitFor()
        assert.equal((await page.innerText('#code')).trim(), code)
        await shot(page, 'joined-lobby')
      }
      await peer.click('#leave')
      await peer.locator('#home:visible').waitFor()
    } else {
      assert.equal((await state(peer)).lobby, null)
      await host.click('#friends')
      await host.locator('#social [data-social="invite"]').waitFor()
      await host.click('#close')
    }
    await host.click('#leave')
    await host.locator('#home:visible').waitFor()
  }

  async function logout(page) {
    await page.click('#profile')
    await page.click('#logout')
    await page.locator('#dialog').waitFor({ state: 'hidden' })
    await page.reload()
    await page.locator('#connection.online').waitFor()
    assert.equal((await state(page)).me.role, 'guest')
    await page.click('#profile')
    await page.locator('#login').waitFor()
  }

  try {
    const desktop = await login(players[0], false)
    const mobile = await login(players[1], true)
    console.log('ok - isolated desktop and mobile visitor logins survived reload and browser restart')
    await restart()
    await Promise.all([desktop.reload(), mobile.reload()])
    await Promise.all([signedIn(desktop, players[0]), signedIn(mobile, players[1])])
    console.log('ok - both browsers resumed their own verified accounts after a game server restart')
    await Promise.all([list(desktop), list(mobile)])
    await requestFriend(desktop, mobile, 'loginId', players[1], 'reject')
    await requestFriend(mobile, desktop, 'name', players[0], 'accept')
    await Promise.all([list(desktop, players[1]), list(mobile, players[0])])
    console.log('ok - exact ID and Korean name searches, rejection, new request, acceptance and mutual presence')
    await invite(desktop, mobile, false)
    await invite(mobile, desktop, true)
    await Promise.all([logout(desktop), logout(mobile)])
    assert.deepEqual(errors, [])
    console.log('ok - both invitation dialogs, decline, joining the same lobby and persistent logout')
  } finally {
    await browser.close()
  }
}
