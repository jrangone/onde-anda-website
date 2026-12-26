const inventory = require('./built-in-gallery.json')
const { InputError, isRetiredUpload, mediaPattern, sections } = require('./gallery-content.cjs')
const { changeEntryVisibility, readCatalog, signedMediaUrl } = require('./gallery-storage.cjs')

const eventDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
const youtubeTitles = new Map()

function imagePathFor(entry) {
  if (entry.section === 'video') return entry.thumbnailPath
  if (entry.section === 'music') return entry.coverPath
  return entry.mediaPath
}

async function fetchYouTubeTitle(videoId) {
  const endpoint = new URL('https://www.youtube.com/oembed')
  endpoint.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`)
  endpoint.searchParams.set('format', 'json')
  try {
    const response = await fetch(endpoint, { redirect: 'error', signal: AbortSignal.timeout(2000) })
    if (!response.ok) return null
    const { title } = await response.json()
    return typeof title === 'string' ? title.trim().slice(0, 200) || null : null
  } catch {
    return null
  }
}

async function videoLabel(entry) {
  const { videoId, videoUrl } = entry
  if (!/^[\w-]{11}$/.test(videoId ?? '')) {
    const host = URL.parse(videoUrl)?.hostname.replace(/^www\./, '')
    return host ? `Video from ${host}` : 'Video'
  }

  const cached = youtubeTitles.get(videoId)
  if (cached && cached.expiresAt > Date.now()) return (await cached.title) ?? `YouTube video (${videoId})`

  youtubeTitles.delete(videoId)
  if (youtubeTitles.size >= 128) youtubeTitles.delete(youtubeTitles.keys().next().value)
  const lookup = { title: fetchYouTubeTitle(videoId), expiresAt: Date.now() + 15 * 60_000 }
  youtubeTitles.set(videoId, lookup)
  const title = await lookup.title
  if (!title) lookup.expiresAt = Date.now() + 30_000
  return title ?? `YouTube video (${videoId})`
}

async function uploadedItem(entry, removed) {
  const { id, section } = entry
  let label
  if (section === 'events') label = `Poster for ${eventDate.format(new Date(entry.date))}`
  if (section === 'music') label = `${entry.title} – ${entry.artist}`
  if (section === 'merch') label = entry.description || 'Merch item'
  if (section === 'video') label = await videoLabel(entry)

  const imagePath = imagePathFor(entry)
  const imageUrl = imagePath ? `/admin/${section}?image=${encodeURIComponent(id)}`
    : entry.videoId ? `https://i.ytimg.com/vi/${entry.videoId}/mqdefault.jpg` : ''
  return { id, label, imageUrl, removed }
}

async function listItems(section) {
  const { entries, removedIds, hiddenAdminIds } = await readCatalog()
  const uploads = await Promise.all(entries.filter(entry =>
    entry.section === section && !isRetiredUpload(entry) && !hiddenAdminIds.has(entry.id))
    .reverse().map(entry => uploadedItem(entry, removedIds.has(entry.id))))
  const builtIn = inventory[section].items.filter(({ id }) => !hiddenAdminIds.has(id)).map(({ id, label, imageUrl }) =>
    ({ id, label, imageUrl, removed: removedIds.has(id) }))
  return [...uploads, ...builtIn]
}

async function changeItemVisibility({ id, section, action }) {
  if (typeof id !== 'string' || typeof section !== 'string' || !Object.hasOwn(sections, section)) {
    throw new InputError('Choose an item from this gallery.')
  }
  await changeEntryVisibility(id, section, action)
}

async function adminImageUrl(section, id) {
  if (typeof id !== 'string') return null
  const { entries, hiddenAdminIds } = await readCatalog()
  if (hiddenAdminIds.has(id)) return null
  const item = entries.find(entry => entry.section === section && entry.id === id && !isRetiredUpload(entry))
  const imagePath = item && imagePathFor(item)
  if (!imagePath || !mediaPattern.test(imagePath)) return null
  return signedMediaUrl(imagePath, 'get')
}

module.exports = { adminImageUrl, changeItemVisibility, listItems }
