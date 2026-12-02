const slideButton = document.querySelector(".poster");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const slides = [
  ["assets/deptford-poster.jpg", "Onde Anda poster for 29 March 2024 at Bunker Club in Deptford, London."],
  ["assets/posters/flyer-220225.jpg", "Blue Onde Anda flyer with bright orange lettering."],
  ["assets/posters/locandina-del-nano.jpg", "Onde Anda flyer with a red car and a castle."],
  ["assets/posters/locandina-7-dic.jpg", "Onde Anda flyer with a figure surrounded by flames."],
  ["assets/posters/nota-1-set-2024-front.jpg", "Onde Anda flyer with green lettering and an illustrated landscape."],
  ["assets/posters/nota-26-set-2024.jpg", "Orange Onde Anda flyer with purple dancers."],
  ["assets/posters/note-19-jun-2024-front.jpg", "Onde Anda flyer for Est Bar in Milan."],
  ["assets/posters/onde-anda.jpg", "Onde Anda flyer with a red room and a record."],
  ["assets/posters/poster-camera.jpg", "Onde Anda flyer with a roaring tiger."],
  ["assets/posters/onde-anda-poster.jpg", "Pink Onde Anda print on white paper."],
  ["assets/posters/poster-upside-down.jpg", "Onde Anda flyer with a dancing figure against a starry sky."],
];

let nextIndex = 1;
let prepared = prepareSlide(nextIndex);
let rotationTimer = null;

function prepareSlide(index) {
  const [source, description] = slides[index];
  const image = new Image();
  image.alt = description;
  image.src = source;

  const slide = { image, ready: false, failed: false };
  image.decode().then(
    () => { slide.ready = true; },
    () => { slide.failed = true; },
  );
  return slide;
}

function advance() {
  if (prepared.ready) {
    slideButton.replaceChildren(prepared.image);
  } else if (!prepared.failed) {
    return;
  }

  nextIndex = (nextIndex + 1) % slides.length;
  prepared = prepareSlide(nextIndex);
}

function setPlaying(playing) {
  window.clearInterval(rotationTimer);
  rotationTimer = playing ? window.setInterval(advance, 1500) : null;
  slideButton.setAttribute("aria-label", playing ? "Pause poster slideshow" : "Play poster slideshow");
}

slideButton.addEventListener("click", () => setPlaying(rotationTimer === null));
reducedMotion.addEventListener("change", event => {
  if (event.matches) setPlaying(false);
});
setPlaying(!reducedMotion.matches);
slideButton.disabled = false;
