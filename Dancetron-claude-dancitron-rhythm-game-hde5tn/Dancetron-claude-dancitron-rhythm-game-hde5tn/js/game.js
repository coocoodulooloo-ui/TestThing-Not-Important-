// game.js — the live gameplay screen. Wires together:
//   pose-detector.js  (MoveNet MultiPose, runs on the webcam feed)
//   player-assignment.js (which detected body = which player slot)
//   scoring.js        (similarity -> Perfect/Great/Good/Miss)
//   song-loader.js    (choreography target-pose data, synced to video time)
//   audio-feedback.js (judgment blips, countdown beeps)
//
// See README.md for the full pipeline explanation.

import { getAllProfiles, recordResult } from "./profiles.js";
import { getActivePlayers, getSelectedSong, setLastResults } from "./session.js";
import { getSong, getChoreography, getTargetPoseAtTime } from "./song-loader.js";
import { saveHistoryEntry } from "./db.js";
import {
  createMultiPoseDetector, normalizeKeypoints, drawSkeleton, KEYPOINT_NAMES,
} from "./pose-detector.js";
import { assignPosesToSlots } from "./player-assignment.js";
import {
  computeSimilarity, judge, pointsForJudgment, DIFFICULTY_LENIENCY,
} from "./scoring.js";
import { unlockAudio, playJudgmentSound, playCountdownBeep, playResultsFanfare } from "./audio-feedback.js";

const JUDGMENT_INTERVAL = 0.5; // seconds between score "ticks" per player
const PLAYER_COLORS_HEX = ["#00e6d2", "#ff2ea6", "#ffd400", "#6f5bff", "#ff8a3d", "#4dff88"];
const JUDGMENT_LABELS = { perfect: "PERFECT!", great: "GREAT!", good: "GOOD", miss: "MISS" };
const JUDGMENT_COLORS = { perfect: "#ffd400", great: "#00e6d2", good: "#4dff88", miss: "#ff4d6d" };

const el = (id) => document.getElementById(id);
const loadingScreen = el("loading-screen");
const loadingStatus = el("loading-status");
const readyScreen = el("ready-screen");
const readyPlayers = el("ready-players");
const songTitleDisplay = el("song-title-display");
const beginBtn = el("begin-btn");
const cameraCheckScreen = el("camera-check-screen");
const cameraCheckVideo = el("camera-check-video");
const cameraCheckContinueBtn = el("camera-check-continue-btn");
const countdownScreen = el("countdown-screen");
const countdownNumber = el("countdown-number");
const cameraError = el("camera-error");
const cameraErrorMsg = el("camera-error-msg");
const gameplayScreen = el("gameplay-screen");
const hudBar = el("hud-bar");
const refVideo = el("ref-video");
const webcamVideo = el("webcam-video");
const overlayCanvas = el("overlay-canvas");
const popupLayer = el("popup-layer");
const cameraPane = document.querySelector(".camera-pane");
const quitBtn = el("quit-btn");

const ctx = overlayCanvas.getContext("2d");

/** @type {{profile: object, slot: number}[]} */
let players = [];
let song = null;
let difficulty = "medium";
let choreography = null;
let detector = null;
let isPlaying = false;
let lastTickIndex = -1;
const playerState = []; // per-slot: { score, perfect, great, good, miss, streak, lastSimilarity }

function showOnly(screen) {
  [loadingScreen, readyScreen, cameraCheckScreen, countdownScreen, cameraError, gameplayScreen].forEach((s) => {
    s.classList.toggle("hidden", s !== screen);
  });
}

function mirrorKeypoints(map) {
  const out = {};
  for (const [name, kp] of Object.entries(map)) out[name] = { ...kp, x: 1 - kp.x };
  return out;
}

function arrayToMap(arr) {
  const out = {};
  KEYPOINT_NAMES.forEach((name, i) => { out[name] = arr[i]; });
  return out;
}

async function init() {
  const activeIds = getActivePlayers();
  const selection = getSelectedSong();
  if (activeIds.length === 0 || !selection) {
    window.location.href = "profiles.html";
    return;
  }

  const allProfiles = getAllProfiles();
  players = activeIds
    .map((id, slot) => ({ profile: allProfiles.find((p) => p.id === id), slot }))
    .filter((p) => p.profile);

  difficulty = selection.difficulty;

  loadingStatus.textContent = "Loading song data…";
  song = await getSong(selection.songId);
  choreography = await getChoreography(song.choreography);

  loadingStatus.textContent = "Loading MoveNet pose-detection model…";
  await tf.setBackend("webgl");
  await tf.ready();
  detector = await createMultiPoseDetector();

  for (const p of players) {
    playerState[p.slot] = { score: 0, perfect: 0, great: 0, good: 0, miss: 0, streak: 0, lastSimilarity: null };
  }

  refVideo.src = song.video;
  songTitleDisplay.textContent = `${song.title} — ${difficulty[0].toUpperCase()}${difficulty.slice(1)}`;

  renderReadyScreen();
  buildZoneDividers();
  buildHud();
  showOnly(readyScreen);
}

function renderReadyScreen() {
  readyPlayers.innerHTML = "";
  players.forEach(({ profile, slot }) => {
    const div = document.createElement("div");
    div.className = "card ready-card";
    div.innerHTML = `
      <div class="avatar lg" style="background:${profile.color};">${profile.icon}</div>
      <h3>${profile.name}</h3>
      <span class="badge" style="color:${PLAYER_COLORS_HEX[slot]}">Zone ${slot + 1}</span>
    `;
    readyPlayers.appendChild(div);
  });
}

function buildZoneDividers() {
  cameraPane.querySelectorAll(".zone-divider, .zone-label").forEach((n) => n.remove());
  const n = players.length;
  for (let i = 1; i < n; i++) {
    const div = document.createElement("div");
    div.className = "zone-divider";
    div.style.left = `${(i / n) * 100}%`;
    cameraPane.appendChild(div);
  }
  players.forEach(({ profile, slot }) => {
    const label = document.createElement("div");
    label.className = "zone-label";
    label.style.left = `${((slot + 0.5) / n) * 100}%`;
    label.style.color = PLAYER_COLORS_HEX[slot];
    label.textContent = `${profile.icon} ${profile.name}`;
    cameraPane.appendChild(label);
  });
}

function buildHud() {
  hudBar.innerHTML = "";
  players.forEach(({ profile, slot }) => {
    const chip = document.createElement("div");
    chip.className = "hud-chip";
    chip.id = `hud-chip-${slot}`;
    chip.style.borderColor = PLAYER_COLORS_HEX[slot];
    chip.innerHTML = `
      <div class="avatar" style="background:${profile.color};">${profile.icon}</div>
      <div class="hud-info">
        <div class="hud-name">${profile.name}</div>
        <div class="hud-score" id="hud-score-${slot}">0</div>
      </div>
    `;
    hudBar.appendChild(chip);
  });
}

function resizeCanvas() {
  overlayCanvas.width = cameraPane.clientWidth;
  overlayCanvas.height = cameraPane.clientHeight;
}
window.addEventListener("resize", resizeCanvas);

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  webcamVideo.srcObject = stream;
  await webcamVideo.play();
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Shows the player their own camera feed and waits for them to confirm
 * they're fully in frame before starting the countdown. How much of a
 * body fits in the shot is fundamentally down to the camera's physical
 * position/angle and how far back the player stands -- no software
 * setting can add field of view a webcam's lens doesn't have -- so this
 * is a real, standalone step rather than a cosmetic one.
 */
function waitForCameraCheckConfirm() {
  cameraCheckVideo.srcObject = webcamVideo.srcObject;
  showOnly(cameraCheckScreen);
  return new Promise((resolve) => {
    cameraCheckContinueBtn.addEventListener("click", () => resolve(), { once: true });
  });
}

async function runCountdown() {
  showOnly(countdownScreen);
  for (const label of ["3", "2", "1"]) {
    countdownNumber.textContent = label;
    countdownNumber.style.animation = "none";
    void countdownNumber.offsetWidth;
    countdownNumber.style.animation = "";
    playCountdownBeep(false);
    await sleep(700);
  }
  countdownNumber.textContent = "GO!";
  countdownNumber.style.animation = "none";
  void countdownNumber.offsetWidth;
  countdownNumber.style.animation = "";
  playCountdownBeep(true);
  await sleep(500);
}

function spawnPopup(judgment, screenX, screenY, slot) {
  const p = document.createElement("div");
  p.className = "judgment-popup";
  p.textContent = JUDGMENT_LABELS[judgment];
  p.style.color = JUDGMENT_COLORS[judgment];
  p.style.left = `${screenX * 100}%`;
  p.style.top = `${screenY * 100}%`;
  popupLayer.appendChild(p);
  setTimeout(() => p.remove(), 750);
}

function recordJudgmentForSlot(slot, judgment, screenX, screenY) {
  const st = playerState[slot];
  if (!st) return;
  st.score += pointsForJudgment(judgment);
  st[judgment] += 1;
  st.streak = judgment === "miss" ? 0 : st.streak + 1;

  const scoreEl = el(`hud-score-${slot}`);
  if (scoreEl) scoreEl.textContent = st.streak >= 3 ? `${st.score} 🔥x${st.streak}` : String(st.score);

  spawnPopup(judgment, screenX, screenY, slot);
  playJudgmentSound(judgment);
}

async function loop() {
  if (!isPlaying) return;

  try {
    const poses = await detector.estimatePoses(webcamVideo, { flipHorizontal: false });
    const videoW = webcamVideo.videoWidth || 1280;
    const videoH = webcamVideo.videoHeight || 720;

    // MIRRORED coordinates are used for SCORING (not raw). MoveNet labels
    // keypoints by true anatomical side regardless of mirroring, so on
    // the raw, un-mirrored webcam frame a camera-facing player's real
    // right shoulder has a *small* x (it appears on the left side of the
    // raw image -- the same reason mirrors flip your reflection). The
    // reference choreography, though, was authored with "right_shoulder"
    // placed at *large* x (screen-right) -- i.e. in "mirror/copy-along"
    // convention, the same convention dance-along and workout videos use
    // so that when you watch the screen and copy what you see, your arm
    // and the video's arm move on the same visual side. Comparing raw
    // MoveNet output against that target therefore compared opposite
    // sides of the body against each other -- correct dancing would
    // score as a bad match. Mirroring first (x -> 1-x, keeping the same
    // keypoint name) puts the live pose into that same "screen-right =
    // your right as you watch" convention as the target, which is also
    // exactly what's drawn on screen and used for zone assignment.
    const rawList = poses.map((p) => normalizeKeypoints(p.keypoints, videoW, videoH));
    const displayList = rawList.map(mirrorKeypoints);

    const slotAssignment = assignPosesToSlots(displayList, players.length);

    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const targetArr = getTargetPoseAtTime(choreography, refVideo.currentTime);
    const targetMap = arrayToMap(targetArr);
    const leniency = DIFFICULTY_LENIENCY[difficulty] ?? 1.0;

    const currentSimilarityBySlot = new Array(players.length).fill(null);
    const currentPosBySlot = new Array(players.length).fill(null);

    for (let i = 0; i < poses.length; i++) {
      const slot = slotAssignment[i];
      if (slot == null) continue;
      const sim = computeSimilarity(displayList[i], targetMap, leniency);
      currentSimilarityBySlot[slot] = sim;

      const hip = displayList[i].left_hip && displayList[i].right_hip
        ? { x: (displayList[i].left_hip.x + displayList[i].right_hip.x) / 2, y: (displayList[i].left_hip.y + displayList[i].right_hip.y) / 2 }
        : { x: 0.5, y: 0.5 };
      currentPosBySlot[slot] = hip;

      drawSkeleton(ctx, displayList[i], overlayCanvas.width, overlayCanvas.height, PLAYER_COLORS_HEX[slot % PLAYER_COLORS_HEX.length]);
    }

    const tickIndex = Math.floor(refVideo.currentTime / JUDGMENT_INTERVAL);
    if (tickIndex !== lastTickIndex && refVideo.currentTime > 0.1) {
      lastTickIndex = tickIndex;
      players.forEach(({ slot }) => {
        const sim = currentSimilarityBySlot[slot];
        const pos = currentPosBySlot[slot] || { x: (slot + 0.5) / players.length, y: 0.5 };
        const judgment = judge(sim);
        recordJudgmentForSlot(slot, judgment, pos.x, pos.y);
      });
    }
  } catch (err) {
    console.error("Detection frame failed", err);
  }

  if (isPlaying) requestAnimationFrame(loop);
}

async function beginGame() {
  beginBtn.disabled = true;
  unlockAudio();
  try {
    await startCamera();
  } catch (err) {
    cameraErrorMsg.textContent = err.message || "Permission was denied or no camera was found.";
    showOnly(cameraError);
    return;
  }

  resizeCanvas();
  await waitForCameraCheckConfirm();
  await runCountdown();

  showOnly(gameplayScreen);
  isPlaying = true;
  lastTickIndex = -1;
  refVideo.currentTime = 0;
  await refVideo.play();
  loop();
}

async function endGame() {
  isPlaying = false;
  refVideo.pause();
  if (webcamVideo.srcObject) {
    webcamVideo.srcObject.getTracks().forEach((t) => t.stop());
  }

  const resultPlayers = players.map(({ profile, slot }) => {
    const st = playerState[slot];
    return {
      profileId: profile.id,
      name: profile.name,
      color: profile.color,
      icon: profile.icon,
      score: st.score,
      perfect: st.perfect,
      great: st.great,
      good: st.good,
      miss: st.miss,
    };
  });

  resultPlayers.forEach((p) => recordResult(p.profileId, song.id, difficulty, p.score));
  await saveHistoryEntry({ songId: song.id, difficulty, players: resultPlayers });
  setLastResults({ songId: song.id, songTitle: song.title, difficulty, players: resultPlayers });

  playResultsFanfare();
  window.location.href = "results.html";
}

refVideo.addEventListener("ended", endGame);
beginBtn.addEventListener("click", beginGame);
quitBtn.addEventListener("click", () => {
  if (confirm("Quit this song? Your progress this round won't be saved.")) {
    isPlaying = false;
    refVideo.pause();
    if (webcamVideo.srcObject) webcamVideo.srcObject.getTracks().forEach((t) => t.stop());
    window.location.href = "songs.html";
  }
});

init().catch((err) => {
  console.error(err);
  loadingStatus.textContent = `Something went wrong: ${err.message}`;
});
