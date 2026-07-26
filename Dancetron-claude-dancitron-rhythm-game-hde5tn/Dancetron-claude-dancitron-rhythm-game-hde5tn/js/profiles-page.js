import "./nav.js";
import {
  getAllProfiles, createProfile, deleteProfile, AVATAR_ICONS,
} from "./profiles.js";
import { setActivePlayers, getActivePlayers } from "./session.js";

const MAX_PLAYERS = 6;

const grid = document.getElementById("profile-grid");
const iconPicker = document.getElementById("icon-picker");
const nameInput = document.getElementById("new-name");
const createBtn = document.getElementById("create-btn");
const continueBtn = document.getElementById("continue-btn");
const activeCountEl = document.getElementById("active-count");

let selectedIcon = AVATAR_ICONS[0];
let activeIds = new Set(getActivePlayers());

function renderIconPicker() {
  iconPicker.innerHTML = "";
  for (const icon of AVATAR_ICONS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = icon;
    b.className = "secondary";
    b.style.fontSize = "1.4rem";
    b.style.padding = "0.4rem 0.7rem";
    if (icon === selectedIcon) b.style.outline = "3px solid var(--accent)";
    b.addEventListener("click", () => {
      selectedIcon = icon;
      renderIconPicker();
    });
    iconPicker.appendChild(b);
  }
}

function renderProfiles() {
  const profiles = getAllProfiles();
  grid.innerHTML = "";

  if (profiles.length === 0) {
    grid.innerHTML = `<p class="muted">No profiles yet — create the first one below!</p>`;
  }

  for (const p of profiles) {
    const isActive = activeIds.has(p.id);
    const card = document.createElement("div");
    card.className = "card center";
    card.style.cursor = "pointer";
    card.style.border = isActive ? "2px solid var(--accent)" : "2px solid rgba(255,255,255,0.06)";
    card.innerHTML = `
      <div class="avatar lg" style="background:${p.color}; margin:0 auto 0.6rem;">${p.icon}</div>
      <h3 style="margin-bottom:0.2rem;">${escapeHtml(p.name)}</h3>
      <p class="muted" style="margin:0 0 0.6rem;">${p.gamesPlayed || 0} games played</p>
      <span class="badge">${isActive ? "✓ Playing" : "Tap to join"}</span>
    `;
    card.addEventListener("click", (e) => {
      toggleActive(p.id);
    });

    const removeBtn = document.createElement("button");
    removeBtn.textContent = "Delete";
    removeBtn.className = "danger";
    removeBtn.style.marginTop = "0.6rem";
    removeBtn.style.fontSize = "0.8rem";
    removeBtn.style.padding = "0.4rem 0.9rem";
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (confirm(`Delete profile "${p.name}"? This can't be undone.`)) {
        deleteProfile(p.id);
        activeIds.delete(p.id);
        renderProfiles();
        updateContinueState();
      }
    });
    card.appendChild(removeBtn);
    grid.appendChild(card);
  }
}

function toggleActive(id) {
  if (activeIds.has(id)) {
    activeIds.delete(id);
  } else {
    if (activeIds.size >= MAX_PLAYERS) {
      alert(`Dancitron supports up to ${MAX_PLAYERS} players at once.`);
      return;
    }
    activeIds.add(id);
  }
  renderProfiles();
  updateContinueState();
}

function updateContinueState() {
  const n = activeIds.size;
  activeCountEl.textContent = n === 1 ? "1 player selected" : `${n} players selected`;
  continueBtn.disabled = n === 0;
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

createBtn.addEventListener("click", () => {
  const name = nameInput.value.trim();
  if (!name) {
    alert("Enter a name first!");
    return;
  }
  const profiles = getAllProfiles();
  const color = `var(--p${(profiles.length % 6) + 1})`;
  const profile = createProfile({ name, color, icon: selectedIcon });
  nameInput.value = "";
  activeIds.add(profile.id);
  renderProfiles();
  updateContinueState();
});

continueBtn.addEventListener("click", () => {
  setActivePlayers([...activeIds]);
  window.location.href = "songs.html";
});

renderIconPicker();
renderProfiles();
updateContinueState();
