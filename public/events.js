const landing = document.querySelector(".landing");
const navigation = document.querySelector(".site-nav");
const events = document.querySelector("#events");
const videos = document.querySelector("#videos");
const music = document.querySelector("#music");
const musicAudio = music.querySelector("audio");
const musicStatus = music.querySelector(".music-status");
const trackLabel = music.querySelector(".music-caption");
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
const previewCard = videos.querySelector("[data-preview]");
const stackedLayout = window.matchMedia("(max-width: 699px), (hover: none) and (pointer: coarse)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Collage positions use the 1680 × 1050 Figma frame.
const galleries = [
  { section: events, height: 340, aspectRatio: 4 / 5 },
  { section: videos, height: 266, aspectRatio: 16 / 9 },
  { section: music, height: 220, aspectRatio: 1 },
].map(gallery => ({
  ...gallery,
  toggle: navigation.querySelector(`[aria-controls="${gallery.section.id}"]`),
  items: Array.from(gallery.section.querySelectorAll(".floating-item"), (element, index) => {
    const [x, y, zone] = element.dataset.desktop.split(" ");
    return {
      element,
      index,
      desktop: { x: Number(x), y: Number(y), zone },
      position: null,
      revealLead: 0,
      reveal: 0,
    };
  }),
}));

let activeGallery = null;
let selectedTrack = null;
let stopPreview = null;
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
let bounds;

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function revealPosition(left, top, width, height, zone) {
  const leftEdge = zone === "right" ? bounds.right : 0;
  const rightEdge = zone === "left" ? bounds.left : bounds.width;
  const topEdge = zone === "below" ? bounds.bottom : 0;
  const bottomEdge = zone === "above" ? bounds.top : bounds.height;
  const fit = Math.min(1, (rightEdge - leftEdge) / width, (bottomEdge - topEdge) / height);
  const gutterX = clamp((rightEdge - leftEdge - width * fit) / 2, 0, 12);
  const gutterY = clamp((bottomEdge - topEdge - height * fit) / 2, 0, 12);
  return {
    left: clamp(left, leftEdge + gutterX, rightEdge - width * fit - gutterX),
    top: clamp(top, topEdge + gutterY, bottomEdge - height * fit - gutterY),
    fit,
  };
}

function placeItems(time = 0, moving = false, revealEase = 1) {
  const activeItem = hoveredItem || focusedItem;
  const isMusic = activeGallery.section === music;
  for (const item of activeGallery.items) {
    const { element, index, position } = item;
    const { x, y, width, height, zone } = position;
    const phase = index * 1.71;
    const staysInView = element.hasAttribute("href") || element === previewCard;
    const strength = staysInView ? 0.5 : 0.68 + (index % 4) * 0.11;
    const drift = moving ? (staysInView ? 8 : 11) * scale : 0;
    const aimX = x + follow.x * 90 * scale * strength + Math.sin(time / 1900 + phase) * drift;
    const aimY = y + follow.y * 63 * scale * strength + Math.cos(time / 2200 + phase) * drift;

    let left = zone === "left" ? Math.min(aimX, bounds.left - width)
      : zone === "right" ? Math.max(aimX, bounds.right) : aimX;
    let top = zone === "above" ? Math.min(aimY, bounds.top - height)
      : zone === "below" ? Math.max(aimY, bounds.bottom) : aimY;

    if (isMusic) top = Math.min(top, bounds.height - height);

    if (staysInView) {
      left = clamp(left, 12, bounds.width - width - 12);
      top = clamp(top, 12, bounds.height - height - 12);
    }

    const target = item === activeItem || element === selectedTrack ? 1 : 0;
    // Follow a smoothed target so a reveal accelerates gently from rest.
    item.revealLead += (target - item.revealLead) * revealEase;
    item.reveal += (item.revealLead - item.reveal) * revealEase;
    if (Math.abs(target - item.reveal) < 0.001) item.reveal = target;

    let zoom = 1;
    if (item.reveal > 0 && !staysInView) {
      const revealed = revealPosition(left, top, width, height, zone);
      left += (revealed.left - left) * item.reveal;
      top += (revealed.top - top) * item.reveal;
      zoom += (revealed.fit - zoom) * item.reveal;
    }
    element.style.transform = `translate(${left}px, ${top}px) scale(${zoom})`;
  }
}

function arrangeItems() {
  const scene = landing.getBoundingClientRect();
  const nav = navigation.getBoundingClientRect();
  const firstLabel = navigation.firstElementChild.getBoundingClientRect();
  const lastLabel = navigation.lastElementChild.getBoundingClientRect();
  const gap = 6;
  scale = Math.min(scene.width / 1680, scene.height / 1050);
  let bottomEdge = scene.height;
  if (activeGallery.section === music) {
    const caption = trackLabel.getBoundingClientRect();
    const lineHeight = parseFloat(getComputedStyle(trackLabel).lineHeight);
    bottomEdge = caption.bottom - scene.top - Math.max(caption.height, lineHeight) - gap;
  }
  bounds = {
    width: scene.width,
    height: bottomEdge,
    left: firstLabel.left - scene.left - gap,
    right: lastLabel.right - scene.left + gap,
    top: nav.top - scene.top - gap,
    bottom: nav.bottom - scene.top + gap,
  };

  const preferredHeight = activeGallery.height * scale;
  const height = Math.min(preferredHeight, bounds.top - 12, bounds.height - bounds.bottom - 12);
  const width = height * activeGallery.aspectRatio;
  const offsetX = (scene.width - 1680 * scale) / 2;
  const offsetY = (scene.height - 1050 * scale) / 2;

  for (const item of activeGallery.items) {
    const { desktop, element } = item;
    const x = offsetX + desktop.x * scale - width / 2;
    const y = offsetY + desktop.y * scale - height / 2;
    item.position = { x, y, width, height, zone: desktop.zone };
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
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
  if (!activeGallery) return;
  if (stackedLayout.matches) {
    setHoveredItem(null);
    for (const { element } of activeGallery.items) {
      element.style.removeProperty("width");
      element.style.removeProperty("height");
      element.style.removeProperty("transform");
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

function containsPointer(rect, event) {
  return rect && event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom;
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

function mountVideo(tile, container, onFailure, preview = false) {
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
  if (preview) {
    iframe.className = "video-preview";
    iframe.tabIndex = -1;
    iframe.setAttribute("aria-hidden", "true");
  }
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
        onAutoplayBlocked: () => {
          if (preview) handleError();
        },
      },
    });
  }).catch(() => {
    // The direct iframe and YouTube link still work if the API script is unavailable.
  });

  return stop;
}

function startPreview() {
  if (stopPreview || reducedMotion.matches) return;
  stopPreview = mountVideo(previewCard.querySelector(".video-tile"), previewCard, () => {
    stopPreview = null;
  }, true);
}

function clearPreview() {
  stopPreview?.();
  stopPreview = null;
}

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
    }
  }
  clearPreview();
  activeGallery = gallery;
  if (gallery) {
    gallery.section.hidden = false;
    gallery.toggle.setAttribute("aria-expanded", "true");
  }
  landing.classList.toggle("gallery-open", Boolean(gallery));
  cursor = { x: 0, y: 0 };
  updateMotion();
  if (gallery?.section === videos) startPreview();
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
  if (!activeGallery || stackedLayout.matches || event.pointerType === "touch") return;

  // Moving an item away from the cursor must not end the original hover.
  if (!containsPointer(hoverStart, event)
      && !containsPointer(hoveredItem?.element.getBoundingClientRect(), event)) {
    const element = event.target.closest(".floating-item");
    setHoveredItem(activeGallery.items.find(item => item.element === element) ?? null);
  }

  if (reducedMotion.matches) return;
  const box = landing.getBoundingClientRect();
  cursor.x = ((event.clientX - box.left) / box.width) * 2 - 1;
  cursor.y = ((event.clientY - box.top) / box.height) * 2 - 1;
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
  posterViewer.showModal();
});

posterViewer.addEventListener("click", () => posterViewer.close());

videos.addEventListener("click", event => {
  const tile = event.target.closest(".video-tile");
  if (!tile) return;

  clearPreview();
  setHoveredItem(null);
  const image = tile.querySelector("img");
  videoCover.src = image.currentSrc || image.src;
  videoStatus.hidden = true;
  watchLink.href = `https://www.youtube.com/watch?v=${tile.dataset.videoId}`;
  videoViewer.showModal();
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
  if (activeGallery?.section === videos) startPreview();
});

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
  if (activeGallery && !stackedLayout.matches) arrangeItems();
});
resize.observe(landing);
resize.observe(navigation);
resize.observe(navigation.firstElementChild);
resize.observe(navigation.lastElementChild);
resize.observe(trackLabel);
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) clearPreview();
  updateMotion();
});
stackedLayout.addEventListener("change", updateMotion);

if (window.location.hash === "#music") {
  showGallery(galleries.find(gallery => gallery.section === music));
}
