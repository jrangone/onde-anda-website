import { approvedPositions, bestPlacement, placementFor } from '../public/gallery-placement.mjs';

function sizeFor(entry, inventory) {
  const { cardWidth, cardHeight } = inventory[entry.section];
  const width = { video: 473, music: 220 }[entry.section] ?? cardWidth;
  const height = entry.section === 'events' ? width * entry.height / entry.width : cardHeight;
  return { width, height };
}

function rectFor(entry, inventory) {
  const [x, y] = entry.placement;
  return { x, y, ...sizeFor(entry, inventory) };
}

function placeExisting(entries, inventory, removedIds) {
  const occupied = Object.fromEntries(Object.entries(inventory).map(([section, { items }]) =>
    [section, items.filter(item => !removedIds.has(item.id))]));
  return entries.filter(entry => !removedIds.has(entry.id)).map(entry => {
    const items = occupied[entry.section];
    const placement = placementFor(entry, sizeFor(entry, inventory), items);
    const positioned = { ...entry, placement };
    items.push(rectFor(positioned, inventory));
    return positioned;
  });
}

export function preservePlacements(entries, inventory, removedIds) {
  if (entries.every(entry => entry.placement)) return entries;
  const visible = new Map(placeExisting(entries, inventory, removedIds).map(entry => [entry.id, entry]));
  const historical = visible.size < entries.length
    ? new Map(placeExisting(entries, inventory, new Set()).map(entry => [entry.id, entry]))
    : visible;
  return entries.map(entry => visible.get(entry.id) ?? historical.get(entry.id));
}

function samePosition(item, [x, y]) {
  return item.x === x && item.y === y;
}

function occupiedIn(section, entries, inventory, removedIds) {
  return [
    ...inventory[section].items.filter(item => !removedIds.has(item.id)),
    ...entries.filter(entry => entry.section === section && !removedIds.has(entry.id))
      .map(entry => rectFor(entry, inventory)),
  ];
}

function firstAvailablePosition(entry, entries, inventory, removedIds, occupied) {
  const { section } = entry;
  const removedPositions = new Map([
    ...inventory[section].items.map(item => [item.id, [item.x, item.y]]),
    ...entries.filter(item => item.section === section).map(item => [item.id, item.placement]),
  ]);
  const available = position => position && !occupied.some(item => samePosition(item, position));
  for (const id of removedIds) {
    const position = removedPositions.get(id);
    if (available(position)) return position;
  }
  return approvedPositions[section].find(available)
    ?? bestPlacement(section, sizeFor(entry, inventory), occupied, true);
}

export function placementForNewEntry(entry, entries, inventory, removedIds) {
  const occupied = occupiedIn(entry.section, entries, inventory, removedIds);
  return firstAvailablePosition(entry, entries, inventory, removedIds, occupied);
}

export function moveUploadsForRestore(id, restored, section, entries, inventory, removedIds) {
  const position = restored.placement ?? [restored.x, restored.y];
  const displaced = entries.filter(entry => entry.section === section && entry.id !== id
    && !removedIds.has(entry.id) && samePosition(rectFor(entry, inventory), position));
  if (!displaced.length) return entries;

  const occupied = occupiedIn(section, entries, inventory, removedIds)
    .filter(item => !samePosition(item, position));
  const size = restored.placement ? sizeFor(restored, inventory) : restored;
  occupied.push({ x: position[0], y: position[1], width: size.width, height: size.height });
  const moved = new Map();
  for (const entry of displaced) {
    const placement = firstAvailablePosition(entry, entries, inventory, removedIds, occupied);
    const updated = { ...entry, placement };
    occupied.push(rectFor(updated, inventory));
    moved.set(entry.id, updated);
  }
  return entries.map(entry => moved.get(entry.id) ?? entry);
}
