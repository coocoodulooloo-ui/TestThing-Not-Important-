// song-loader.js — fetches the static song catalog and choreography files.
// See data/songs.json for the schema and README.md for how to add a song.

let catalogPromise = null;

export function getSongCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch("data/songs.json").then((r) => {
      if (!r.ok) throw new Error(`Failed to load song catalog: ${r.status}`);
      return r.json();
    });
  }
  return catalogPromise;
}

export async function getSong(songId) {
  const catalog = await getSongCatalog();
  return catalog.songs.find((s) => s.id === songId) || null;
}

const choreoCache = new Map();

/** Loads (and caches) the choreography JSON for a song's target-pose data. */
export async function getChoreography(choreographyPath) {
  if (choreoCache.has(choreographyPath)) return choreoCache.get(choreographyPath);
  const res = await fetch(choreographyPath);
  if (!res.ok) throw new Error(`Failed to load choreography: ${res.status}`);
  const data = await res.json();
  choreoCache.set(choreographyPath, data);
  return data;
}

/**
 * Returns the target pose (17 keypoints) for a given time in seconds,
 * linearly interpolated between the two nearest sampled keyframes so the
 * target moves smoothly instead of snapping every 100ms.
 */
export function getTargetPoseAtTime(choreography, t) {
  const frames = choreography.keyframes;
  if (t <= frames[0].t) return frames[0].keypoints;
  if (t >= frames[frames.length - 1].t) return frames[frames.length - 1].keypoints;

  // Keyframes may not be evenly spaced (the choreography editor lets you
  // record them at arbitrary paused moments), so binary-search for the
  // bracketing pair instead of assuming a fixed sample rate.
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = b.t - a.t;
  const frac = span > 0 ? (t - a.t) / span : 0;

  return a.keypoints.map((kp, i) => {
    const kb = b.keypoints[i];
    return {
      x: kp.x + (kb.x - kp.x) * frac,
      y: kp.y + (kb.y - kp.y) * frac,
      score: 1,
    };
  });
}
