import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import assert from 'node:assert/strict'

let count = 0
for (const dir of ['public', 'server', 'tests', 'scripts']) {
  for (const file of readdirSync(dir, { recursive: true })) {
    const path = resolve(dir, file)
    if (!/\.m?js$/.test(path)) continue
    const check = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' })
    assert.equal(check.status, 0, path)
    const source = readFileSync(path, 'utf8')
    assert(!/[ \t]+$/m.test(source), 'Trailing whitespace in ' + path)
    for (const [, ref] of source.matchAll(/^import .*?from ['"](\..*?)['"]/gm)) {
      assert(existsSync(resolve(dirname(path), ref)), path + ' cannot resolve ' + ref)
    }
    count++
  }
}
console.log('Checked', count, 'modules.')
