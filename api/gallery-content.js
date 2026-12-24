const { entryMediaPaths, isRetiredUpload, mediaPattern } = require('../lib/gallery-content.cjs')
const { readCatalog, readRemovedIds, signedMediaUrl, storageReady } = require('../lib/gallery-storage.cjs')

module.exports = async function galleryContent(request, response) {
  response.setHeader('Cache-Control', 'private, no-store')
  response.setHeader('X-Robots-Tag', 'noindex, nofollow')
  if (process.env.VERCEL_ENV !== 'preview' && process.env.VERCEL_ENV !== 'production') {
    return response.status(404).end()
  }
  if (request.method !== 'GET') return response.setHeader('Allow', 'GET').status(405).end()
  const { include, media } = request.query
  const withRemoved = include === 'removed'
  if (!storageReady()) return media ? response.status(404).end()
    : response.json(withRemoved ? { entries: [], removedBuiltInIds: [] } : [])

  try {
    const [catalog, removedIds] = await Promise.all([readCatalog(), readRemovedIds()])
    const entries = catalog.entries.filter(entry => !isRetiredUpload(entry) && !removedIds.has(entry.id))
    if (!media) {
      return response.json(withRemoved
        ? { entries, removedBuiltInIds: [...removedIds].filter(id => id.startsWith('assets/')) }
        : entries)
    }
    if (typeof media !== 'string' || !mediaPattern.test(media) || !entries.some(entry => entryMediaPaths(entry).includes(media))) {
      return response.status(404).end()
    }
    const location = await signedMediaUrl(media, 'get')
    response.writeHead(307, { Location: location }).end()
  } catch (error) {
    console.error('Gallery storage request failed:', error.name)
    response.status(503).end('Gallery content is temporarily unavailable.')
  }
}
