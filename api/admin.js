const { createHmac, scrypt, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const { renderAdminPage } = require('../lib/admin-page.cjs')
const { adminImageUrl, listItems, setItemRemoved } = require('../lib/admin-items.cjs')
const { InputError, recordFrom, sections, types } = require('../lib/gallery-content.cjs')
const { mediaDetails, saveEntry, signedMediaUrl, storageReady, validateMedia } = require('../lib/gallery-storage.cjs')

const cookieName = '__Host-onde-anda-admin'
const sessionSeconds = 4 * 60 * 60
const derivePasswordDigest = promisify(scrypt)
// Both environments share these accounts. Only salted password verifiers are stored here.
const adminAccounts = new Map([
  ['jacopo', {
    salt: '84276b8849942f8de8b1faf0fd2d2e33',
    digest: Buffer.from('8bb5c27d2a96dcc7557bfea8beb019be9c47d943e6900d1dd1d2abcdc240b3b9', 'hex'),
  }],
  ['andrea', {
    salt: '92e560921002816c769a4159dcea8be7',
    digest: Buffer.from('70ff0df50939bb9662fc36c66d0e31588239832a21518a90f8532f82ae338b7f', 'hex'),
  }],
  ['podi', {
    salt: '7f72b481b625a57a558dacdff35e24d4',
    digest: Buffer.from('abd9d8f7aafb2e3f57da45863ee4d2872b04e2210aadb050bd2a096a076dba53', 'hex'),
  }],
  ['nick', {
    salt: '577817f1560d3cc564bb2ffe3067e72f',
    digest: Buffer.from('959e02231674b9042d329710833021d89601e357ebbeb6317218b7d8d4260142', 'hex'),
  }],
  ['george', {
    salt: '23b62a657211db45dc47b8b31bc7c025',
    digest: Buffer.from('c673385fc65902eaf254401c47f59c54e03859307b388b268bce71e492da0bbb', 'hex'),
  }],
])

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
    if (body?.action === 'remove' || body?.action === 'restore') {
      const removed = body.action === 'remove'
      await setItemRemoved(body, removed)
      return response.json({ removed })
    }
    const entry = await recordFrom(body)
    const uploads = [
      { field: 'file', path: entry.mediaPath, mediaType: body.mediaType },
      { field: 'cover', path: entry.coverPath, mediaType: body.coverMediaType },
    ].filter(({ path }) => path)
    if (body.action === 'prepare-upload' && uploads.length) {
      const plans = await Promise.all(uploads.map(async ({ field, path, mediaType }) => {
        if (await mediaDetails(path)) return { field, uploaded: true }
        const uploadUrl = await signedMediaUrl(path, 'put', {
          allowedContentTypes: [mediaType],
          maximumSizeInBytes: types[mediaType].maxBytes,
        })
        return { field, uploadUrl }
      }))
      return response.json({ plans })
    }
    if (body.action !== 'publish') throw new InputError('Choose a valid action.')
    await Promise.all(uploads.map(({ path, mediaType }) => validateMedia(path, mediaType, types[mediaType])))
    await saveEntry(entry)
    return response.status(201).json({ saved: true })
  } catch (error) {
    if (error instanceof InputError) return response.status(400).json({ error: error.message })
    console.error('Gallery update failed:', error.name)
    return response.status(503).json({ error: 'The gallery could not be updated. Please try again.' })
  }
}

module.exports = async function admin(request, response) {
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' blob: data: https://i.ytimg.com https://*.private.blob.vercel-storage.com; connect-src 'self' https://vercel.com/api/blob/ blob:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")

  const environment = process.env.VERCEL_ENV
  if (environment !== 'production' && environment !== 'preview') {
    response.writeHead(404).end('Not found')
    return
  }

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
    const { image, items } = request.query
    if (section && (items === '1' || image !== undefined)) {
      if (!signedIn) return response.status(401).json({ error: 'Sign in again to manage gallery items.' })
      if (!storageReady()) return response.status(503).json({ error: 'Gallery storage is unavailable.' })
      try {
        if (image !== undefined) {
          const location = await adminImageUrl(section, image)
          if (!location) return response.status(404).end()
          return response.writeHead(307, { Location: location }).end()
        }
        return response.json(await listItems(section))
      } catch (error) {
        console.error('Gallery inventory request failed:', error.name)
        return response.status(503).json({ error: 'Could not load gallery items. Try reloading this page.' })
      }
    }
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
    const account = adminAccounts.get(username)
    const validLogin = action === 'sign-in' && account &&
      typeof password === 'string' && password.length <= 128 &&
      timingSafeEqual(
        await derivePasswordDigest(password, account.salt, account.digest.length),
        account.digest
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
