const {
  BlobNotFoundError, BlobPreconditionFailedError, get, head, issueSignedToken, presignUrl, put,
} = require('@vercel/blob')
const { InputError, prefix, retiredVideoUpload } = require('./gallery-content.cjs')

const catalogPath = `${prefix}/catalog.json`
const removedPath = `${prefix}/removed-items.json`
const privateBlob = { access: 'private' }

function storageReady() {
  // The SDK resolves the short-lived Vercel token from the function request.
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
}

async function readList(pathname) {
  const result = await get(pathname, { ...privateBlob, useCache: false })
  if (!result) return { entries: [], etag: null }
  const entries = await new Response(result.stream).json()
  return { entries, etag: result.blob.etag }
}

function readCatalog() {
  return readList(catalogPath)
}

async function readRemovedIds() {
  return new Set((await readList(removedPath)).entries)
}

async function updateList(pathname, update) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { entries, etag } = await readList(pathname)
    const updated = update(entries)
    if (!updated) return
    try {
      await put(pathname, JSON.stringify(updated), {
        ...privateBlob,
        contentType: 'application/json',
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      })
      return
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) continue
      if (!etag && (await readList(pathname)).etag) continue
      throw error
    }
  }
  throw new InputError('Someone else saved a change at the same time. Please try again.')
}

function saveEntry(entry) {
  return updateList(catalogPath, entries => {
    const saved = entries.find(({ id }) => id === entry.id)
    if (saved) {
      const { addedAt, placementSlot, ...fields } = saved
      if (JSON.stringify(fields) !== JSON.stringify(entry)) {
        throw new InputError('This entry is already saved. Reload the page before adding a new one.')
      }
      return
    }
    // Reserve the next slot in the same conditional write as the entry.
    const placementSlot = entries.reduce((next, savedEntry) => {
      if (savedEntry.section !== entry.section || savedEntry.id === retiredVideoUpload
          || !Number.isInteger(savedEntry.placementSlot)) return next
      return Math.max(next, savedEntry.placementSlot + 1)
    }, 0)
    return [...entries, { ...entry, placementSlot, addedAt: new Date().toISOString() }]
  })
}

function removeEntry(id) {
  return updateList(removedPath, ids => ids.includes(id) ? undefined : [...ids, id])
}

async function signedMediaUrl(pathname, operation, limits = {}) {
  const validUntil = Date.now() + (operation === 'put' ? 15 : 60) * 60 * 1000
  const token = await issueSignedToken({ pathname, operations: [operation], validUntil, ...limits })
  const { presignedUrl } = await presignUrl(token, {
    pathname, operation, ...privateBlob, validUntil, ...limits,
    ...(operation === 'put' ? { allowOverwrite: false, addRandomSuffix: false } : {}),
  })
  return presignedUrl
}

async function mediaDetails(path) {
  try {
    return await head(path)
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null
    throw error
  }
}

async function validateMedia(path, mediaType, { maxBytes }) {
  const details = await mediaDetails(path)
  if (!details || details.contentType !== mediaType || details.size < 3 || details.size > maxBytes) {
    throw new InputError('The upload is missing or has an unsupported format. Choose the file again.')
  }
  const blob = await get(path, privateBlob)
  const reader = blob.stream.getReader()
  let bytes = Buffer.alloc(0)
  try {
    while (bytes.length < 8) {
      const { value, done } = await reader.read()
      if (done) break
      bytes = Buffer.concat([bytes, Buffer.from(value.subarray(0, 8 - bytes.length))])
    }
  } finally {
    await reader.cancel()
  }
  const prefix = bytes.toString('hex')
  const matches = mediaType === 'image/png' ? prefix.startsWith('89504e470d0a1a0a')
    : mediaType === 'image/jpeg' ? prefix.startsWith('ffd8ff')
      : prefix.startsWith('494433') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)
  if (!matches) throw new InputError('The file contents do not match the selected format. Choose a different file.')
}

module.exports = { mediaDetails, readCatalog, readRemovedIds, removeEntry, saveEntry, signedMediaUrl, storageReady, validateMedia }
