// choreo-editor.js — internal tool: play a reference video, track the
// single dancer in it with MoveNet SinglePose, and let the author record
// "target keyframes" (timestamp + 17 keypoints) that become the
// choreography JSON used later for live scoring.
//
// Pipeline recap (see README.md for the full version):
//   reference video --(this tool + MoveNet)--> keyframes --(export)-->
//   data/choreography/<song-id>.json --(song-loader.js, interpolated)-->
//   the "target pose" compared against live players during gameplay.

import { createSinglePoseDetector, normalizeKeypoints, drawSkeleton, KEYPOINT_NAMES } from "./pose-detector.js";

const el = (id) => document.getElementById(id);
const videoInput = el("video-file-input");
const songIdInput = el("song-id-input");
const modelStatus = el("model-status");
const video = el("editor-video");
const canvas = el("editor-canvas");
const ctx = canvas.getContext("2d");
const stepBackBtn = el("step-back-btn");
const stepFwdBtn = el("step-fwd-btn");
const timeDisplay = el("time-display");
const recordBtn = el("record-btn");
const autoCaptureToggle = el("auto-capture-toggle");
const autoCaptureInterval = el("auto-capture-interval");
const keyframeList = el("keyframe-list");
const keyframeCount = el("keyframe-count");
const exportBtn = el("export-btn");
const importInput = el("import-file-input");
const clearBtn = el("clear-btn");

let detector = null;
let videoReady = false;
let latestPose = null; // most recent detected pose map, updated continuously
let keyframes = []; // { t, keypoints: [ {x,y,score}, ... in KEYPOINT_NAMES order ] }
let lastAutoCaptureTick = -1;

async function loadModel() {
  modelStatus.textContent = "Loading MoveNet SinglePose model…";
  await tf.setBackend("webgl");
  await tf.ready();
  detector = await createSinglePoseDetector();
  modelStatus.textContent = "Model ready ✅";
  updateRecordButtonState();
}

function updateRecordButtonState() {
  recordBtn.disabled = !(detector && videoReady);
}

videoInput.addEventListener("change", () => {
  const file = videoInput.files[0];
  if (!file) return;
  video.src = URL.createObjectURL(file);
  videoReady = false;
});

video.addEventListener("loadedmetadata", () => {
  canvas.width = video.clientWidth || video.videoWidth;
  canvas.height = video.clientHeight || video.videoHeight;
  videoReady = true;
  updateRecordButtonState();
  detectLoop();
});

window.addEventListener("resize", () => {
  if (!video.videoWidth) return;
  canvas.width = video.clientWidth;
  canvas.height = video.clientHeight;
});

video.addEventListener("timeupdate", () => {
  timeDisplay.textContent = `t = ${video.currentTime.toFixed(3)}s`;
  maybeAutoCapture();
});

stepBackBtn.addEventListener("click", () => {
  video.currentTime = Math.max(0, video.currentTime - 0.1);
});
stepFwdBtn.addEventListener("click", () => {
  video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 0.1);
});

// Continuously detect the single dancer's pose, whether the video is
// playing or paused, so the skeleton overlay always matches whatever
// frame is currently on screen.
async function detectLoop() {
  if (!detector || video.readyState < 2) {
    requestAnimationFrame(detectLoop);
    return;
  }
  try {
    const poses = await detector.estimatePoses(video, { flipHorizontal: false });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (poses.length > 0) {
      const map = normalizeKeypoints(poses[0].keypoints, video.videoWidth, video.videoHeight);
      latestPose = map;
      drawSkeleton(ctx, map, canvas.width, canvas.height, "#00e6d2");
    } else {
      latestPose = null;
    }
  } catch (err) {
    console.error("Pose detection failed", err);
  }
  requestAnimationFrame(detectLoop);
}

function poseMapToOrderedArray(map) {
  return KEYPOINT_NAMES.map((name) => {
    const kp = map[name];
    return { x: Number(kp.x.toFixed(4)), y: Number(kp.y.toFixed(4)), score: Number((kp.score ?? 1).toFixed(3)) };
  });
}

function recordKeyframeAtCurrentTime() {
  if (!latestPose) {
    alert("No pose detected in the current frame — make sure the dancer is fully visible.");
    return;
  }
  const t = Number(video.currentTime.toFixed(3));
  const keypoints = poseMapToOrderedArray(latestPose);
  const existingIdx = keyframes.findIndex((k) => Math.abs(k.t - t) < 0.01);
  if (existingIdx !== -1) {
    keyframes[existingIdx] = { t, keypoints };
  } else {
    keyframes.push({ t, keypoints });
    keyframes.sort((a, b) => a.t - b.t);
  }
  renderKeyframeList();
}

recordBtn.addEventListener("click", recordKeyframeAtCurrentTime);

function maybeAutoCapture() {
  if (!autoCaptureToggle.checked || video.paused) return;
  const interval = parseFloat(autoCaptureInterval.value) || 0.2;
  const tick = Math.floor(video.currentTime / interval);
  if (tick !== lastAutoCaptureTick) {
    lastAutoCaptureTick = tick;
    recordKeyframeAtCurrentTime();
  }
}

function renderKeyframeList() {
  keyframeCount.textContent = String(keyframes.length);
  keyframeList.innerHTML = keyframes
    .map(
      (k, i) => `
    <div class="keyframe-row" data-idx="${i}">
      <span>#${i + 1}</span>
      <span>t = ${k.t.toFixed(3)}s</span>
      <button data-delete="${i}" class="danger">✕</button>
    </div>
  `
    )
    .join("");

  keyframeList.querySelectorAll(".keyframe-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target.dataset.delete !== undefined) return;
      const idx = Number(row.dataset.idx);
      video.currentTime = keyframes[idx].t;
    });
  });
  keyframeList.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      keyframes.splice(Number(btn.dataset.delete), 1);
      renderKeyframeList();
    });
  });
}

exportBtn.addEventListener("click", () => {
  if (keyframes.length === 0) {
    alert("No keyframes recorded yet.");
    return;
  }
  const songId = songIdInput.value.trim() || "untitled-song";
  const data = {
    songId,
    duration: video.duration || keyframes[keyframes.length - 1].t,
    keypointNames: KEYPOINT_NAMES,
    keyframes,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${songId}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

importInput.addEventListener("change", async () => {
  const file = importInput.files[0];
  if (!file) return;
  const text = await file.text();
  const data = JSON.parse(text);
  keyframes = data.keyframes || [];
  if (data.songId) songIdInput.value = data.songId;
  renderKeyframeList();
});

clearBtn.addEventListener("click", () => {
  if (keyframes.length > 0 && !confirm("Clear all recorded keyframes?")) return;
  keyframes = [];
  renderKeyframeList();
});

loadModel();
