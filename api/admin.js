const { createHmac, scrypt, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const { renderAdminPage } = require('../lib/admin-page.cjs')
const { InputError, recordFrom, sections, types } = require('../lib/gallery-content.cjs')
const { mediaDetails, saveEntry, signedMediaUrl, storageReady, validateMedia } = require('../lib/gallery-storage.cjs')

const cookieName = '__Host-onde-anda-admin'
const sessionSeconds = 4 * 60 * 60
const adminUsername = 'jacopo'
const derivePasswordDigest = promisify(scrypt)
// Production has a separate, randomly generated password. Keep only the verifier here.
const loginVerifiers = {
  preview: {
    salt: '5c2d69eb04ece3991d3873f29dc45a29',
    digest: Buffer.from('e6007cbbe38511f2cd3058f5cb4ce63ebe10b086bc7a38f112861c36de994a38', 'hex'),
  },
  production: {
    salt: '10ffa4e5c4d07c9fe118c7a491d9ffc5',
    digest: Buffer.from('196211bde3109e3ac0316182d2c4476a0b1f982d5cda53c4614021f464089154', 'hex'),
  },
}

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

async function changeGallery(request, response, signedIn) {
  if (!signedIn) return response.status(401).json({ error: 'Sign in again before saving.' })
  if (!storageReady()) return response.status(503).json({ error: 'Upload storage is not connected yet.' })

  try {
    const body = request.body
    const entry = recordFrom(body)
    if (body.action === 'prepare-upload' && entry.mediaPath) {
      if (await mediaDetails(entry.mediaPath)) return response.json({ uploaded: true })
      const uploadUrl = await signedMediaUrl(entry.mediaPath, 'put', {
        allowedContentTypes: [body.mediaType],
        maximumSizeInBytes: types[body.mediaType].maxBytes,
      })
      return response.json({ uploadUrl })
    }
    if (body.action !== 'publish') throw new InputError('Choose a valid action.')
    if (entry.mediaPath) await validateMedia(entry.mediaPath, body.mediaType, types[body.mediaType])
    await saveEntry(entry)
    return response.status(201).json({ saved: true })
  } catch (error) {
    if (error instanceof InputError) return response.status(400).json({ error: error.message })
    console.error('Gallery save failed:', error.name)
    return response.status(503).json({ error: 'This entry could not be saved. Please try again.' })
  }
}

module.exports = async function admin(request, response) {
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' blob: data:; connect-src 'self' https://vercel.com/api/blob/ blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")

  const environment = process.env.VERCEL_ENV
  if (!Object.hasOwn(loginVerifiers, environment)) {
    response.writeHead(404).end('Not found')
    return
  }

  const { salt, digest } = loginVerifiers[environment]
  const { key } = require('../lib/admin-preview-key.json')
  const signedIn = hasSession(request.cookies[cookieName], key)
  const { section } = request.query
  if (section !== undefined && (typeof section !== 'string' || !Object.hasOwn(sections, section))) {
    return response.writeHead(404).end('Not found')
  }
  const render = (options = {}, status = 200) => response
    .writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(renderAdminPage({ ...options, isPreview: environment === 'preview' }))

  if (request.method === 'GET') {
    render({ signedIn, section, storageAvailable: storageReady() })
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
  const contentType = request.headers['content-type']?.split(';')[0]
  if (contentType === 'application/json') return changeGallery(request, response, signedIn)
  if (contentType !== 'application/x-www-form-urlencoded') {
    response.writeHead(415).end('Unsupported media type')
    return
  }
  const { action, username, password } = request.body ?? {}
  if (action === 'sign-out') {
    response.setHeader('Set-Cookie', sessionCookie('', 0))
  } else {
    const validLogin = action === 'sign-in' && username === adminUsername &&
      typeof password === 'string' && password.length <= 128 &&
      timingSafeEqual(
        await derivePasswordDigest(password, salt, digest.length),
        digest
      )
    if (!validLogin) {
      render({ invalidLogin: true, section }, 401)
      return
    }
    const expiry = String(Math.floor(Date.now() / 1000) + sessionSeconds)
    const token = `${expiry}.${signature(expiry, key).toString('hex')}`
    response.setHeader('Set-Cookie', sessionCookie(token, sessionSeconds))
  }
  response.writeHead(303, { Location: section ? `/admin/${section}` : '/admin' }).end()
}
