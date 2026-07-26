// profiles.js — local player profiles stored in localStorage. No accounts,
// no passwords: a "profile" is just a name + a color/icon so the game can
// tell players apart and remember scores. Anyone can pick/edit any profile
// on the shared device — that's intentional for a local party game.

const STORAGE_KEY = "dancitron_profiles";

export const AVATAR_ICONS = ["🦄", "🐸", "🦊", "🐙", "🐼", "🦖", "🐵", "🦁", "🐨", "🐧", "🦋", "🌟"];
export const AVATAR_COLORS = [
  "var(--p1)", "var(--p2)", "var(--p3)", "var(--p4)", "var(--p5)", "var(--p6)",
];

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error("Failed to read profiles from localStorage", e);
    return [];
  }
}

function writeAll(profiles) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
}

export function getAllProfiles() {
  return readAll();
}

export function getProfile(id) {
  return readAll().find((p) => p.id === id) || null;
}

export function createProfile({ name, color, icon }) {
  const profiles = readAll();
  const profile = {
    id: crypto.randomUUID(),
    name: name.trim().slice(0, 20) || "Dancer",
    color: color || AVATAR_COLORS[profiles.length % AVATAR_COLORS.length],
    icon: icon || AVATAR_ICONS[profiles.length % AVATAR_ICONS.length],
    gamesPlayed: 0,
    bestScores: {}, // { [songId]: { [difficulty]: number } }
    createdAt: Date.now(),
  };
  profiles.push(profile);
  writeAll(profiles);
  return profile;
}

export function updateProfile(id, changes) {
  const profiles = readAll();
  const idx = profiles.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  profiles[idx] = { ...profiles[idx], ...changes };
  writeAll(profiles);
  return profiles[idx];
}

export function deleteProfile(id) {
  writeAll(readAll().filter((p) => p.id !== id));
}

/** Call at the end of a round to bump games-played and best-score records. */
export function recordResult(id, songId, difficulty, score) {
  const profiles = readAll();
  const p = profiles.find((pr) => pr.id === id);
  if (!p) return;
  p.gamesPlayed = (p.gamesPlayed || 0) + 1;
  p.bestScores = p.bestScores || {};
  p.bestScores[songId] = p.bestScores[songId] || {};
  const prevBest = p.bestScores[songId][difficulty] || 0;
  p.bestScores[songId][difficulty] = Math.max(prevBest, score);
  writeAll(profiles);
}

export function getBestScore(id, songId, difficulty) {
  const p = getProfile(id);
  return p?.bestScores?.[songId]?.[difficulty] ?? 0;
}
