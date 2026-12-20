const { createHmac, scrypt, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const { renderAdminPage } = require('../lib/admin-page.cjs')

const cookieName = '__Host-onde-anda-admin'
const sessionSeconds = 4 * 60 * 60
const previewUsername = 'jacopo'
const derivePasswordDigest = promisify(scrypt)
const previewPasswordSalt = '5c2d69eb04ece3991d3873f29dc45a29'
const previewPasswordDigest = Buffer.from(
  'e6007cbbe38511f2cd3058f5cb4ce63ebe10b086bc7a38f112861c36de994a38', 'hex'
)

function signature(expiry, key) {
  return createHmac('sha256', key).update(expiry).digest()
}

function hasSession(token, key) {
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(token ?? '')
  return Boolean(match &&
    Number(match[1]) > Math.floor(Date.now() / 1000) &&
    timingSafeEqual(signature(match[1], key), Buffer.from(match[2], 'hex')))
}

function sessionCookie(value, maxAge) {
  return `${cookieName}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`
}

module.exports = async function admin(request, response) {
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")

  if (process.env.VERCEL_ENV !== 'preview') {
    response.writeHead(404).end('Not found')
    return
  }

  const { key } = require('../lib/admin-preview-key.json')
  const render = (options = {}, status = 200) => response
    .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(renderAdminPage(options))

  if (request.method === 'GET') {
    render({ signedIn: hasSession(request.cookies[cookieName], key) })
    return
  }
  if (request.method !== 'POST') {
    response.writeHead(405, { Allow: 'GET, POST' }).end('Method not allowed')
    return
  }
  if (request.headers.origin !== `https://${request.headers.host}`) {
    response.writeHead(403).end('Forbidden')
    return
  }
  if (request.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') {
    response.writeHead(415).end('Unsupported media type')
    return
  }
  const { action, username, password } = request.body ?? {}
  if (action === 'sign-out') {
    response.setHeader('Set-Cookie', sessionCookie('', 0))
  } else {
    const validLogin = action === 'sign-in' && username === previewUsername &&
      typeof password === 'string' && password.length <= 128 &&
      timingSafeEqual(
        await derivePasswordDigest(password, previewPasswordSalt, previewPasswordDigest.length),
        previewPasswordDigest
      )
    if (!validLogin) {
      render({ invalidLogin: true }, 401)
      return
    }
    const expiry = String(Math.floor(Date.now() / 1000) + sessionSeconds)
    const token = `${expiry}.${signature(expiry, key).toString('hex')}`
    response.setHeader('Set-Cookie', sessionCookie(token, sessionSeconds))
  }
  response.writeHead(303, { Location: '/admin' }).end()
}
