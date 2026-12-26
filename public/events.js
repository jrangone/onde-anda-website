import { desktopUploadPosition, placementFor, reviewedSlotIndex } from "./gallery-placement.mjs?v=reviewed-slots-1";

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
const ticketDateFormatter = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London" });

const galleries = [events, videos, music, merch].map(section => ({
  section,
  stage: section.querySelector(".gallery-stage"),
  lastHoveredItem: null,
  cardHeight: Number.parseFloat(section.style.getPropertyValue("--card-height")),
  toggle: navigation.querySelector(`[aria-controls="${section.id}"]`),
  items: Array.from(section.querySelectorAll("[data-figma]"), (element, index) => {
    const [x, y, width = Number(section.dataset.cardWidth)] = element.dataset.figma.split(" ").map(Number);
    const builtInId = element.querySelector("img")?.getAttribute("src")?.split(/[?#]/, 1)[0];
    return { element, builtInId, index, x, y, width, revealLead: 0, reveal: 0 };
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

function placeItems(time = 0, moving = false, revealEase = 1, leadEase = revealEase) {
  const activeItem = hoveredItem || focusedItem;
  const { section, stage, cardHeight, items } = activeGallery;
  if (!items.length) return;
  const stageBounds = activeItem || (section === music && selectedTrack) || items.some(item => item.reveal > 0)
    ? stage.getBoundingClientRect()
    : null;
  const frameTop = stageBounds ? Math.max(0, -stageBounds.top) : 0;
  const frameBottom = stageBounds ? Math.min(stageBounds.height, innerHeight - stageBounds.top) : 0;
  for (const item of items) {
    const { element, index, width } = item;
    const phase = index * 1.71;
    const drift = moving ? 3 : 0;
    const baseLeft = item.layout.x;
    const baseTop = item.layout.y;
    const left = baseLeft + (follow.x * 8 + Math.sin(time / 1900 + phase) * drift) * scale;
    const top = baseTop + (follow.y * 5 + Math.cos(time / 2200 + phase) * drift) * scale;

    const target = item === activeItem || element === selectedTrack ? 1 : 0;
    // Hover brings clipped edges into view.
    item.revealLead += (target - item.revealLead) * leadEase;
    item.reveal += (item.revealLead - item.reveal) * revealEase;
    if (target === 0 && item.reveal < 0.001) item.reveal = 0;
    const revealedLeft = clamp(left, 0, availableWidth - width * scale);
    const shownLeft = left + (revealedLeft - left) * item.reveal;
    let revealedTop = Math.max(top, 0);
    if (stageBounds && item.reveal > 0) {
      revealedTop = clamp(top, frameTop, Math.max(frameTop, frameBottom - (item.height ?? cardHeight) * scale));
    }
    const shownTop = top + (revealedTop - top) * item.reveal;
    element.toggleAttribute("data-revealing", item.reveal > 0 && (shownLeft !== left || shownTop !== top));
    element.style.transform = `translate(${shownLeft}px, ${shownTop}px)`;
  }
}

function arrangeItems() {
  const { section, stage, items: galleryItems, cardHeight } = activeGallery;
  const items = galleryItems.filter(item => item.builtInId);
  const scene = stage.getBoundingClientRect();
  const logo = brand.getBoundingClientRect();
  availableWidth = scene.width;
  scale = logo.width / 800;

  // Reserve the wordmark and all four arcs, including room for pointer drift.
  const gap = 38 * scale;
  const half = logo.width * 0.4 + gap;
  const side = scene.width / 2 - half;
  const band = scene.height / 2 - half;
  const width = items[0].width * scale;
  for (const item of galleryItems) item.element.style.width = `${item.width * scale}px`;

  // Use the original artwork order around the centre, independent of stacking order.
  const angle = item => Math.atan2(item.y + cardHeight / 2 - 525, item.x + item.width / 2 - 840);
  const ordered = [...items].sort((a, b) => angle(a) - angle(b));
  const sideCount = Math.max(1, Math.round(items.length / 2 - 2 * half / width - 1));
  const topCount = Math.ceil((items.length - 2 * sideCount) / 2);
  const leftStart = Math.ceil(sideCount / 2);
  const ring = ordered.slice(-leftStart).concat(ordered.slice(0, -leftStart));

  function placeSide(cards, right) {
    const columns = cards.length >= 6 && side > 1.4 * width ? 2 : 1;

    cards.forEach((item, i) => {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const w = item.width * scale;
      const h = item.element.offsetHeight;
      const rows = Math.ceil((cards.length - col) / columns);
      const offset = columns === 1 ? (side - w) / 2 : col * (side - w);
      const inset = Math.max(0, offset + Math.sin(i * 4) * 0.06 * w);
      const margin = col ? Math.min(band * 0.78, h * 0.55) : 0;
      const step = (scene.height - 2 * margin - h) / Math.max(1, rows - 1);
      const y = rows === 1 ? (scene.height - h) / 2 : margin + row * step;
      item.height = h / scale;
      item.layout = { x: right ? scene.width - w - inset : inset, y };
    });
  }

  function placeBand(cards, bottom) {
    cards.forEach((item, i) => {
      const w = item.width * scale;
      const h = item.element.offsetHeight;
      item.height = h / scale;
      const step = Math.min(w, 2 * half / Math.max(1, cards.length - 1));
      const x = (scene.width - w) / 2 + (i - (cards.length - 1) / 2) * step;
      const inset = Math.min((band - h) / 2, band - h) - (i % 2) * 22 * scale;
      item.layout = { x, y: bottom ? scene.height - h - inset : inset };
    });
  }

  placeSide(ring.splice(0, sideCount).reverse(), false);
  placeBand(ring.splice(0, topCount), false);
  placeSide(ring.splice(0, sideCount), true);
  placeBand(ring.reverse(), true);

  // Keep the staggered video bands, with most of each thumbnail visible at rest.
  if (section === videos) {
    for (const item of items) {
      const height = item.height * scale;
      const crop = height * 0.12;
      item.layout.y = clamp(item.layout.y, -crop, scene.height - height + crop);
    }
  }
  for (const item of galleryItems) {
    if (!item.catalogSection) continue;
    const width = item.width * scale;
    const height = item.element.offsetHeight;
    item.height = height / scale;
    const vacant = items.find(original => original.removed && original.x === item.x && original.y === item.y);
    item.layout = vacant?.layout ?? desktopUploadPosition(item.catalogSection, item.x, item.y, { width, height }, scene);
  }
  placeItems();
}

function animate(time) {
  const elapsed = previousTime ? Math.min(time - previousTime, 50) : 16;
  previousTime = time;
  const ease = 1 - Math.exp(-elapsed / 440);
  follow.x += (cursor.x - follow.x) * ease;
  follow.y += (cursor.y - follow.y) * ease;
  if (activeGallery.section === music) {
    placeItems(time, true, 1 - Math.exp(-elapsed / 85), 1 - Math.exp(-elapsed / 40));
  } else {
    placeItems(time, true, 1 - Math.exp(-elapsed / 215));
  }
  frame = requestAnimationFrame(animate);
}

function updateMotion() {
  cancelAnimationFrame(frame);
  previousTime = 0;
  follow = { x: 0, y: 0 };
  if (!activeGallery?.items.length) return;
  if (stackedLayout.matches) {
    compressLogo();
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
  if (item && (activeGallery.section === events || activeGallery.section === videos)) {
    activeGallery.lastHoveredItem?.element.removeAttribute("data-last-hovered");
    activeGallery.lastHoveredItem = item;
    item.element.setAttribute("data-last-hovered", "");
  }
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
  if (tile.dataset.videoSource) {
    const video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.src = tile.dataset.videoSource;
    function stop() {
      video.pause();
      video.remove();
      video.removeAttribute("src");
      video.load();
    }
    video.addEventListener("error", () => {
      if (!video.isConnected) return;
      stop();
      onFailure();
    });
    container.append(video);
    video.play().catch(() => {
      // The controls let the visitor start playback if the browser blocks it.
    });
    return stop;
  }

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

let homeScroll;

function returnHome() {
  if (!activeGallery) return;
  if (scrollY <= 0 || reducedMotion.matches) {
    showGallery(null);
    return;
  }

  // Keep the gallery mounted until the logo has expanded at the top.
  homeScroll?.abort();
  const controller = new AbortController();
  homeScroll = controller;
  const options = { passive: true, signal: controller.signal };
  for (const event of ["pointerdown", "wheel", "keydown"]) {
    window.addEventListener(event, () => controller.abort(), options);
  }
  window.addEventListener("scroll", () => {
    if (scrollY <= 0) showGallery(null);
  }, options);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelector(".logo-home").addEventListener("click", returnHome);

function showGallery(gallery) {
  homeScroll?.abort();
  const change = () => setGallery(gallery);
  if (!stackedLayout.matches || reducedMotion.matches || !document.startViewTransition) {
    change();
    return;
  }
  // Snapshot before hiding the outgoing gallery and resetting the scroll
  // position, so both the header and artwork can move from their visible state.
  document.startViewTransition(change);
}

function setGallery(gallery) {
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
    if (gallery.section === events) expireTicketLinks();
  }
  if (stackedLayout.matches && !gallery && galleries.some(item => location.hash === "#" + item.section.id)) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  landing.classList.toggle("gallery-open", Boolean(gallery));
  cursor = { x: 0, y: 0 };
  if (stackedLayout.matches) {
    window.scrollTo(0, 0);
    if (!gallery) brand.classList.remove("compact");
  }
  updateMotion();
  sizeMusicCaption();
}

for (const gallery of galleries) {
  gallery.toggle.addEventListener("click", () => {
    if (stackedLayout.matches && activeGallery === gallery) returnHome();
    else showGallery(activeGallery === gallery ? null : gallery);
  });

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

  const element = event.target.closest(".floating-item");
  // Keep the hover when a cover slides away from the pointer. A newly
  // pointed-at Music cover can take over even inside the old footprint.
  if ((activeGallery.section === music && element && element !== hoveredItem?.element)
      || (!containsPointer(hoverStart, event)
        && !containsPointer(hoveredItem?.element.getBoundingClientRect(), event))) {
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
  let poster = event.target.closest(".event-poster");
  if (!poster) return;
  if (poster.matches("a")) {
    const button = expireTicketLinks(poster);
    if (!button) return;
    event.preventDefault();
    poster = button;
  }

  const image = poster.querySelector("img");
  enlargedPoster.src = image.currentSrc || image.src;
  enlargedPoster.alt = image.alt;
  setHoveredItem(null);
  showViewer(posterViewer);
});

posterViewer.addEventListener("click", () => posterViewer.close());

videos.addEventListener("click", event => {
  const tile = event.target.closest(".video-tile:is([data-video-id], [data-video-source])");
  if (!tile) return;

  setHoveredItem(null);
  const image = tile.querySelector("img");
  if (image) videoCover.src = image.currentSrc || image.src;
  else videoCover.removeAttribute("src");
  videoCover.hidden = !image;
  videoStatus.hidden = true;
  watchLink.href = tile.dataset.videoSource || `https://www.youtube.com/watch?v=${tile.dataset.videoId}`;
  watchLink.textContent = tile.dataset.videoSource ? "Open video" : "Watch on YouTube";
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
  const longest = Math.max(...Array.from(music.querySelectorAll(".music-tile"), tile =>
    captionMeasure.measureText(tile.getAttribute("aria-label")).width));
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

// Match the gallery scroll one-for-one until the mark reaches its minimum height.
function compressLogo() {
  if (!stackedLayout.matches || !activeGallery) return;
  const start = brand.offsetTop + brand.offsetWidth * (1 - 0.78625) / 2;
  const height = brand.offsetWidth * 0.78625;
  const top = Math.max(48, start - scrollY);
  // The stacked lettering needs enough height for both lines at rest.
  const minimum = Math.min(86, Math.max(64, innerWidth * 0.19));
  const compression = clamp((scrollY - start + 48) / (height - minimum), 0, 1);
  brand.classList.toggle("compact", compression > 0.3);
  brand.style.setProperty("--compression", compression);
  brand.style.setProperty("--logo-top", `${top}px`);
  brand.style.setProperty("--logo-height", `${Math.max(minimum, start + height - scrollY - top)}px`);
}

window.addEventListener("scroll", compressLogo, { passive: true });
const resize = new ResizeObserver(() => {
  compressLogo();
  if (activeGallery?.items.length && !stackedLayout.matches) arrangeItems();
  sizeMusicCaption();
});
resize.observe(landing);
resize.observe(brand);
document.fonts.ready.then(() => {
  if (activeGallery?.items.length && !stackedLayout.matches) arrangeItems();
  sizeMusicCaption();
});
reducedMotion.addEventListener("change", updateMotion);
stackedLayout.addEventListener("change", updateMotion);

function expireTicketLinks(onlyPoster) {
  const today = ticketDateFormatter.format(new Date());
  const eventGallery = galleries.find(gallery => gallery.section === events);
  let replacement;
  for (const item of eventGallery.items) {
    const { element } = item;
    if ((onlyPoster && element !== onlyPoster) || !element.matches("a[data-event-date]")
        || element.dataset.eventDate >= today) continue;

    replacement = document.createElement("button");
    replacement.type = "button";
    replacement.setAttribute("aria-haspopup", "dialog");
    for (const attribute of ["class", "style", "data-event-date", "data-admin-content", "data-gallery-removed", "inert", "data-hovered", "data-last-hovered", "data-revealing"]) {
      if (element.hasAttribute(attribute)) replacement.setAttribute(attribute, element.getAttribute(attribute));
    }
    replacement.append(element.querySelector("img"));
    const hadFocus = element === document.activeElement;
    element.replaceWith(replacement);
    item.element = replacement;
    if (hadFocus) replacement.focus({ preventScroll: true });
  }
  return replacement;
}

function createMediaImage(src, alt, width, height) {
  const image = new Image(width, height);
  image.src = src;
  image.alt = alt;
  image.loading = "lazy";
  image.decoding = "async";
  return image;
}

function createYouTubeThumbnail(videoId) {
  const sizes = ["maxresdefault", "sddefault", "hqdefault", "mqdefault"];
  const source = size => `https://i.ytimg.com/vi/${videoId}/${size}.jpg`;
  let index = 0;
  const image = createMediaImage(source(sizes[index]), "Play YouTube video", 320, 180);
  function useNextSize() {
    if (index + 1 < sizes.length) image.src = source(sizes[++index]);
  }
  image.addEventListener("error", useNextSize);
  image.addEventListener("load", () => {
    // Unavailable sizes can return YouTube's small placeholder image.
    if (image.naturalWidth <= 120) useNextSize();
  });
  return image;
}

function catalogMediaUrl(path) {
  return "/gallery-content?media=" + encodeURIComponent(path);
}

function galleryEntryTile(entry) {
  const opensVideo = entry.section === "video" && (entry.videoId || entry.directVideo);
  const link = entry.ticketUrl || entry.storeUrl || (entry.section === "video" && !opensVideo ? entry.videoUrl : "");
  const tile = document.createElement(link ? "a" : "button");
  if (link) {
    tile.href = link;
    if (entry.section !== "events") {
      tile.target = "_blank";
      tile.rel = "noopener";
    }
  } else {
    tile.type = "button";
  }

  if (entry.section === "events") {
    const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(new Date(entry.date));
    tile.className = "floating-item event-poster";
    tile.dataset.eventDate = entry.date;
    tile.append(createMediaImage(catalogMediaUrl(entry.mediaPath), `ONDE ANDA poster for ${date}`, entry.width, entry.height));
    if (link) {
      tile.setAttribute("aria-label", `Tickets for ${date}`);
      const badge = document.createElement("span");
      badge.className = "ticket-label";
      badge.textContent = "Tickets";
      tile.append(badge);
    } else {
      tile.setAttribute("aria-haspopup", "dialog");
    }
    return tile;
  }
  if (entry.section === "video") {
    const card = document.createElement("div");
    card.className = "floating-item video-card";
    tile.className = "video-tile";
    if (opensVideo) tile.setAttribute("aria-haspopup", "dialog");
    if (entry.videoId) tile.dataset.videoId = entry.videoId;
    if (entry.directVideo) tile.dataset.videoSource = entry.videoUrl;
    if (entry.thumbnailPath) {
      tile.append(createMediaImage(catalogMediaUrl(entry.thumbnailPath), "Play video", entry.width, entry.height));
    } else if (entry.videoId) {
      tile.append(createYouTubeThumbnail(entry.videoId));
    } else if (entry.directVideo) {
      const preview = document.createElement("video");
      preview.preload = "metadata";
      preview.muted = true;
      preview.playsInline = true;
      preview.setAttribute("aria-hidden", "true");
      const url = new URL(entry.videoUrl);
      if (entry.thumbnailTime !== undefined) url.hash = `t=${entry.thumbnailTime}`;
      preview.src = url.href;
      preview.addEventListener("error", () => {
        tile.classList.add("text-tile");
        tile.textContent = "Play video";
      }, { once: true });
      tile.setAttribute("aria-label", "Play video");
      tile.append(preview);
    } else {
      tile.classList.add("text-tile");
      tile.textContent = "Watch on " + new URL(entry.videoUrl).hostname.replace(/^www\./, "");
    }
    card.append(tile);
    return card;
  }
  if (entry.section === "music") {
    const caption = `${entry.title} - ${entry.artist}`;
    tile.className = "floating-item music-tile";
    tile.dataset.audio = catalogMediaUrl(entry.mediaPath);
    tile.setAttribute("aria-pressed", "false");
    tile.setAttribute("aria-label", caption);
    if (entry.coverPath) {
      tile.append(createMediaImage(catalogMediaUrl(entry.coverPath), "", entry.width, entry.height));
    } else {
      tile.classList.add("text-tile");
      const title = document.createElement("span");
      title.textContent = entry.title;
      const artist = document.createElement("span");
      artist.textContent = entry.artist;
      tile.append(title, artist);
    }
    return tile;
  }

  tile.className = "floating-item merch-item";
  const description = document.createElement("span");
  description.textContent = entry.description || "View merchandise in the web store";
  const image = createMediaImage(catalogMediaUrl(entry.mediaPath), "", entry.width, entry.height);
  if (entry.cutout) image.classList.add("merch-cutout");
  tile.append(image, description);
  return tile;
}

function addGalleryEntry(entry) {
  const gallery = galleries.find(({ section }) =>
    section.id === (entry.section === "video" ? "videos" : entry.section));
  if (!gallery) return;
  const { section, stage, items, cardHeight } = gallery;
  const width = { video: 473, music: 220 }[entry.section] ?? Number(section.dataset.cardWidth);
  const height = entry.section === "events" ? width * entry.height / entry.width : cardHeight;
  const [x, y] = placementFor(entry, { width, height },
    items.filter(item => !item.removed).map(item => ({ ...item, height: item.height ?? cardHeight })));
  const element = galleryEntryTile(entry);
  element.dataset.adminContent = entry.id;
  if (entry.section === "events") element.style.setProperty("--upload-aspect", `${entry.width} / ${entry.height}`);
  const vacant = items.find(item => item.removed && item.x === x && item.y === y);
  const slot = reviewedSlotIndex(entry.section, x, y);
  const catalogOrder = vacant ? -1 : slot === -1 ? Infinity : slot;
  const following = items.filter(item => item.catalogOrder > catalogOrder)
    .sort((a, b) => a.catalogOrder - b.catalogOrder)[0];
  items.push({ element, index: vacant?.index ?? items.length, x, y, width, height,
    catalogSection: entry.section, catalogOrder, revealLead: 0, reveal: 0 });
  if (vacant) vacant.element.after(element);
  else stage.insertBefore(element, following?.element ?? null);
}

function hideRemovedBuiltInItems(ids) {
  const removed = new Set(ids);
  for (const gallery of galleries) {
    for (const item of gallery.items) {
      if (!removed.has(item.builtInId)) continue;
      if (hoveredItem === item) setHoveredItem(null);
      if (focusedItem === item) focusedItem = null;
      if (gallery.lastHoveredItem === item) gallery.lastHoveredItem = null;
      if (selectedTrack === item.element) {
        musicAudio.pause();
        musicAudio.removeAttribute("src");
        musicAudio.load();
        selectedTrack = null;
        trackLabel.textContent = "";
      }
      // Keep the desktop coordinates available for the upload that reuses this spot.
      item.removed = true;
      item.element.toggleAttribute("data-gallery-removed", true);
      item.element.inert = true;
    }
  }
}

fetch("/gallery-content?include=removed", { cache: "no-store" }).then(async response => {
  if (!response.ok) return;
  const result = await response.json();
  const { entries, removedBuiltInIds } = Array.isArray(result)
    ? { entries: result, removedBuiltInIds: [] }
    : result;
  hideRemovedBuiltInItems(removedBuiltInIds);
  for (const entry of entries) addGalleryEntry(entry);
  expireTicketLinks();
  if (entries.length || removedBuiltInIds.length) {
    updateMotion();
    sizeMusicCaption();
  }
}).catch(() => {
  // The original collage also runs as a standalone static site.
}).finally(() => {
  const initialGallery = galleries.find(({ section }) => window.location.hash === "#" + section.id);
  if (!activeGallery && initialGallery) setGallery(initialGallery);
});

setInterval(() => {
  if (!events.hidden) expireTicketLinks();
}, 60_000);
