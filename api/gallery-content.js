const { entryMediaPaths, mediaPattern, retiredVideoUpload } = require('../lib/gallery-content.cjs')
const { readCatalog, signedMediaUrl, storageReady } = require('../lib/gallery-storage.cjs')

// The birthday tee has a permanent gallery tile. Retire its duplicate upload.
const retiredTeeUpload = '94fa67a0-c169-4ea8-ae2a-e26205fe5531'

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
    const catalog = await readCatalog()
    const entries = catalog.entries.filter(entry => entry.id !== retiredTeeUpload && entry.id !== retiredVideoUpload)
    if (!media) return response.json(entries)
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
