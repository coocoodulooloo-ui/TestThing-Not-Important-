import "./nav.js";
import { getSongCatalog } from "./song-loader.js";
import { getAllProfiles } from "./profiles.js";
import { getActivePlayers, setSelectedSong } from "./session.js";

const songGrid = document.getElementById("song-grid");
const playersSummary = document.getElementById("players-summary");
const diffPicker = document.getElementById("difficulty-picker");
const startBtn = document.getElementById("start-btn");

let selectedSongId = null;
let selectedDifficulty = "medium";

function renderPlayersSummary() {
  const ids = getActivePlayers();
  if (ids.length === 0) {
    playersSummary.innerHTML = `No players selected — <a href="profiles.html">go pick players first</a>.`;
    return;
  }
  const all = getAllProfiles();
  const names = ids.map((id) => all.find((p) => p.id === id)?.name).filter(Boolean);
  playersSummary.textContent = `Playing: ${names.join(", ")}`;
}

function difficultyBadgeClass(d) {
  return d === "easy" ? "easy" : d === "hard" ? "hard" : "medium";
}

async function renderSongs() {
  const catalog = await getSongCatalog();
  songGrid.innerHTML = "";
  for (const song of catalog.songs) {
    const card = document.createElement("div");
    card.className = "card";
    card.style.cursor = "pointer";
    card.dataset.songId = song.id;
    card.innerHTML = `
      <img src="${song.thumbnail}" alt="${song.title}" style="width:100%; border-radius:12px; display:block; margin-bottom:0.8rem;" />
      <h3 style="margin-bottom:0.2rem;">${song.title}</h3>
      <p class="muted" style="margin:0 0 0.5rem;">${song.artist} · ${song.bpm} BPM</p>
      <div class="flex gap wrap">
        ${song.difficulties.map((d) => `<span class="badge ${difficultyBadgeClass(d)}">${d}</span>`).join("")}
      </div>
    `;
    card.addEventListener("click", () => selectSong(song.id, card));
    songGrid.appendChild(card);
  }
  if (catalog.songs.length > 0) selectSong(catalog.songs[0].id, songGrid.firstElementChild);
}

function selectSong(songId, cardEl) {
  selectedSongId = songId;
  [...songGrid.children].forEach((c) => (c.style.outline = ""));
  if (cardEl) cardEl.style.outline = "3px solid var(--accent)";
  updateStartState();
}

function selectDifficulty(diff) {
  selectedDifficulty = diff;
  [...diffPicker.children].forEach((b) => {
    b.classList.toggle("accent2", b.dataset.diff === diff);
    b.classList.toggle("secondary", b.dataset.diff !== diff);
  });
  updateStartState();
}

function updateStartState() {
  startBtn.disabled = !selectedSongId || getActivePlayers().length === 0;
}

diffPicker.querySelectorAll("button").forEach((b) => {
  b.addEventListener("click", () => selectDifficulty(b.dataset.diff));
});

startBtn.addEventListener("click", () => {
  setSelectedSong(selectedSongId, selectedDifficulty);
  window.location.href = "game.html";
});

renderPlayersSummary();
selectDifficulty("medium");
renderSongs();
