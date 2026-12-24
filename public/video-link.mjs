export function isDirectVideo(url) {
  return /\.(?:mp4|webm)$/i.test(url.pathname);
}

export function videoFromBeginning(url) {
  const playback = new URL(url);
  playback.searchParams.delete("t");
  playback.searchParams.delete("start");
  if (new URLSearchParams(playback.hash.slice(1)).has("t")) playback.hash = "";
  return playback;
}
