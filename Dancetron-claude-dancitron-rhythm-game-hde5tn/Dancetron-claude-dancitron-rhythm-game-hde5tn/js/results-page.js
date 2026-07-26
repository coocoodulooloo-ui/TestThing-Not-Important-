import "./nav.js";
import { getLastResults, setActivePlayers, getActivePlayers } from "./session.js";
import { getTopScoresForSong } from "./db.js";

const results = getLastResults();
const leaderboardEl = document.getElementById("leaderboard");
const allTimeEl = document.getElementById("all-time-list");
const titleEl = document.getElementById("results-title");
const subtitleEl = document.getElementById("results-subtitle");

if (!results) {
  titleEl.textContent = "No results yet";
  subtitleEl.innerHTML = `Play a song first — <a href="songs.html">pick one here</a>.`;
} else {
  titleEl.textContent = `${results.songTitle} — Results!`;
  subtitleEl.textContent = `Difficulty: ${results.difficulty}`;

  const ranked = [...results.players].sort((a, b) => b.score - a.score);
  const rankClass = (i) => (i === 0 ? "first" : i === 1 ? "second" : i === 2 ? "third" : "");
  const medal = (i) => (i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}`);

  leaderboardEl.innerHTML = ranked
    .map(
      (p, i) => `
    <div class="rank-row ${rankClass(i)}" style="animation-delay:${i * 0.1}s; border-left: 6px solid ${p.color};">
      <div class="rank-number">${medal(i)}</div>
      <div class="avatar" style="background:${p.color};">${p.icon}</div>
      <div class="rank-info">
        <div class="rank-name">${p.name}</div>
        <div class="rank-judgments">
          <span class="perfect">${p.perfect} Perfect</span>
          <span class="great">${p.great} Great</span>
          <span class="good">${p.good} Good</span>
          <span class="miss">${p.miss} Miss</span>
        </div>
      </div>
      <div class="rank-score">${p.score}</div>
    </div>
  `
    )
    .join("");

  getTopScoresForSong(results.songId, 10).then((top) => {
    if (top.length === 0) {
      allTimeEl.innerHTML = `<p class="muted">No history yet.</p>`;
      return;
    }
    allTimeEl.innerHTML = top
      .map(
        (p, i) => `
      <div class="all-time-row">
        <div class="all-time-rank">#${i + 1}</div>
        <div class="avatar" style="background:${p.color}; width:2rem; height:2rem; font-size:1rem;">${p.icon}</div>
        <div>${p.name} <span class="muted">(${p.difficulty})</span></div>
        <div class="all-time-score">${p.score}</div>
      </div>
    `
      )
      .join("");
  });
}

document.getElementById("play-again-btn").addEventListener("click", () => {
  window.location.href = "game.html";
});
document.getElementById("new-song-btn").addEventListener("click", () => {
  window.location.href = "songs.html";
});
document.getElementById("change-players-btn").addEventListener("click", () => {
  window.location.href = "profiles.html";
});
