const sections = { events: 'Events', video: 'Video', music: 'Music', merch: 'Merch' }
const retiredVideoUpload = '8c2a521c-fa39-4f02-9c5b-a2e9e438e50e'
// The birthday tee has a permanent gallery tile. Retire its duplicate upload.
const retiredTeeUpload = '94fa67a0-c169-4ea8-ae2a-e26205fe5531'
const prefix = process.env.VERCEL_ENV === 'production' ? 'onde-anda-admin-live' : 'onde-anda-admin-preview'
const MB = 1024 * 1024
const types = {
  'image/jpeg': { extension: 'jpg', maxBytes: 15 * MB },
  'image/png': { extension: 'png', maxBytes: 15 * MB },
  'audio/mpeg': { extension: 'mp3', maxBytes: 100 * MB },
}
const imageTypes = ['image/jpeg', 'image/png']
const allowedTypes = {
  events: imageTypes,
  music: ['audio/mpeg'],
  merch: imageTypes,
}
const recordId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const mediaPattern = new RegExp(`^${prefix}/media/[a-f0-9-]{36}(?:-cover|-thumbnail)?\\.(jpg|png|mp3)$`)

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

function imageDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 80e6) {
    throw new InputError('Choose an image with valid dimensions and no more than 80 megapixels.')
  }
  return { width, height }
}

function mediaPath(id, contentType, suffix = '') {
  return `${prefix}/media/${id}${suffix}.${types[contentType].extension}`
}

async function recordFrom(input) {
  const { id, section, mediaType } = input ?? {}
  if (typeof id !== 'string' || !recordId.test(id) || typeof section !== 'string' || !Object.hasOwn(sections, section)) {
    throw new InputError('Choose a valid section.')
  }
  if (section !== 'video' && !allowedTypes[section].includes(mediaType)) {
    throw new InputError('Choose a supported file format.')
  }
  const record = { id, section }
  if (section === 'video') {
    const { isDirectVideo, videoFromBeginning } = await import('../public/video-link.mjs')
    const url = webLink(input.videoUrl, 'video URL')
    const videoId = youtubeId(url)
    if (/^(?:www\.|m\.)?youtube(?:-nocookie)?\.com$|^youtu\.be$/.test(url.hostname)
        && !/^[\w-]{11}$/.test(videoId ?? '')) {
      throw new InputError('Enter the link to an individual YouTube video.')
    }
    record.videoUrl = videoFromBeginning(url).href
    if (videoId) record.videoId = videoId
    if (!videoId && isDirectVideo(url)) record.directVideo = true
    return record
  }
  record.mediaPath = mediaPath(id, mediaType)
  if (section === 'music') {
    if (input.coverMediaType !== 'image/jpeg') throw new InputError('Upload a JPG cover for this track.')
    return {
      ...record, title: text(input.title, 'song name'), artist: text(input.artist, 'artist name'),
      coverPath: mediaPath(id, input.coverMediaType, '-cover'),
      ...imageDimensions(input.coverWidth, input.coverHeight),
    }
  }
  Object.assign(record, imageDimensions(Number(input.width), Number(input.height)))
  if (section === 'merch') {
    if (mediaType !== 'image/png' || input.cutout !== true) {
      throw new InputError('Reload Admin and choose the photo again to prepare its cutout.')
    }
    return {
      ...record, cutout: true, description: text(input.description, 'product description'),
      storeUrl: webLink(input.storeUrl, 'store link').href,
    }
  }
  const date = input.date
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
    throw new InputError('Enter a valid event date.')
  }
  return { ...record, date, ticketUrl: input.ticketUrl ? webLink(input.ticketUrl, 'ticket link').href : '' }
}

function entryMediaPaths(entry) {
  return [entry.mediaPath, entry.coverPath, entry.thumbnailPath].filter(Boolean)
}

function isRetiredUpload(entry) {
  return entry.id === retiredTeeUpload || entry.id === retiredVideoUpload
}

module.exports = { InputError, entryMediaPaths, isRetiredUpload, mediaPattern, prefix, recordFrom, retiredVideoUpload, sections, types }
