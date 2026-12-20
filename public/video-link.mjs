export function isDirectVideo(url) {
  return /\.(?:mp4|webm)$/i.test(url.pathname);
}

export function videoThumbnailTime(url) {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const raw = url.searchParams.get("t") ?? url.searchParams.get("start") ?? fragment.get("t");
  if (raw === null) return null;

  const value = raw.trim().split(",")[0];
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? seconds : NaN;
  }
  const duration = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i.exec(value);
  if (!duration || !value) return NaN;
  const [, hours = 0, minutes = 0, seconds = 0] = duration;
  const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return Number.isFinite(total) ? total : NaN;
}

export function videoFromBeginning(url) {
  const playback = new URL(url);
  playback.searchParams.delete("t");
  playback.searchParams.delete("start");
  if (new URLSearchParams(playback.hash.slice(1)).has("t")) playback.hash = "";
  return playback;
}
