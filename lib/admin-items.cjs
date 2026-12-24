const builtInItems = require('./built-in-gallery.json')
const { InputError, isRetiredUpload, sections } = require('./gallery-content.cjs')
const { readCatalog, readRemovedIds, removeEntry } = require('./gallery-storage.cjs')

const eventDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

function uploadedItem(entry) {
  const { id, section, mediaPath, coverPath, thumbnailPath } = entry
  let label
  if (section === 'events') label = `Poster for ${eventDate.format(new Date(entry.date))}`
  if (section === 'music') label = `${entry.title} – ${entry.artist}`
  if (section === 'merch') label = entry.description || 'Merch item'
  if (section === 'video') label = entry.videoUrl

  const imagePath = section === 'video' ? thumbnailPath : section === 'music' ? coverPath : mediaPath
  const imageUrl = imagePath ? '/gallery-content?media=' + encodeURIComponent(imagePath)
    : entry.videoId ? `https://i.ytimg.com/vi/${entry.videoId}/mqdefault.jpg` : ''
  return { id, label, imageUrl }
}

async function listItems(section) {
  const [{ entries }, removedIds] = await Promise.all([readCatalog(), readRemovedIds()])
  const uploads = entries.filter(entry => entry.section === section && !isRetiredUpload(entry))
    .reverse().map(uploadedItem)
  const builtIn = builtInItems.filter(entry => entry.section === section)
  return [...uploads, ...builtIn].filter(item => !removedIds.has(item.id))
}

async function removeItem({ id, section }) {
  if (typeof id !== 'string' || typeof section !== 'string' || !Object.hasOwn(sections, section)) {
    throw new InputError('Choose an item from this gallery.')
  }
  const builtIn = builtInItems.some(item => item.section === section && item.id === id)
  if (!builtIn) {
    const { entries } = await readCatalog()
    if (!entries.some(entry => entry.section === section && entry.id === id && !isRetiredUpload(entry))) {
      throw new InputError('This item could not be found in this gallery.')
    }
  }
  await removeEntry(id)
}

module.exports = { listItems, removeItem }
