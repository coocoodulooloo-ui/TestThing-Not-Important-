// db.js — IndexedDB wrapper for data that's too large/plentiful for
// localStorage: the full history of every round ever played. Profiles and
// "best score per song" live in localStorage (js/profiles.js) since those
// are small; this is the append-only log everything else can be rebuilt
// from, so it's the natural fit for IndexedDB.
//
// Record shape stored in the "history" object store:
// {
//   id: <auto-increment>,
//   songId: string,
//   difficulty: "easy" | "medium" | "hard",
//   playedAt: <epoch ms>,
//   players: [
//     { profileId, name, color, icon, score, perfect, great, good, miss }
//   ]
// }

const DB_NAME = "dancitron";
const DB_VERSION = 1;
const STORE = "history";

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        store.createIndex("songId", "songId", { unique: false });
        store.createIndex("playedAt", "playedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

/** Save one completed round to history. Returns the new record's id. */
export async function saveHistoryEntry(entry) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const req = tx.objectStore(STORE).add({ ...entry, playedAt: Date.now() });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** All history entries for a given song, newest first. */
export async function getHistoryForSong(songId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const idx = tx.objectStore(STORE).index("songId");
    const req = idx.getAll(songId);
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.playedAt - a.playedAt));
    req.onerror = () => reject(req.error);
  });
}

/** Every history entry, newest first (used for an all-time stats view). */
export async function getAllHistory() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.playedAt - a.playedAt));
    req.onerror = () => reject(req.error);
  });
}

/** Top N individual player scores for a song, across all past rounds. */
export async function getTopScoresForSong(songId, limit = 10) {
  const entries = await getHistoryForSong(songId);
  const flat = [];
  for (const entry of entries) {
    for (const p of entry.players) {
      flat.push({ ...p, difficulty: entry.difficulty, playedAt: entry.playedAt });
    }
  }
  flat.sort((a, b) => b.score - a.score);
  return flat.slice(0, limit);
}
