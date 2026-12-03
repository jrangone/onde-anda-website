const landing = document.querySelector(".landing");
const navigation = document.querySelector(".site-nav");
const eventsToggle = document.querySelector(".events-toggle");
const events = document.querySelector("#events");
const posterViewer = document.querySelector(".poster-viewer");
const enlargedPoster = posterViewer.querySelector("img");
const phoneLayout = window.matchMedia("(max-width: 699px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Desktop positions use the 1680 × 1050 Figma frame. Mobile positions are
// fractions of the screen width and offsets measured in poster heights.
const posters = Array.from(events.querySelectorAll(".event-poster"), (element, index) => {
  const [x, y, desktopZone] = element.dataset.desktop.split(" ");
  const [mobileX, mobileOffset, mobileZone] = element.dataset.mobile.split(" ");
  return {
    element,
    index,
    desktop: { x: Number(x), y: Number(y), zone: desktopZone },
    mobile: { x: Number(mobileX), offset: Number(mobileOffset), zone: mobileZone },
    position: null,
    revealLead: 0,
    reveal: 0,
  };
});

let focusedPoster = null;
let hoveredPoster = null;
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

function placePosters(time = 0, moving = false, revealEase = 1) {
  const activePoster = hoveredPoster || focusedPoster;
  for (const poster of posters) {
    const { element, index, position } = poster;
    const { x, y, width, height, zone } = position;
    const phase = index * 1.71;
    const hasTickets = element.hasAttribute("href");
    const strength = hasTickets ? 0.5 : 0.68 + (index % 4) * 0.11;
    const drift = moving ? (hasTickets ? 8 : 11) * scale : 0;
    const aimX = x + follow.x * 90 * scale * strength + Math.sin(time / 1900 + phase) * drift;
    const aimY = y + follow.y * 63 * scale * strength + Math.cos(time / 2200 + phase) * drift;

    let left = zone === "left" ? Math.min(aimX, bounds.left - width)
      : zone === "right" ? Math.max(aimX, bounds.right) : aimX;
    let top = zone === "above" ? Math.min(aimY, bounds.top - height)
      : zone === "below" ? Math.max(aimY, bounds.bottom) : aimY;

    if (hasTickets) {
      left = clamp(left, 12, bounds.width - width - 12);
      top = Math.min(top, bounds.height - height - 12);
    }

    const target = poster === activePoster ? 1 : 0;
    // Follow a smoothed target so a reveal accelerates gently from rest.
    poster.revealLead += (target - poster.revealLead) * revealEase;
    poster.reveal += (poster.revealLead - poster.reveal) * revealEase;
    if (Math.abs(target - poster.reveal) < 0.001) poster.reveal = target;

    let zoom = 1;
    if (poster.reveal > 0 && !hasTickets) {
      const revealed = revealPosition(left, top, width, height, zone);
      left += (revealed.left - left) * poster.reveal;
      top += (revealed.top - top) * poster.reveal;
      zoom += (revealed.fit - zoom) * poster.reveal;
    }
    element.style.transform = `translate(${left}px, ${top}px) scale(${zoom})`;
  }
}

function arrangePosters() {
  const scene = landing.getBoundingClientRect();
  const nav = navigation.getBoundingClientRect();
  const toggle = eventsToggle.getBoundingClientRect();
  const lastLabel = navigation.lastElementChild.getBoundingClientRect();
  const isPhone = phoneLayout.matches;
  const gap = isPhone ? 8 : 6;
  scale = Math.min(scene.width / 1680, scene.height / 1050);
  bounds = {
    width: scene.width,
    height: scene.height,
    left: toggle.left - scene.left - gap,
    right: lastLabel.right - scene.left + gap,
    top: nav.top - scene.top - gap,
    bottom: nav.bottom - scene.top + gap,
  };

  const preferredHeight = isPhone ? Math.min(scene.width * 0.33, scene.height * 0.24, 185) : 340 * scale;
  const posterHeight = Math.min(preferredHeight, bounds.top - 12, bounds.height - bounds.bottom - 12);
  const width = posterHeight * 4 / 5;
  const offsetX = (scene.width - 1680 * scale) / 2;
  const offsetY = (scene.height - 1050 * scale) / 2;

  for (const poster of posters) {
    const { desktop, mobile, element } = poster;
    const x = isPhone ? mobile.x * scene.width : offsetX + desktop.x * scale - width / 2;
    const y = isPhone
      ? (mobile.zone === "above" ? bounds.top - mobile.offset * posterHeight : bounds.bottom + mobile.offset * posterHeight)
      : offsetY + desktop.y * scale - posterHeight / 2;
    poster.position = { x, y, width, height: posterHeight, zone: isPhone ? mobile.zone : desktop.zone };
    element.style.width = `${width}px`;
    element.style.height = `${posterHeight}px`;
  }
  placePosters();
}

function animate(time) {
  const elapsed = previousTime ? Math.min(time - previousTime, 50) : 16;
  previousTime = time;
  const ease = 1 - Math.exp(-elapsed / 440);
  follow.x += (cursor.x - follow.x) * ease;
  follow.y += (cursor.y - follow.y) * ease;
  placePosters(time, true, 1 - Math.exp(-elapsed / 215));
  frame = requestAnimationFrame(animate);
}

function updateMotion() {
  cancelAnimationFrame(frame);
  previousTime = 0;
  follow = { x: 0, y: 0 };
  if (events.hidden) return;
  arrangePosters();
  if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
}

function setHoveredPoster(poster) {
  if (poster === hoveredPoster) return;
  hoveredPoster?.element.removeAttribute("data-hovered");
  hoveredPoster = poster;
  hoverStart = poster?.element.getBoundingClientRect() ?? null;
  hoveredPoster?.element.setAttribute("data-hovered", "");
  if (reducedMotion.matches && !events.hidden) placePosters();
}

function containsPointer(rect, event) {
  return rect && event.clientX >= rect.left && event.clientX <= rect.right
    && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

function showEvents(open) {
  events.hidden = !open;
  setHoveredPoster(null);
  focusedPoster = null;
  eventsToggle.setAttribute("aria-expanded", String(open));
  cursor = { x: 0, y: 0 };
  updateMotion();
}

eventsToggle.addEventListener("click", () => showEvents(events.hidden));
landing.addEventListener("pointermove", event => {
  if (events.hidden || event.pointerType === "touch") return;

  // Moving a poster away from the cursor must not end the original hover.
  if (!containsPointer(hoverStart, event)
      && !containsPointer(hoveredPoster?.element.getBoundingClientRect(), event)) {
    const element = event.target.closest(".event-poster");
    setHoveredPoster(posters.find(poster => poster.element === element) ?? null);
  }

  if (reducedMotion.matches) return;
  const box = landing.getBoundingClientRect();
  cursor.x = ((event.clientX - box.left) / box.width) * 2 - 1;
  cursor.y = ((event.clientY - box.top) / box.height) * 2 - 1;
});
landing.addEventListener("pointerleave", () => {
  setHoveredPoster(null);
  cursor = { x: 0, y: 0 };
});

events.addEventListener("click", event => {
  const poster = event.target.closest("button.event-poster");
  if (!poster) return;

  const image = poster.querySelector("img");
  enlargedPoster.src = image.currentSrc || image.src;
  enlargedPoster.alt = image.alt;
  setHoveredPoster(null);
  posterViewer.showModal();
});

posterViewer.addEventListener("click", event => {
  if (event.target === posterViewer) posterViewer.close();
});

events.addEventListener("focusin", event => {
  focusedPoster = posters.find(poster => poster.element === event.target
    && poster.element.matches(":focus-visible")) ?? null;
  if (reducedMotion.matches && !events.hidden) placePosters();
});

events.addEventListener("focusout", () => {
  focusedPoster = null;
  if (reducedMotion.matches && !events.hidden) placePosters();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !events.hidden && !posterViewer.open) {
    showEvents(false);
    eventsToggle.focus();
  }
});

const resize = new ResizeObserver(() => {
  if (!events.hidden) arrangePosters();
});
resize.observe(landing);
resize.observe(navigation);
resize.observe(eventsToggle);
resize.observe(navigation.lastElementChild);
reducedMotion.addEventListener("change", updateMotion);
