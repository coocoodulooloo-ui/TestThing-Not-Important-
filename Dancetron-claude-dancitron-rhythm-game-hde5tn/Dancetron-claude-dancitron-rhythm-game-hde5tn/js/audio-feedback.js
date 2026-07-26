// audio-feedback.js — short synthesized sound effects using the Web Audio
// API. No sound files to download/host: every blip here is a couple of
// oscillator tones, which keeps the repo tiny and works fully offline.

let ctx = null;

function getCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
}

/** Must be called from a user gesture (a click) before any sound will play. */
export function unlockAudio() {
  const c = getCtx();
  if (c.state === "suspended") c.resume();
}

function tone(freq, startTime, duration, { type = "sine", gain = 0.2 } = {}) {
  const c = getCtx();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  g.gain.setValueAtTime(0, startTime);
  g.gain.linearRampToValueAtTime(gain, startTime + 0.01);
  g.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
  osc.connect(g).connect(c.destination);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

const JUDGMENT_SOUNDS = {
  perfect: (t) => { tone(1046.5, t, 0.18, { gain: 0.25 }); tone(1568, t + 0.03, 0.18, { gain: 0.2 }); },
  great: (t) => { tone(880, t, 0.15, { gain: 0.22 }); },
  good: (t) => { tone(659, t, 0.12, { gain: 0.18 }); },
  miss: (t) => { tone(160, t, 0.2, { type: "sawtooth", gain: 0.12 }); },
};

export function playJudgmentSound(judgment) {
  const c = getCtx();
  const fn = JUDGMENT_SOUNDS[judgment];
  if (fn) fn(c.currentTime);
}

/** Descending-then-rising countdown beep: 3, 2, 1, GO! */
export function playCountdownBeep(isGo = false) {
  const c = getCtx();
  tone(isGo ? 1200 : 700, c.currentTime, isGo ? 0.35 : 0.15, { gain: 0.25 });
}

export function playResultsFanfare() {
  const c = getCtx();
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, i) => tone(freq, c.currentTime + i * 0.12, 0.25, { gain: 0.22 }));
}
