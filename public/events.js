const landing = document.querySelector(".landing");
const navigation = document.querySelector(".site-nav");
const stickerCursor = document.querySelector(".sticker-cursor");
const supportsStickerCursor = typeof stickerCursor.showPopover === "function";
const brand = document.querySelector(".brand");
const events = document.querySelector("#events");
const videos = document.querySelector("#videos");
const music = document.querySelector("#music");
const merch = document.querySelector("#merch");
const musicAudio = music.querySelector("audio");
const musicStatus = music.querySelector(".music-status");
const trackLabel = music.querySelector(".music-caption");
const trackNames = Array.from(music.querySelectorAll(".music-tile"), tile => tile.getAttribute("aria-label"));
const captionMeasure = document.createElement("canvas").getContext("2d");
const musicIndicator = document.createElement("span");
musicIndicator.className = "music-indicator";
musicIndicator.setAttribute("aria-hidden", "true");
const posterViewer = document.querySelector(".poster-viewer");
const enlargedPoster = posterViewer.querySelector("img");
const videoViewer = document.querySelector(".video-viewer");
const videoPlayer = videoViewer.querySelector(".video-player");
const watchLink = videoViewer.querySelector(".video-watch-link");
const videoStatus = videoViewer.querySelector(".video-status");
const videoCover = videoPlayer.querySelector("img");
const stackedLayout = window.matchMedia("(width <= 699px), (any-hover: none) and (any-pointer: coarse)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// The desktop composition uses the coordinates in the 1680 × 1050 Figma frame.
const stageWidth = 1680;
const stageHeight = 1050;
const galleries = [events, videos, music, merch].map(section => ({
  section,
  stage: section.querySelector(".gallery-stage"),
  cardHeight: Number.parseFloat(section.style.getPropertyValue("--card-height")),
  toggle: navigation.querySelector(`[aria-controls="${section.id}"]`),
  items: Array.from(section.querySelectorAll("[data-figma]"), (element, index) => {
    const [x, y, width = Number(section.dataset.cardWidth)] = element.dataset.figma.split(" ").map(Number);
    return { element, index, x, y, width, revealLead: 0, reveal: 0 };
  }),
}));

let activeGallery = null;
let selectedTrack = null;
let stopViewer = null;
let youtubeApi;
let focusedItem = null;
let hoveredItem = null;
let hoverStart = null;
let frame = 0;
let previousTime = 0;
let cursor = { x: 0, y: 0 };
let follow = { x: 0, y: 0 };
let scale = 1;
let availableWidth = 0;

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function placeItems(time = 0, moving = false, revealEase = 1) {
  const activeItem = hoveredItem || focusedItem;
  const { section, stage, cardHeight, items } = activeGallery;
  if (!items.length) return;
  const stageBounds = activeItem || (section === music && selectedTrack) || items.some(item => item.reveal > 0)
    ? stage.getBoundingClientRect()
    : null;
  const frameTop = stageBounds ? Math.max(0, -stageBounds.top) : 0;
  const frameBottom = stageBounds ? Math.min(stageBounds.height, innerHeight - stageBounds.top) : 0;
  for (const item of items) {
    const { element, index, width, layout, motionBounds } = item;
    const phase = index * 1.71;
    const drift = moving ? 3 : 0;
    const left = layout.left + (follow.x * 8 + Math.sin(time / 1900 + phase) * drift) * scale;
    const top = layout.top + (follow.y * 5 + Math.cos(time / 2200 + phase) * drift) * scale;

    const target = item === activeItem || element === selectedTrack ? 1 : 0;
    // Keep the Figma positions at rest. Hover brings clipped edges into view.
    item.revealLead += (target - item.revealLead) * revealEase;
    item.reveal += (item.revealLead - item.reveal) * revealEase;
    if (target === 0 && item.reveal < 0.001) item.reveal = 0;
    const revealedLeft = clamp(left, 0, availableWidth - width * scale);
    const shownLeft = clamp(left + (revealedLeft - left) * item.reveal, motionBounds.left, motionBounds.right);
    let revealedTop = Math.max(top, 0);
    if (stageBounds && item.reveal > 0) {
      revealedTop = clamp(top, frameTop, Math.max(frameTop, frameBottom - cardHeight * scale));
    }
    const shownTop = clamp(top + (revealedTop - top) * item.reveal, motionBounds.top, motionBounds.bottom);
    element.toggleAttribute("data-revealing", item.reveal > 0 && (revealedLeft !== left || revealedTop !== top));
    element.style.transform = `translate(${shownLeft}px, ${shownTop}px)`;
  }
}

function getNavigationBounds(scene, gap) {
  return new Map(Array.from(navigation.querySelectorAll("button"), button => {
    const rect = button.getBoundingClientRect();
    return [button.getAttribute("aria-controls"), {
      left: rect.left - scene.left - gap,
      top: rect.top - scene.top - gap,
      right: rect.right - scene.left + gap,
      bottom: rect.bottom - scene.top + gap,
    }];
  }));
}

function placeAroundNavigation(item, { left, top, width, height }, scene, labels) {
  // Each rectangle is a range of card positions on one side of every button.
  // Keep the card in the same range while it drifts or slides into view.
  const unbounded = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
  const regions = labels.reduce((regions, label) => regions.flatMap(region => [
    { ...region, right: Math.min(region.right, label.left - width) },
    { ...region, left: Math.max(region.left, label.right) },
    { ...region, bottom: Math.min(region.bottom, label.top - height) },
    { ...region, top: Math.max(region.top, label.bottom) },
  ]).filter(region => region.left <= region.right && region.top <= region.bottom), [unbounded]);

  const visibleRight = Math.max(0, scene.width - width);
  const visibleBottom = Math.max(0, scene.height - height);
  const visibleLeft = clamp(left, 0, visibleRight);
  const visibleTop = clamp(top, 0, visibleBottom);

  let bestScore = Infinity;
  for (const region of regions) {
    const x = clamp(left, region.left, region.right);
    const y = clamp(top, region.top, region.bottom);
    const revealX = clamp(visibleLeft, region.left, region.right);
    const revealY = clamp(visibleTop, region.top, region.bottom);
    const revealClipping = Math.abs(revealX - clamp(revealX, 0, visibleRight))
      + Math.abs(revealY - clamp(revealY, 0, visibleBottom));
    const score = Math.hypot(x - left, y - top) + 2 * revealClipping;
    if (score >= bestScore) continue;

    bestScore = score;
    item.motionBounds = region;
    item.layout = { left: x, top: y, right: x + width, bottom: y + height, width, height };
  }
  item.element.style.width = `${width}px`;
}

// Spread the original anchors towards the edges of the available space.
function fitAnchor(center, midpoint, start, end, available, size, gap) {
  const distance = center - midpoint;
  const reach = distance < 0 ? midpoint - start : end - midpoint;
  const travel = Math.max(0, (available - size) / 2 - gap);
  return (available - size) / 2 + distance / reach * travel;
}

function visiblePoints(box, inFront) {
  let visible = 0;
  for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      if (!inFront.some(other => containsPoint(other, box.left + box.width * x, box.top + box.height * y))) {
        visible++;
      }
    }
  }
  return visible;
}

function layoutScore(box, inFront, labels) {
  const visible = Math.min(6, visiblePoints(box, inFront));
  const overlapsLabel = labels.some(label => (
    box.left < label.right && box.right > label.left
    && box.top < label.bottom && box.bottom > label.top
  ));
  return visible === 6 && !overlapsLabel ? 7 : visible;
}

function arrangeMusicItems() {
  const { stage, cardHeight, items } = activeGallery;
  const halfSize = cardHeight / 2;
  const edges = {
    left: Math.min(halfSize, ...items.map(item => item.x + halfSize)),
    right: Math.max(stageWidth - halfSize, ...items.map(item => item.x + halfSize)),
    top: Math.min(halfSize, ...items.map(item => item.y + halfSize)),
    bottom: Math.max(stageHeight - halfSize, ...items.map(item => item.y + halfSize)),
  };
  const scene = stage.getBoundingClientRect();
  availableWidth = scene.width;
  const availableHeight = scene.height;
  scale = 0.9 * Math.min(availableWidth / stageWidth, availableHeight / stageHeight);
  music.style.setProperty("--gallery-unit", `${scale}px`);

  const gap = Math.max(4, 8 * scale);
  const layoutHeight = availableHeight - Math.max(26, 38 * scale);
  const labelBounds = getNavigationBounds(scene, gap);
  const labels = [...labelBounds.values()];
  const inFront = [...labels];

  // Reserve a visible part of each card without undoing the overlapping collage.
  const frontToBack = [...items].reverse();
  for (const item of frontToBack) {
    const width = item.width * scale;
    const height = cardHeight * scale;
    const anchorX = fitAnchor(item.x + item.width / 2, stageWidth / 2, edges.left, edges.right, availableWidth, width, gap);
    const labelAbove = labelBounds.get(item.element.dataset.belowLabel);
    const bottom = labelAbove ? availableHeight : layoutHeight;
    // Tuck the cover beside the label if the viewport is too short to fit it below.
    const x = labelAbove && labelAbove.bottom + height + gap > bottom
      ? Math.min(anchorX, labelAbove.left - width)
      : anchorX;
    const y = labelAbove?.bottom
      ?? fitAnchor(item.y + halfSize, stageHeight / 2, edges.top, edges.bottom, layoutHeight, height, gap);
    const makeBox = (left, top) => {
      left = clamp(left, gap, Math.max(gap, availableWidth - width - gap));
      top = clamp(top, gap, Math.max(gap, bottom - height - gap));
      return { left, top, right: left + width, bottom: top + height, width, height };
    };
    let box = makeBox(x, y);
    let score = layoutScore(box, inFront, labels);
    for (const step of [0.18, 0.36, 0.54, 0.72, 0.9]) {
      if (score === 7) break;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const candidate = makeBox(x + dx * step * width, y + dy * step * height);
        const candidateScore = layoutScore(candidate, inFront, labels);
        if (candidateScore > score) {
          box = candidate;
          score = candidateScore;
        }
        if (score === 7) break;
      }
    }
    placeAroundNavigation(item, box, scene, labels);
    inFront.push(item.layout);
  }

  // Resize keeps the selected card in its current animation state.
  placeItems(0, false, 0);
}

function arrangeItems() {
  if (activeGallery.section === music) {
    arrangeMusicItems();
    return;
  }
  const scene = activeGallery.stage.getBoundingClientRect();
  const logo = brand.getBoundingClientRect();
  scale = logo.width / 800;
  availableWidth = scene.width;
  const offsetX = (scene.width - stageWidth * scale) / 2;
  const offsetY = logo.top - scene.top + (logo.height - stageHeight * scale) / 2;
  const labels = [...getNavigationBounds(scene, Math.max(4, 8 * scale)).values()];
  for (const item of activeGallery.items) {
    placeAroundNavigation(item, {
      left: offsetX + item.x * scale,
      top: offsetY + item.y * scale,
      width: item.width * scale,
      height: activeGallery.cardHeight * scale,
    }, scene, labels);
  }
  placeItems();
}

function animate(time) {
  const elapsed = previousTime ? Math.min(time - previousTime, 50) : 16;
  previousTime = time;
  const ease = 1 - Math.exp(-elapsed / 440);
  follow.x += (cursor.x - follow.x) * ease;
  follow.y += (cursor.y - follow.y) * ease;
  placeItems(time, true, 1 - Math.exp(-elapsed / 215));
  frame = requestAnimationFrame(animate);
}

function updateMotion() {
  cancelAnimationFrame(frame);
  previousTime = 0;
  follow = { x: 0, y: 0 };
  if (!activeGallery?.items.length) return;
  if (stackedLayout.matches) {
    setHoveredItem(null);
    for (const { element } of activeGallery.items) {
      element.style.removeProperty("width");
      element.style.removeProperty("transform");
      element.removeAttribute("data-revealing");
    }
    return;
  }
  arrangeItems();
  if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
}

function setHoveredItem(item) {
  if (item === hoveredItem) return;
  hoveredItem?.element.removeAttribute("data-hovered");
  hoveredItem = item;
  hoverStart = item?.element.getBoundingClientRect() ?? null;
  hoveredItem?.element.setAttribute("data-hovered", "");
  if (reducedMotion.matches && activeGallery && !stackedLayout.matches) placeItems();
}

function containsPoint(rect, x, y) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function containsPointer(rect, event) {
  return rect && containsPoint(rect, event.clientX, event.clientY);
}

function loadYouTubeApi() {
  if (!youtubeApi) {
    youtubeApi = new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.addEventListener("error", reject, { once: true });
      document.head.append(script);
    });
  }
  return youtubeApi;
}

function mountVideo(tile, container, onFailure) {
  const url = new URL(`https://www.youtube.com/embed/${tile.dataset.videoId}`);
  url.searchParams.set("enablejsapi", "1");
  url.searchParams.set("origin", window.location.origin);
  url.searchParams.set("autoplay", "1");
  url.searchParams.set("mute", "0");
  url.searchParams.set("controls", "0");
  url.searchParams.set("cc_lang_pref", "en");
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("rel", "0");

  const iframe = document.createElement("iframe");
  iframe.title = tile.querySelector("img").alt;
  iframe.referrerPolicy = "strict-origin-when-cross-origin";
  iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  iframe.allowFullscreen = true;
  iframe.src = url.href;
  container.append(iframe);

  let player;
  function stop() {
    if (player) player.destroy();
    iframe.remove();
  }
  function handleError() {
    if (!iframe.isConnected) return;
    stop();
    onFailure();
  }

  loadYouTubeApi().then(YT => {
    if (!iframe.isConnected) return;
    player = new YT.Player(iframe, {
      events: {
        onReady: ({ target }) => {
          target.unMute();
          target.playVideo();
        },
        onApiChange: ({ target }) => {
          if (target.getOptions().includes("captions")) {
            target.unloadModule?.("captions");
          }
        },
        onError: handleError,
      },
    });
  }).catch(() => {
    // The direct iframe and YouTube link still work if the API script is unavailable.
  });

  return stop;
}

function setupStickerCursor() {
  if (!supportsStickerCursor) return;

  const stickers = Array.from(stickerCursor.children);
  for (let i = stickers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [stickers[i], stickers[j]] = [stickers[j], stickers[i]];
  }

  // Clicks start at the beginning of the shuffled loop.
  let index = stickers.length - 1;
  stickers[index].hidden = false;

  function hideSticker() {
    if (stickerCursor.matches(":popover-open")) stickerCursor.hidePopover();
  }

  function moveSticker(event) {
    const sticker = stickers[index];
    if (event.pointerType !== "mouse" || event.target instanceof HTMLIFrameElement || !sticker.naturalWidth) {
      hideSticker();
      return;
    }

    stickerCursor.style.translate = `${event.clientX}px ${event.clientY}px`;
    if (!stickerCursor.matches(":popover-open")) stickerCursor.showPopover();
  }

  navigation.addEventListener("click", event => {
    if (!event.target.closest(".gallery-toggle")) return;

    stickers[index].hidden = true;
    index = (index + 1) % stickers.length;
    stickers[index].hidden = false;
    if (!stickers[index].naturalWidth) hideSticker();
  });

  document.addEventListener("pointermove", moveSticker, { passive: true });
  document.addEventListener("pointerdown", moveSticker, { passive: true });
  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget || event.relatedTarget instanceof HTMLIFrameElement) hideSticker();
  });
  window.addEventListener("blur", hideSticker);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hideSticker();
  });
}

function showViewer(dialog) {
  const stickerVisible = supportsStickerCursor && stickerCursor.matches(":popover-open");
  if (stickerVisible) stickerCursor.hidePopover();
  dialog.showModal();
  if (stickerVisible) stickerCursor.showPopover();
}

setupStickerCursor();

function showGallery(gallery) {
  setHoveredItem(null);
  focusedItem = null;
  if (activeGallery) {
    if (activeGallery.section === music) {
      musicAudio.pause();
      selectedTrack?.setAttribute("aria-pressed", "false");
      musicStatus.textContent = "";
    }
    activeGallery.section.hidden = true;
    activeGallery.toggle.setAttribute("aria-expanded", "false");
    for (const item of activeGallery.items) {
      item.revealLead = 0;
      item.reveal = 0;
      item.element.removeAttribute("data-revealing");
    }
  }
  activeGallery = gallery;
  if (gallery) {
    gallery.section.hidden = false;
    gallery.toggle.setAttribute("aria-expanded", "true");
  }
  landing.classList.toggle("gallery-open", Boolean(gallery));
  cursor = { x: 0, y: 0 };
  updateMotion();
  sizeMusicCaption();
}

for (const gallery of galleries) {
  gallery.toggle.addEventListener("click", () => showGallery(activeGallery === gallery ? null : gallery));

  gallery.section.addEventListener("focusin", event => {
    const item = event.target.closest(".floating-item");
    focusedItem = event.target.matches(":focus-visible")
      ? gallery.items.find(candidate => candidate.element === item) ?? null
      : null;
    if (reducedMotion.matches && activeGallery && !stackedLayout.matches) placeItems();
  });

  gallery.section.addEventListener("focusout", () => {
    focusedItem = null;
    if (reducedMotion.matches && activeGallery && !stackedLayout.matches) placeItems();
  });
}

landing.addEventListener("pointermove", event => {
  if (!activeGallery?.items.length || stackedLayout.matches || event.pointerType === "touch") return;

  // Moving an item away from the cursor must not end the original hover.
  if (!containsPointer(hoverStart, event)
      && !containsPointer(hoveredItem?.element.getBoundingClientRect(), event)) {
    const element = event.target.closest(".floating-item");
    setHoveredItem(activeGallery.items.find(item => item.element === element) ?? null);
  }

  if (reducedMotion.matches) return;
  cursor.x = (event.clientX / innerWidth) * 2 - 1;
  cursor.y = (event.clientY / innerHeight) * 2 - 1;
});
landing.addEventListener("pointerleave", () => {
  setHoveredItem(null);
  cursor = { x: 0, y: 0 };
});

events.addEventListener("click", event => {
  const poster = event.target.closest("button.event-poster");
  if (!poster) return;

  const image = poster.querySelector("img");
  enlargedPoster.src = image.currentSrc || image.src;
  enlargedPoster.alt = image.alt;
  setHoveredItem(null);
  showViewer(posterViewer);
});

posterViewer.addEventListener("click", () => posterViewer.close());

videos.addEventListener("click", event => {
  const tile = event.target.closest(".video-tile");
  if (!tile) return;

  setHoveredItem(null);
  const image = tile.querySelector("img");
  videoCover.src = image.currentSrc || image.src;
  videoStatus.hidden = true;
  watchLink.href = `https://www.youtube.com/watch?v=${tile.dataset.videoId}`;
  showViewer(videoViewer);
  stopViewer = mountVideo(tile, videoPlayer, () => {
    stopViewer = null;
    videoStatus.hidden = false;
  });
});

videoViewer.addEventListener("click", event => {
  if (event.target === videoViewer) videoViewer.close();
});
videoViewer.addEventListener("close", () => {
  stopViewer?.();
  stopViewer = null;
});

function sizeMusicCaption() {
  if (music.hidden || !captionMeasure) return;

  trackLabel.style.removeProperty("font-size");
  const width = trackLabel.clientWidth - 1;
  const { fontSize, fontWeight, fontFamily } = getComputedStyle(trackLabel);
  captionMeasure.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  // Use the longest rendered title to set one size for every track at this width.
  const longest = Math.max(...trackNames.map(name => captionMeasure.measureText(name).width));
  if (width > 0 && longest > width) {
    trackLabel.style.fontSize = `${Number.parseFloat(fontSize) * width / longest}px`;
  }
}

music.addEventListener("click", async event => {
  const tile = event.target.closest(".music-tile");
  if (!tile) return;

  musicStatus.textContent = "";
  if (selectedTrack !== tile) {
    musicAudio.pause();
    if (musicAudio.hasAttribute("src")) {
      musicAudio.removeAttribute("src");
      musicAudio.load();
    }
    selectedTrack?.setAttribute("aria-pressed", "false");
    selectedTrack = tile;
    selectedTrack.append(musicIndicator);
    trackLabel.textContent = tile.getAttribute("aria-label");
    if (reducedMotion.matches && !stackedLayout.matches) placeItems();
  }

  // Add data-audio to a tile when its audio file is available.
  const source = tile.dataset.audio;
  if (!source) {
    musicStatus.textContent = "Audio coming soon.";
    return;
  }
  if (!musicAudio.paused) {
    musicAudio.pause();
    return;
  }

  if (!musicAudio.hasAttribute("src")) musicAudio.src = source;
  try {
    await musicAudio.play();
  } catch (error) {
    if (error.name !== "AbortError" && selectedTrack === tile && activeGallery?.section === music) {
      musicStatus.textContent = "This track is unavailable right now.";
    }
  }
});

for (const event of ["playing", "pause", "ended", "error"]) {
  musicAudio.addEventListener(event, () => {
    if (!selectedTrack?.dataset.audio) return;
    const playing = !musicAudio.paused && !musicAudio.ended && !musicAudio.error;
    selectedTrack.setAttribute("aria-pressed", String(playing));
  });
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && activeGallery && !posterViewer.open && !videoViewer.open) {
    const { toggle } = activeGallery;
    showGallery(null);
    toggle.focus();
  }
});

const resize = new ResizeObserver(() => {
  if (activeGallery?.items.length && !stackedLayout.matches) arrangeItems();
  sizeMusicCaption();
});
resize.observe(landing);
resize.observe(brand);
document.fonts.ready.then(sizeMusicCaption);
reducedMotion.addEventListener("change", updateMotion);
stackedLayout.addEventListener("change", updateMotion);

const initialGallery = galleries.find(({ section }) => window.location.hash === "#" + section.id);
if (initialGallery) showGallery(initialGallery);
