// pose-detector.js — thin wrapper around TensorFlow.js + the pose-detection
// model library (both loaded via <script> tags from a CDN in each HTML
// page, so this file just uses the globals `tf` and `poseDetection` they
// attach to `window`).
//
// MoveNet has two relevant variants here:
//  - MultiPose Lightning: detects up to 6 people at once. This is what
//    live multiplayer gameplay uses (game.js).
//  - SinglePose Lightning: tracks exactly one person, more precisely. This
//    is what the choreography editor uses, since there's only ever one
//    reference dancer in that video.

/** Loads the MultiPose detector (up to 6 people) for live gameplay. */
export async function createMultiPoseDetector() {
  return poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
    modelType: poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING,
    enableTracking: true,
    trackerType: poseDetection.TrackerType.BoundingBox,
  });
}

/** Loads the SinglePose detector for the choreography editor. */
export async function createSinglePoseDetector() {
  return poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
    modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING,
  });
}

// COCO-17 keypoint order used everywhere in this project (MoveNet's native
// output order) — kept in one place so scoring/rendering code can't drift.
export const KEYPOINT_NAMES = [
  "nose", "left_eye", "right_eye", "left_ear", "right_ear",
  "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
  "left_wrist", "right_wrist", "left_hip", "right_hip",
  "left_knee", "right_knee", "left_ankle", "right_ankle",
];

export const SKELETON_EDGES = [
  ["left_shoulder", "right_shoulder"], ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"], ["left_hip", "right_hip"],
  ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"],
  ["left_hip", "left_knee"], ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"], ["right_knee", "right_ankle"],
  ["nose", "left_eye"], ["nose", "right_eye"],
  ["left_eye", "left_ear"], ["right_eye", "right_ear"],
];

/**
 * Normalizes a MoveNet pose's keypoints to plain {x,y,score} in the 0..1
 * range relative to frame width/height (MoveNet returns pixel coordinates
 * for the input frame size, so we just divide through). Also converts the
 * array (indexed 0..16) into a { name: {x,y,score} } map, which is much
 * easier to work with than remembering index numbers.
 */
export function normalizeKeypoints(rawKeypoints, frameWidth, frameHeight) {
  const map = {};
  for (let i = 0; i < KEYPOINT_NAMES.length; i++) {
    const kp = rawKeypoints[i];
    map[KEYPOINT_NAMES[i]] = {
      x: kp.x / frameWidth,
      y: kp.y / frameHeight,
      score: kp.score ?? 0,
    };
  }
  return map;
}

/** Draws one skeleton (a { name: {x,y,score} } map, in 0..1 coords) onto a canvas. */
export function drawSkeleton(ctx, keypoints, canvasWidth, canvasHeight, color, opts = {}) {
  const { jointRadius = 5, lineWidth = 4, minScore = 0.25 } = opts;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;

  for (const [a, b] of SKELETON_EDGES) {
    const pa = keypoints[a];
    const pb = keypoints[b];
    if (!pa || !pb || pa.score < minScore || pb.score < minScore) continue;
    ctx.beginPath();
    ctx.moveTo(pa.x * canvasWidth, pa.y * canvasHeight);
    ctx.lineTo(pb.x * canvasWidth, pb.y * canvasHeight);
    ctx.stroke();
  }
  for (const name of KEYPOINT_NAMES) {
    const p = keypoints[name];
    if (!p || p.score < minScore) continue;
    ctx.beginPath();
    ctx.arc(p.x * canvasWidth, p.y * canvasHeight, jointRadius, 0, Math.PI * 2);
    ctx.fill();
  }
}
