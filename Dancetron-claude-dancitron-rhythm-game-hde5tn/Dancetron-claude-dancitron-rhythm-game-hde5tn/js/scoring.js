// scoring.js — turns "where is this player's body right now" + "where
// should it be right now" into a Perfect/Great/Good/Miss judgment.
//
// THE MATH, IN PLAIN TERMS
// ------------------------
// A pose is just 17 (x, y) points. We can't compare raw coordinates
// between the live webcam pose and the reference choreography pose,
// because they were captured at different distances from the camera and
// different positions in frame — someone standing closer to the camera
// simply has bigger (x, y) spread than someone standing far away, even
// if they're doing the exact same move.
//
// So before comparing, we make each pose "scale and position invariant":
//   1. Find the pose's hip-center (midpoint of left/right hip) and treat
//      that as the origin — subtract it from every point. Now the pose
//      doesn't care *where* on screen the person is standing.
//   2. Find the torso length (distance from hip-center to shoulder-
//      center) and divide every point by it. Now the pose doesn't care
//      *how big* the person appears (i.e. how far from the camera).
// This is exactly what animators call "normalizing to a rig's local
// space" — everything is measured in "torso units" instead of pixels.
//
// Once both poses are normalized this way, we measure, for each joint,
// the straight-line (Euclidean) distance between where the live joint is
// and where the target joint is. Average that across all the joints we
// care about (arms + legs + torso — we skip the eyes/ears, they're too
// noisy and don't matter for "did you do the move") to get one number:
// the average joint error, in torso units. Small error = good match.
//
// That error is converted to a 0-100 similarity score, and similarity is
// converted to a judgment using tunable thresholds below.

// Which of the 17 MoveNet keypoints actually count toward the score.
// (Face points are excluded — matching "is your nose in the right place"
// isn't meaningful for a dance move and the face keypoints are noisier.)
export const SCORING_KEYPOINTS = [
  "left_shoulder", "right_shoulder",
  "left_elbow", "right_elbow",
  "left_wrist", "right_wrist",
  "left_hip", "right_hip",
  "left_knee", "right_knee",
  "left_ankle", "right_ankle",
];

// A joint error (in torso units) at or above this is treated as "as wrong
// as it gets" -> similarity 0. Tune this to make the game harsher/softer
// overall. 1.4 torso-units is roughly "your arm is pointing the completely
// wrong direction".
const MAX_JOINT_ERROR = 1.4;

// Minimum average keypoint confidence for a live pose to be scored at all;
// below this we assume the player isn't clearly visible and it's an
// automatic Miss rather than a (misleadingly) low similarity score.
const MIN_VISIBILITY_CONFIDENCE = 0.25;

// Judgment thresholds, similarity score 0-100. Tune freely.
export const JUDGMENT_THRESHOLDS = {
  perfect: 90,
  great: 75,
  good: 55,
  // anything below "good" is a Miss
};

// Points awarded per judgment (used for the running score).
export const JUDGMENT_POINTS = {
  perfect: 100,
  great: 70,
  good: 40,
  miss: 0,
};

// Difficulty affects scoring leniency: it divides the measured joint error
// before converting to similarity, so the same real-world movement reads
// as a smaller error (and thus a better judgment) on Easy than on Hard.
// This is the "scoring leniency" lever described in the README; a
// "move complexity" lever (simpler choreography for Easy) would require
// authoring separate choreography files per difficulty, which is a
// natural follow-up but out of scope for the bundled sample song.
export const DIFFICULTY_LENIENCY = {
  easy: 1.35,
  medium: 1.0,
  hard: 0.75,
};

/** Hip-center-relative, torso-unit-scaled version of a keypoints map. */
export function normalizePose(keypointsByName) {
  const lh = keypointsByName.left_hip;
  const rh = keypointsByName.right_hip;
  const ls = keypointsByName.left_shoulder;
  const rs = keypointsByName.right_shoulder;
  if (!lh || !rh || !ls || !rs) return null;

  const hipCenter = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
  const shoulderCenter = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const torsoLength = Math.hypot(shoulderCenter.x - hipCenter.x, shoulderCenter.y - hipCenter.y);
  if (torsoLength < 1e-4) return null;

  const normalized = {};
  for (const [name, kp] of Object.entries(keypointsByName)) {
    normalized[name] = {
      x: (kp.x - hipCenter.x) / torsoLength,
      y: (kp.y - hipCenter.y) / torsoLength,
      score: kp.score,
    };
  }
  return normalized;
}

/** Average confidence across the scoring keypoints, used as a visibility gate. */
function averageConfidence(keypointsByName) {
  let sum = 0;
  for (const name of SCORING_KEYPOINTS) sum += keypointsByName[name]?.score ?? 0;
  return sum / SCORING_KEYPOINTS.length;
}

/**
 * Compares one live pose to one target pose and returns a similarity
 * score from 0 (totally different) to 100 (perfect match), or null if the
 * live pose isn't clear enough to score (player not visible / off camera).
 *
 * @param {number} leniency - from DIFFICULTY_LENIENCY; divides the error
 *   before scoring, so higher leniency = more forgiving.
 */
export function computeSimilarity(liveKeypointsByName, targetKeypointsByName, leniency = 1.0) {
  if (averageConfidence(liveKeypointsByName) < MIN_VISIBILITY_CONFIDENCE) return null;

  const liveNorm = normalizePose(liveKeypointsByName);
  const targetNorm = normalizePose(targetKeypointsByName);
  if (!liveNorm || !targetNorm) return null;

  let totalError = 0;
  for (const name of SCORING_KEYPOINTS) {
    const a = liveNorm[name];
    const b = targetNorm[name];
    totalError += Math.hypot(a.x - b.x, a.y - b.y);
  }
  const avgError = totalError / SCORING_KEYPOINTS.length;
  const leniantError = avgError / leniency;

  const similarity = 100 * (1 - leniantError / MAX_JOINT_ERROR);
  return Math.max(0, Math.min(100, similarity));
}

/** Converts a similarity score (or null = not visible) into a judgment string. */
export function judge(similarity) {
  if (similarity === null) return "miss";
  if (similarity >= JUDGMENT_THRESHOLDS.perfect) return "perfect";
  if (similarity >= JUDGMENT_THRESHOLDS.great) return "great";
  if (similarity >= JUDGMENT_THRESHOLDS.good) return "good";
  return "miss";
}

export function pointsForJudgment(judgment) {
  return JUDGMENT_POINTS[judgment] ?? 0;
}
