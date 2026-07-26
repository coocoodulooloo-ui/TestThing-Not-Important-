// session.js — tiny sessionStorage helpers for passing state between pages.
// Dancitron is a plain multi-page site (no SPA router), so each screen is a
// full page load; sessionStorage is how "who's playing" and "which song"
// survive the trip from Profile Select -> Song Select -> Gameplay -> Results.

const KEYS = {
  ACTIVE_PLAYERS: "dancitron_session_active_players", // array of profile ids, in slot order
  SELECTED_SONG: "dancitron_session_song", // { songId, difficulty }
  LAST_RESULTS: "dancitron_session_results", // results payload for results.html
};

export function setActivePlayers(profileIds) {
  sessionStorage.setItem(KEYS.ACTIVE_PLAYERS, JSON.stringify(profileIds));
}

export function getActivePlayers() {
  try {
    return JSON.parse(sessionStorage.getItem(KEYS.ACTIVE_PLAYERS)) || [];
  } catch {
    return [];
  }
}

export function setSelectedSong(songId, difficulty) {
  sessionStorage.setItem(KEYS.SELECTED_SONG, JSON.stringify({ songId, difficulty }));
}

export function getSelectedSong() {
  try {
    return JSON.parse(sessionStorage.getItem(KEYS.SELECTED_SONG)) || null;
  } catch {
    return null;
  }
}

export function setLastResults(results) {
  sessionStorage.setItem(KEYS.LAST_RESULTS, JSON.stringify(results));
}

export function getLastResults() {
  try {
    return JSON.parse(sessionStorage.getItem(KEYS.LAST_RESULTS)) || null;
  } catch {
    return null;
  }
}
