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
  return Object.fromEntries(descendants(document, node => node.tagName === 'section' && Object.hasOwn(sections, attribute(node, 'id')))
    .map(node => {
      const section = sections[attribute(node, 'id')]
      const cardWidth = Number(attribute(node, 'data-card-width'))
      const cardHeight = Number(/--card-height:\s*([\d.]+)/.exec(attribute(node, 'style') ?? '')?.[1])
      const items = descendants(node, item => attribute(item, 'data-figma') !== undefined).map(tile => {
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
        const [x, y, width = cardWidth] = attribute(tile, 'data-figma').split(' ').map(Number)
        if (![x, y, width, cardHeight].every(Number.isFinite) || width <= 0 || cardHeight <= 0) {
          throw new Error(`Invalid gallery placement in ${section}: ${source}`)
        }
        return { id, label, imageUrl: '/' + source, x, y, width, height: cardHeight }
      })
      return [section, { cardWidth, cardHeight, items }]
    }))
}

module.exports = { galleryInventory }
