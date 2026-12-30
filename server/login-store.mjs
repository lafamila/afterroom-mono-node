import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'

export const loginLifetime = 7 * 24 * 60 * 60
const digest = (session) => createHash('sha256').update(session).digest('hex')

// A backup of the database alone cannot restore a login. A random HttpOnly
// cookie identifies the row and contributes to its per-session encryption key.
export function loginStore(db, clientSecret) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS browser_logins (
      digest TEXT PRIMARY KEY, expires INTEGER NOT NULL, sealed BLOB NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS login_expiry ON browser_logins(expires);
  `)
  const read = db.prepare('SELECT expires, sealed FROM browser_logins WHERE digest=?')
  const write = db.prepare('INSERT OR REPLACE INTO browser_logins VALUES (?, ?, ?)')
  const remove = db.prepare('DELETE FROM browser_logins WHERE digest=?')
  const purge = db.prepare('DELETE FROM browser_logins WHERE expires<=?')
  const key = (session) => Buffer.from(hkdfSync('sha256', clientSecret, session, 'afterroom-login-v1', 32))
  function save(session, expires, account, refreshToken) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key(session), iv)
    cipher.setAAD(Buffer.from(String(expires)))
    const { id, authenticationMethod } = account
    const body = cipher.update(JSON.stringify({ id, authenticationMethod, refreshToken }), 'utf8')
    write.run(digest(session), expires, Buffer.concat([iv, body, cipher.final(), cipher.getAuthTag()]))
  }
  function load(session) {
    if (!session || !/^[\w-]{32}$/.test(session)) return null
    const row = read.get(digest(session))
    if (!row) return null
    if (row.expires > Date.now()) {
      try {
        const data = Buffer.from(row.sealed)
        const decipher = createDecipheriv('aes-256-gcm', key(session), data.subarray(0, 12))
        decipher.setAAD(Buffer.from(String(row.expires)))
        decipher.setAuthTag(data.subarray(-16))
        const plaintext = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()])
        return { ...JSON.parse(plaintext.toString('utf8')), expires: row.expires }
      } catch {
        // A rotated client secret or an invalid record requires a new login.
      }
    }
    remove.run(digest(session))
    return null
  }
  return { save, load, forget: (session) => remove.run(digest(session)), purge: () => purge.run(Date.now()) }
}
