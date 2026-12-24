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

// The desktop composition uses the coordinates in the 1680 × 1050 Figma frame.
const stageWidth = 1680;
const stageHeight = 1050;

// Frame most of the Music collage while leaving the outer covers over the edge.
const musicFrameWidth = 1720;
const musicFrameHeight = 1110;
const musicOverhang = 60;

const galleries = [events, videos, music, merch].map(section => ({
  section,
  stage: section.querySelector(".gallery-stage"),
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
let stageOffset = { x: 0, y: 0 };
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
    const { element, index, x, y, width } = item;
    const phase = index * 1.71;
    const drift = moving ? 3 : 0;
    const baseLeft = item.layout?.x ?? (stageOffset.x + x * scale);
    const baseTop = item.layout?.y ?? (stageOffset.y + y * scale);
    const left = baseLeft + (follow.x * 8 + Math.sin(time / 1900 + phase) * drift) * scale;
    const top = baseTop + (follow.y * 5 + Math.cos(time / 2200 + phase) * drift) * scale;

    const target = item === activeItem || element === selectedTrack ? 1 : 0;
    // Keep the Figma positions at rest. Hover brings clipped edges into view.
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

function keepMusicCoversClear(gallery, scene) {
  const labels = new Map(Array.from(navigation.querySelectorAll("button"), button => [
    button.getAttribute("aria-controls"),
    button.querySelector("text").getBoundingClientRect(),
  ]));
  const gap = Math.max(4, 12 * scale);
  const height = gallery.cardHeight * scale;
  const overhang = musicOverhang * scale;
  for (const item of gallery.items) {
    if (!item.element.dataset.clearLabel) continue;

    const [label, side] = item.element.dataset.clearLabel.split(" ");
    const bounds = labels.get(label);
    const width = item.width * scale;
    let x = stageOffset.x + item.x * scale;
    let y = stageOffset.y + item.y * scale;
    // Keep an inner edge clear without repacking the rest of the collage.
    if (side === "above") y = Math.min(y, bounds.top - scene.top - height - gap);
    if (side === "below") y = Math.max(y, bounds.bottom - scene.top + gap);
    if (side === "left") x = Math.min(x, bounds.left - scene.left - width - gap);
    if (side === "right") x = Math.max(x, bounds.right - scene.left + gap);
    item.layout = {
      x: clamp(x, -overhang, scene.width - width + overhang),
      y: clamp(y, -overhang, scene.height - height + overhang),
    };
  }
}

function arrangeItems() {
  const scene = activeGallery.stage.getBoundingClientRect();
  const logo = brand.getBoundingClientRect();
  const wordmarkScale = logo.width / 800;
  availableWidth = scene.width;
  scale = wordmarkScale;
  stageOffset = {
    x: (scene.width - stageWidth * scale) / 2,
    y: logo.top - scene.top + (logo.height - stageHeight * scale) / 2,
  };
  if (activeGallery.section === music) {
    scale = Math.min(wordmarkScale, scene.width / musicFrameWidth, scene.height / musicFrameHeight);
    stageOffset = {
      x: (scene.width - stageWidth * scale) / 2,
      y: (scene.height - stageHeight * scale) / 2,
    };
    music.style.setProperty("--music-cover-height", `${activeGallery.cardHeight * scale}px`);
    keepMusicCoversClear(activeGallery, scene);
  }
  for (const { element, width } of activeGallery.items) {
    element.style.width = `${width * scale}px`;
  }
  if (activeGallery.section === merch) {
    for (const item of activeGallery.items) item.height = item.element.offsetHeight / scale;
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
  if (activeGallery?.section === music && !stackedLayout.matches) arrangeItems();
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
    for (const attribute of ["class", "style", "data-event-date", "data-admin-content", "data-hovered", "data-revealing"]) {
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
      tile.append(createMediaImage(`https://i.ytimg.com/vi/${entry.videoId}/mqdefault.jpg`, "Play YouTube video", 320, 180));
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
  tile.append(createMediaImage(catalogMediaUrl(entry.mediaPath), "", entry.width, entry.height), description);
  return tile;
}

// The first five uploads in each gallery follow the approved placements in order.
const approvedPositions = {
  events: [[1400, 170], [60, 585], [470, 848], [277, 622], [225, 855]],
  video: [[1192, 215], [918, -22], [36, 750], [575, 845], [1196, 398]],
  music: [[130, 24], [37, 275], [171, 826], [400, -28], [1456, 847]],
  merch: [[18, -87], [42, 646], [660, 820], [1210, 55], [1272, 539]],
};

// Keep the original placement rule for earlier uploads and later additions.
const additionalPositions = {
  events: [[1450, 94], [35, 665], [1290, 675], [250, 560], [1020, 855], [1530, 332], [440, 780], [95, 335]],
  video: [[135, 340], [92, 750], [295, 64], [1065, 720], [265, 850], [1300, 460]],
  music: [[245, 135], [1455, 195], [1300, 790], [455, 820], [820, 875], [960, 42], [1440, 610]],
  merch: [[1215, 618], [1420, 320], [930, 790], [400, 780], [78, 445], [1180, 120]],
};

function addGalleryEntry(entry) {
  if (!Object.hasOwn(additionalPositions, entry.section)) return;
  const { section, stage, items, cardHeight } = galleries.find(({ section }) =>
    section.id === (entry.section === "video" ? "videos" : entry.section));
  const width = { video: 473, music: 220 }[entry.section] ?? Number(section.dataset.cardWidth);
  const height = entry.section === "events" ? width * entry.height / entry.width : cardHeight;
  const approved = approvedPositions[entry.section][entry.placementSlot];
  const positions = approved ? [approved] : additionalPositions[entry.section];
  let [x, y] = positions[0];
  let smallestOverlap = Infinity;
  for (const [left, top] of positions) {
    const overlap = items.reduce((area, item) => area +
      Math.max(0, Math.min(left + width, item.x + item.width) - Math.max(left, item.x)) *
      Math.max(0, Math.min(top + height, item.y + (item.height ?? cardHeight)) - Math.max(top, item.y)), 0);
    if (overlap < smallestOverlap) {
      smallestOverlap = overlap;
      [x, y] = [left, top];
    }
  }
  const element = galleryEntryTile(entry);
  element.dataset.adminContent = entry.id;
  if (entry.section === "events") element.style.setProperty("--upload-aspect", `${entry.width} / ${entry.height}`);
  items.push({ element, index: items.length, x, y, width, height, revealLead: 0, reveal: 0 });
  stage.append(element);
}

function removeBuiltInItems(ids) {
  const removed = new Set(ids);
  for (const gallery of galleries) {
    gallery.items = gallery.items.filter(item => {
      if (!removed.has(item.builtInId)) return true;
      if (hoveredItem === item) setHoveredItem(null);
      if (focusedItem === item) focusedItem = null;
      if (selectedTrack === item.element) {
        musicAudio.pause();
        musicAudio.removeAttribute("src");
        musicAudio.load();
        selectedTrack = null;
        trackLabel.textContent = "";
      }
      item.element.remove();
      return false;
    });
  }
}

fetch("/gallery-content?include=removed", { cache: "no-store" }).then(async response => {
  if (!response.ok) return;
  const result = await response.json();
  const { entries, removedBuiltInIds } = Array.isArray(result)
    ? { entries: result, removedBuiltInIds: [] }
    : result;
  removeBuiltInItems(removedBuiltInIds);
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
