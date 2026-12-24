const { parse } = require('parse5')

function attribute(node, name) {
  return node.attrs?.find(attr => attr.name === name)?.value
}

function descendants(node, match) {
  return (node.childNodes ?? []).flatMap(child =>
    match(child) ? [child] : descendants(child, match))
}

function nodeText(node) {
  return node.value ?? (node.childNodes ?? []).map(nodeText).join('')
}

function galleryInventory(html) {
  const document = parse(html)
  const sections = { events: 'events', videos: 'video', music: 'music', merch: 'merch' }
  const ids = new Set()
  return descendants(document, node => node.tagName === 'section' && Object.hasOwn(sections, attribute(node, 'id')))
    .flatMap(node => {
      const section = sections[attribute(node, 'id')]
      return descendants(node, item => attribute(item, 'data-figma') !== undefined).map(tile => {
        const [image] = descendants(tile, child => child.tagName === 'img')
        const source = image && attribute(image, 'src')
        const id = source?.split(/[?#]/, 1)[0]
        if (!id?.startsWith('assets/') || ids.has(id)) {
          throw new Error(`Invalid or duplicate gallery image in ${section}: ${source}`)
        }
        ids.add(id)
        const label = (section === 'music' ? attribute(tile, 'aria-label')
          : section === 'merch' ? nodeText(tile).trim()
            : attribute(image, 'alt')) || 'Gallery item'
        return { id, section, label, imageUrl: '/' + source }
      })
    })
}

module.exports = { galleryInventory }
