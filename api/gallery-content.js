const { mediaPattern } = require('../lib/gallery-content.cjs')
const { readCatalog, signedMediaUrl, storageReady } = require('../lib/gallery-storage.cjs')

module.exports = async function galleryContent(request, response) {
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (process.env.VERCEL_ENV !== 'preview' && process.env.VERCEL_ENV !== 'production') {
    return response.status(404).end()
  }
  if (request.method !== 'GET') return response.setHeader('Allow', 'GET').status(405).end()
  const { media } = request.query
  if (!storageReady()) return media ? response.status(404).end() : response.json([])

  try {
    const { entries } = await readCatalog()
    if (!media) return response.json(entries)
    if (typeof media !== 'string' || !mediaPattern.test(media) || !entries.some(entry => entry.mediaPath === media)) {
      return response.status(404).end()
    }
    const location = await signedMediaUrl(media, 'get')
    response.writeHead(307, { Location: location }).end()
  } catch (error) {
    console.error('Gallery storage request failed:', error.name)
    response.status(503).end('Gallery content is temporarily unavailable.')
  }
}
