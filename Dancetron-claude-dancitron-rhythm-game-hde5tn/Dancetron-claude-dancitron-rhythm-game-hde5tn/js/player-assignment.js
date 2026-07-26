// player-assignment.js — decides which detected body belongs to which
// player slot, every frame.
//
// The hard problem: MoveNet MultiPose gives you a list of bodies each
// frame, but not stable IDs you can trust turn to turn — the order can
// change, and if `enableTracking` loses someone for a frame their "ID"
// can jump. With N people dancing in front of one camera, we need a cheap
// way to say "that's Player 2's body" consistently.
//
// Two approaches, in increasing order of complexity:
//   1. Left-to-right order: sort detected bodies by their hip-center X
//      position and assign left->right to Player 1->N. Dead simple, but
//      breaks if two players cross paths (they'll swap slots).
//   2. Fixed screen zones: divide the camera view into N equal vertical
//      zones (one per active player) and assign each body to whichever
//      zone its hip-center falls in, labeled on-screen so people know
//      where to stand. More stable — a body only jumps slots if someone
//      fully walks across another player's zone — and it's just as easy
//      to implement.
//
// Dancitron uses zone-based assignment (#2) as the default because it's
// far more forgiving for beginners: as long as everyone roughly stays in
// their third (or half, or whatever) of the frame, slots don't flicker.
// Left-to-right order is kept here too as a fallback for the (rare) case
// where a zone is empty and another has two people momentarily overlapping.

/**
 * @param {Array<Object>} detectedPoses - one entry per detected body, each
 *   a { name: {x,y,score} } map (see normalizeKeypoints in pose-detector.js)
 *   in 0..1 normalized coords, mirrored to match the on-screen preview
 *   (i.e. x already flipped so it reads left-to-right for the viewer
 *   facing the camera).
 * @param {number} numSlots - number of active player slots.
 * @returns {Array<number|null>} slotForPose[i] = which slot (0..numSlots-1)
 *   detectedPoses[i] was assigned to, or null if it didn't fit any zone
 *   and there was no room to fall back to left-to-right.
 */
export function assignPosesToSlots(detectedPoses, numSlots) {
  const zoneWidth = 1 / numSlots;
  const hipXs = detectedPoses.map((kps) => hipCenterX(kps));

  // First pass: zone-based assignment.
  const zoneOf = hipXs.map((x) => (x == null ? null : Math.min(numSlots - 1, Math.floor(x / zoneWidth))));

  const slotForPose = new Array(detectedPoses.length).fill(null);
  const takenSlots = new Set();

  // Assign unambiguous zone matches first (only one body wants that zone).
  for (let slot = 0; slot < numSlots; slot++) {
    const candidates = zoneOf
      .map((z, i) => (z === slot ? i : -1))
      .filter((i) => i !== -1);
    if (candidates.length === 1) {
      slotForPose[candidates[0]] = slot;
      takenSlots.add(slot);
    } else if (candidates.length > 1) {
      // Multiple bodies claim the same zone: give it to whichever is
      // closest to the zone's center, leave the rest for the fallback pass.
      const zoneCenter = slot * zoneWidth + zoneWidth / 2;
      candidates.sort((a, b) => Math.abs(hipXs[a] - zoneCenter) - Math.abs(hipXs[b] - zoneCenter));
      slotForPose[candidates[0]] = slot;
      takenSlots.add(slot);
    }
  }

  // Fallback pass: any still-unassigned body goes to the nearest free slot,
  // ordered left-to-right so it degrades gracefully.
  const unassigned = slotForPose
    .map((s, i) => (s === null ? i : -1))
    .filter((i) => i !== -1)
    .sort((a, b) => hipXs[a] - hipXs[b]);

  const freeSlots = [];
  for (let s = 0; s < numSlots; s++) if (!takenSlots.has(s)) freeSlots.push(s);

  for (let i = 0; i < unassigned.length && i < freeSlots.length; i++) {
    slotForPose[unassigned[i]] = freeSlots[i];
  }

  return slotForPose;
}

function hipCenterX(keypointsByName) {
  const l = keypointsByName.left_hip;
  const r = keypointsByName.right_hip;
  if (!l || !r || l.score < 0.2 || r.score < 0.2) return null;
  return (l.x + r.x) / 2;
}
