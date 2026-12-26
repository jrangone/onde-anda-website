const {
  BlobNotFoundError, BlobPreconditionFailedError, get, head, issueSignedToken, presignUrl, put,
} = require('@vercel/blob')
const inventory = require('./built-in-gallery.json')
const { InputError, isRetiredUpload, prefix, retiredVideoUpload } = require('./gallery-content.cjs')

const catalogPath = `${prefix}/catalog.json`
const removedPath = `${prefix}/removed-items.json`
const privateBlob = { access: 'private' }

function storageReady() {
  // The SDK resolves the short-lived Vercel token from the function request.
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
}

async function readJson(pathname) {
  const result = await get(pathname, {
    ...privateBlob, useCache: false, headers: { 'accept-encoding': 'identity' },
  })
  if (!result) return { value: null, etag: null }
  return { value: await new Response(result.stream).json(), etag: result.blob.etag }
}

async function readCatalog() {
  const { value, etag } = await readJson(catalogPath)
  if (value && !Array.isArray(value)) {
    return {
      entries: value.entries, removedIds: new Set(value.removedIds),
      hiddenAdminIds: new Set(value.hiddenAdminIds), etag,
    }
  }
  // Deployments before restoration stored removals in a separate blob.
  const { value: removedIds } = await readJson(removedPath)
  return { entries: value ?? [], removedIds: new Set(removedIds ?? []), hiddenAdminIds: new Set(), etag }
}

function preservePublishedPlacements(entries, removedIds, layout) {
  const galleryEntries = entries.filter(entry => !isRetiredUpload(entry))
  const placed = new Map(layout.preservePlacements(galleryEntries, inventory, removedIds)
    .map(entry => [entry.id, entry]))
  return entries.map(entry => placed.get(entry.id) ?? entry)
}

async function updateCatalog(update) {
  const layout = await import('./gallery-layout.mjs')
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 100 * 2 ** (attempt - 1)))
    const catalog = await readCatalog()
    const { removedIds, hiddenAdminIds, etag } = catalog
    const updated = update(catalog, layout)
    if (!updated) return

    let writeOptions = { allowOverwrite: false }
    if (etag !== null) {
      // A download can supply a weak ETag. Use the storage ETag only when
      // it represents the same version as the catalog we just read.
      const metadata = await mediaDetails(catalogPath)
      if (!etag || !metadata?.etag || etag.replace(/^W\//, '') !== metadata.etag) continue
      writeOptions = { allowOverwrite: true, ifMatch: metadata.etag }
    }

    try {
      await put(catalogPath, JSON.stringify({ entries: updated, removedIds: [...removedIds], hiddenAdminIds: [...hiddenAdminIds] }), {
        ...privateBlob,
        contentType: 'application/json',
        ...writeOptions,
      })
      return
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) continue
      if (etag === null && (await readJson(catalogPath)).etag !== null) continue
      throw error
    }
  }
  throw new InputError('The gallery could not confirm the latest version. Please try saving again.')
}

function saveEntry(entry) {
  return updateCatalog(({ entries, removedIds }, layout) => {
    const saved = entries.find(({ id }) => id === entry.id)
    if (saved) {
      const { addedAt, placement, placementSlot, ...fields } = saved
      if (JSON.stringify(fields) !== JSON.stringify(entry)) {
        throw new InputError('This entry is already saved. Reload the page before adding a new one.')
      }
      return
    }
    // Keep the historical sequence for catalog records that predate stored placements.
    const placementSlot = entries.reduce((next, savedEntry) => {
      if (savedEntry.section !== entry.section || savedEntry.id === retiredVideoUpload
          || !Number.isInteger(savedEntry.placementSlot)) return next
      return Math.max(next, savedEntry.placementSlot + 1)
    }, 0)
    const positioned = preservePublishedPlacements(entries, removedIds, layout)
    const placement = layout.placementForNewEntry({ ...entry, placementSlot },
      positioned.filter(item => !isRetiredUpload(item)), inventory, removedIds)
    return [...positioned, { ...entry, placementSlot, placement, addedAt: new Date().toISOString() }]
  })
}

function changeEntryVisibility(id, section, action) {
  const builtIn = inventory[section].items.find(item => item.id === id)
  return updateCatalog(({ entries, removedIds, hiddenAdminIds }, layout) => {
    if (!builtIn && !entries.some(entry => entry.section === section && entry.id === id && !isRetiredUpload(entry))) {
      throw new InputError('This item could not be found in this gallery.')
    }
    if (action === 'hide-from-admin') {
      if (!removedIds.has(id)) throw new InputError('Remove this item from the website first.')
      if (hiddenAdminIds.has(id)) return
      hiddenAdminIds.add(id)
      return entries
    }
    if (hiddenAdminIds.has(id)) throw new InputError('This item was removed from Admin. Reload the page.')
    const removed = action === 'remove'
    if (removedIds.has(id) === removed) return
    let updated = preservePublishedPlacements(entries, removedIds, layout)
    if (removed) {
      removedIds.add(id)
    } else {
      const restored = builtIn ?? updated.find(entry => entry.id === id)
      const galleryUploads = updated.filter(entry => !isRetiredUpload(entry))
      const placements = new Map(layout.moveUploadsForRestore(id, restored, section, galleryUploads, inventory, removedIds)
        .map(entry => [entry.id, entry]))
      updated = updated.map(entry => placements.get(entry.id) ?? entry)
      removedIds.delete(id)
    }
    return updated
  })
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

module.exports = { changeEntryVisibility, mediaDetails, readCatalog, saveEntry, signedMediaUrl, storageReady, validateMedia }
