// Test-only bootstrap for the workspace's compiled Auth AppModule. The normal
// Auth entry point listens on all interfaces and reads .env from its own cwd.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { basename } from 'node:path'

assert.equal(process.env.NODE_ENV, 'test')
assert.match(basename(process.cwd()), /^afterroom-auth-/)
assert.match(process.env.DATABASE_URL ?? '', /^postgres:\/\/afterroom_fixture:[A-Za-z0-9_-]+@127\.0\.0\.1:\d+\/postgres$/)
const fromAuth = createRequire(new URL('../../auth-api-nest/package.json', import.meta.url))
const { NestFactory } = fromAuth('@nestjs/core')
const { ValidationPipe } = fromAuth('@nestjs/common')
const cookieParser = fromAuth('cookie-parser')
const { AppModule } = fromAuth('./dist/app.module.js')
const { AppConfigService } = fromAuth('./dist/config/app-config.service.js')

const app = await NestFactory.create(AppModule)
const config = app.get(AppConfigService)
app.use(cookieParser(config.cookieSecret))
app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }))
app.enableCors({ origin: config.corsOrigins, credentials: true })
await app.listen(config.port, '127.0.0.1')
