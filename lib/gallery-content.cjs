const sections = { events: 'Events', video: 'Video', music: 'Music', merch: 'Merch' }
const prefix = process.env.VERCEL_ENV === 'production' ? 'onde-anda-admin-live' : 'onde-anda-admin-preview'
const MB = 1024 * 1024
const types = {
  'image/jpeg': { extension: 'jpg', maxBytes: 15 * MB },
  'image/png': { extension: 'png', maxBytes: 15 * MB },
  'audio/mpeg': { extension: 'mp3', maxBytes: 100 * MB },
}
const allowedTypes = {
  events: ['image/jpeg', 'image/png'],
  music: ['audio/mpeg'],
  merch: ['image/jpeg', 'image/png'],
}
const recordId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const mediaPattern = new RegExp(`^${prefix}/media/([a-f0-9-]{36})\\.(jpg|png|mp3)$`)

class InputError extends Error {}

function text(value, field) {
  const cleaned = typeof value === 'string' ? value.trim() : ''
  if (!cleaned || cleaned.length > 150) throw new InputError(`Enter a ${field} of up to 150 characters.`)
  return cleaned
}

function webLink(value, field) {
  let url
  try { url = new URL(value) } catch {
    throw new InputError(`Enter a valid ${field}.`)
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048) {
    throw new InputError(`Enter a valid HTTPS ${field}.`)
  }
  return url
}

function youtubeId(url) {
  if (url.hostname === 'youtu.be') {
    return url.pathname.split('/')[1]
  }
  if (['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
    if (url.pathname === '/watch') return url.searchParams.get('v')
    return /^\/(?:shorts|embed|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1]
  }
}

function recordFrom(input) {
  const { id, section, mediaType } = input ?? {}
  if (!recordId.test(id) || !Object.hasOwn(sections, section)) throw new InputError('Choose a valid section.')
  if (section !== 'video' && !allowedTypes[section].includes(mediaType)) {
    throw new InputError('Choose a supported file format.')
  }
  const record = { id, section }
  if (section === 'video') {
    const url = webLink(input.videoUrl, 'video URL')
    const videoId = youtubeId(url)
    if (/^(?:www\.|m\.)?youtube(?:-nocookie)?\.com$|^youtu\.be$/.test(url.hostname)
        && !/^[\w-]{11}$/.test(videoId ?? '')) {
      throw new InputError('Enter the link to an individual YouTube video.')
    }
    return { ...record, videoUrl: url.href, ...(videoId ? { videoId } : {}) }
  }
  record.mediaPath = `${prefix}/media/${id}.${types[mediaType].extension}`
  if (section === 'music') {
    return { ...record, title: text(input.title, 'song name'), artist: text(input.artist, 'artist name') }
  }
  const width = Number(input.width)
  const height = Number(input.height)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 80e6) {
    throw new InputError('Choose an image with valid dimensions and no more than 80 megapixels.')
  }
  Object.assign(record, { width, height })
  if (section === 'merch') {
    return { ...record, storeUrl: webLink(input.storeUrl, 'store link').href }
  }
  const date = input.date
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new InputError('Enter a valid event date.')
  }
  return { ...record, date, ticketUrl: input.ticketUrl ? webLink(input.ticketUrl, 'ticket link').href : '' }
}

module.exports = { InputError, mediaPattern, prefix, recordFrom, sections, types }
