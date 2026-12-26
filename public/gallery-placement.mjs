export const approvedPositions = {
  events: [[1400, 170], [60, 585], [470, 848], [277, 622], [225, 855]],
  video: [[1192, 215], [918, -22], [36, 750], [575, 845], [1196, 398]],
  music: [[130, 24], [37, 275], [171, 826], [400, -28], [1456, 847]],
  merch: [[18, -87], [42, 646], [660, 820], [1210, 55], [1272, 539]],
};

const additionalPositions = {
  events: [[1450, 94], [35, 665], [1290, 675], [250, 560], [1020, 855], [1530, 332], [440, 780], [95, 335]],
  video: [[135, 340], [92, 750], [295, 64], [1065, 720], [265, 850], [1300, 460]],
  music: [[245, 135], [1455, 195], [1300, 790], [455, 820], [820, 875], [960, 42], [1440, 610]],
  merch: [[1215, 618], [1420, 320], [930, 790], [400, 780], [78, 445], [1180, 120]],
};

export function bestPlacement(section, { width, height }, items, avoidOccupied = false) {
  const positions = additionalPositions[section];
  const taken = (x, y) => items.some(item => item.x === x && item.y === y);
  let candidates = avoidOccupied ? positions.filter(([x, y]) => !taken(x, y)) : positions;
  for (let inset = 24; !candidates.length; inset += 24) {
    candidates = positions.map(([x, y]) => [x + inset, y - inset]).filter(([x, y]) => !taken(x, y));
  }
  let best = candidates[0];
  let smallestOverlap = Infinity;
  for (const [left, top] of candidates) {
    const overlap = items.reduce((area, item) => area +
      Math.max(0, Math.min(left + width, item.x + item.width) - Math.max(left, item.x)) *
      Math.max(0, Math.min(top + height, item.y + item.height) - Math.max(top, item.y)), 0);
    if (overlap < smallestOverlap) {
      smallestOverlap = overlap;
      best = [left, top];
    }
  }
  return best;
}

export function placementFor(entry, size, items) {
  return entry.placement ?? approvedPositions[entry.section][entry.placementSlot]
    ?? bestPlacement(entry.section, size, items);
}

// The five full-size placements reviewed at 1280 × 720, in sample order.
// Keep the logical slot IDs above so saved catalogs and restored items still match.
const reviewedDesktopSlots = {
  events: { size: [161, 201], positions: [[951, 7], [165, 513], [955, 512], [166, 6], [85, 313]] },
  video: { size: [324, 182], positions: [[882, 157], [74, 155], [74, 382], [882, 382], [948, 454]] },
  music: { size: [151, 151], positions: [[126, 9], [129, 326], [128, 559], [1000, 7], [1001, 563]] },
  merch: { size: [253, 308], positions: [[873, 6], [873, 405], [154, 405], [153, 7], [1017, 304]] },
};

export function reviewedSlotIndex(section, x, y) {
  return approvedPositions[section].findIndex(([left, top]) => left === x && top === y);
}

export function desktopUploadPosition(section, x, y, { width, height }, stage) {
  const slot = reviewedSlotIndex(section, x, y);
  const reviewed = reviewedDesktopSlots[section];
  const [offsetX, offsetY] = slot === -1
    ? [x / 1680, y / 1050]
    : [reviewed.positions[slot][0] / (1280 - reviewed.size[0]),
      reviewed.positions[slot][1] / (720 - reviewed.size[1])];
  const fit = (offset, free) => Math.min(1, Math.max(0, offset)) * Math.max(0, free);
  return { x: fit(offsetX, stage.width - width), y: fit(offsetY, stage.height - height) };
}
