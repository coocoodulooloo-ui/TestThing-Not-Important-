# 💃 Dancitron

A browser-based, Just Dance-style rhythm game for **one device, one webcam,
multiple dancers**. Stand in front of the camera, follow the reference
video, and get scored in real time — Perfect / Great / Good / Miss — using
on-device AI pose detection. No server, no accounts, no networking: it's a
static site you can run locally or host for free on GitHub Pages.

Built with plain HTML/CSS/vanilla JS (ES modules) and
[TensorFlow.js](https://www.tensorflow.org/js) + the **MoveNet MultiPose**
model, which can track up to 6 people from a single webcam frame.

---

## Quick start (run it locally)

Browsers block webcam access and ES module imports on `file://` pages, so
you need a local static file server — any one works. From the project root:

```bash
# Option A: Python (usually already installed)
python3 -m http.server 8000

# Option B: Node
npx http-server -p 8000
```

Then open **http://localhost:8000** and click through: Home → Profiles →
Songs → Dance. The bundled "Shoes That Move" song is playable immediately,
no setup needed.

Camera and microphone permissions are per-origin, so `localhost` will
prompt once and remember your choice.

### Running it as a standalone app, not a browser tab

**Opening it from VS Code directly:** this repo includes a ready-made VS
Code task (`.vscode/tasks.json`) that starts a local server and opens
Dancitron in a chrome-less app window (no address bar, no tabs) in one
step:

- Press **Ctrl+Shift+B** (**Cmd+Shift+B** on Mac) — that's VS Code's
  "Run Build Task" shortcut, and this task is set as the default build
  task, so it's the only one that runs.
- Or: **Terminal menu → Run Task… → "Open Dancitron (as App)"**.

That launches Chrome (or Edge/Chromium, whichever is installed) with the
`--app=` flag pointed at the local server — a real, standard browser flag
that opens a minimal window with none of the usual browser UI, so it
looks and feels like its own app rather than a page in a tab. There's
also a **"Stop Dancitron Server"** task (same Run Task menu) to shut down
the background server when you're done. The task assumes `python3` and a
Chrome-family browser are on your `PATH`; if your setup differs, open
`.vscode/tasks.json` and adjust the command for your system.

**Installing it as a real OS-level app (works from any browser, not just
VS Code):** Dancitron is also an installable **Progressive Web App**
(`manifest.webmanifest` + `sw.js`) — install it once and you get a
permanent "Dancitron" icon on your desktop/Start Menu/Applications
folder that opens standalone forever after, independent of VS Code
entirely:

1. Start the local server (above, or the VS Code task) and open the page
   in Chrome or Edge.
2. Look for the **install icon** in the address bar (a monitor-with-arrow
   icon in Chrome/Edge), or open the browser's `⋮` menu and choose
   **"Install Dancitron..."** / **"Apps → Install this site as an app"**.
3. Confirm the install.

Either approach gets you the same result — a standalone window with no
browser chrome. The VS Code task is the faster one-click path *while
developing*; installing the PWA is the better choice once you just want
to *play*, since it no longer depends on VS Code being open at all.

---

## Folder structure

```
/.vscode
  tasks.json            "Open Dancitron (as App)" / "Stop Dancitron
                        Server" -- see "Running it as a standalone app"

/                     Top-level HTML pages (one per screen)
  index.html            Home / menu
  profiles.html         Profile select (Phase 2)
  songs.html             Song select (Phase 3)
  game.html               Live gameplay (Phases 5 & 6)
  results.html             Results / leaderboard (Phase 7)
  choreo-editor.html    Internal dev tool (Phase 4) -- not part of the
                         party-mode flow, used only when authoring songs

/css                   Stylesheets. style.css is the shared "dance party"
                        theme; game.css / results.css / editor.css hold
                        layout specific to those one-off screens.

/js                    All application logic, as ES modules:
  nav.js                 Tiny shared header behavior (active-link highlight)
  session.js              sessionStorage helpers for passing state between
                           pages (who's playing, which song, last results)
  profiles.js              localStorage CRUD for player profiles
  db.js                    IndexedDB wrapper for game history (Phase 2)
  song-loader.js           Fetches data/songs.json + choreography JSON,
                           interpolates target poses by timestamp
  pose-detector.js         Wraps TensorFlow.js pose-detection (MoveNet),
                           keypoint normalization, skeleton drawing
  player-assignment.js     Assigns detected bodies to player slots (Phase 5)
  scoring.js               Similarity math + judgment thresholds (Phase 6)
  audio-feedback.js        Web Audio synthesized sound effects
  *-page.js                Per-page glue code (profiles-page.js, etc.)
  game.js                  Main gameplay orchestrator
  choreo-editor.js         Choreography authoring tool logic
  pwa-register.js          Registers sw.js on every page (installability)

/data
  songs.json             The song catalog (see "Adding a new song" below)
  /choreography           One JSON file per song: target pose keyframes

/assets
  /videos                 Reference dance videos + thumbnails
  /songs                  (reserved for standalone audio, if you ever want
                           a song whose "video" is really just an audio
                           track playing over a static image)
  /icons                  App icons for manifest.webmanifest (see
                           "Running it as a standalone app" above)

manifest.webmanifest    PWA manifest -- lets the game be installed as a
                        standalone app (no browser chrome)
sw.js                   Minimal service worker; required (alongside the
                        manifest) for the browser to allow installing

/vendor                 Vendored TensorFlow.js + pose-detection browser
                        bundles (see "Why vendored, not CDN" below)

/tools
  generate_shoes_that_move.py  The script that generated the bundled
                           "Shoes That Move" song (see "The bundled Shoes
                           That Move song", below) -- not needed to play
                           the game, only if you want to see how it was
                           made or regenerate it
```

---

## How the pieces fit together (the pipeline)

```
reference video  --(choreo-editor.html + MoveNet)-->  choreography JSON
                                                              |
                                                              v
data/songs.json  ------------------------------->  song-loader.js
                                                              |
webcam  --(game.js + MoveNet MultiPose)--> live poses        |
                                                    \         |
                                                     v        v
                                              scoring.js compares them
                                                              |
                                                              v
                                         Perfect / Great / Good / Miss
                                                              |
                                                              v
                                        profiles.js (localStorage) +
                                        db.js (IndexedDB history) +
                                        results.html
```

### Choreography authoring pipeline (Phase 4)

Live scoring needs to know what pose the dancer in the video is making at
every moment — that's what a **choreography JSON file** is. Building one:

1. Open `choreo-editor.html` (linked from the homepage footer — it's an
   internal tool, not part of party mode).
2. Load a reference video file. MoveNet's **SinglePose** model (only one
   dancer to track, so it can be more precise than the multi-person model)
   runs continuously, drawing a live skeleton over whatever frame is
   currently showing, whether playing or paused.
3. Scrub/pause to a moment that represents a "key pose", then click
   **Record Keyframe at Current Time** — this saves `{ timestamp,
   17 keypoints }` into an in-memory list. There's also an **auto-capture**
   toggle that records a keyframe every N seconds automatically while the
   video plays, which is much faster than manually pausing every time.
4. Click **Export JSON** — this downloads a file shaped like:
   ```json
   {
     "songId": "my-new-song",
     "duration": 32.0,
     "keypointNames": ["nose", "left_eye", ..., "right_ankle"],
     "keyframes": [
       { "t": 0.0, "keypoints": [{"x":0.5,"y":0.4,"score":1}, ...] },
       { "t": 0.2, "keypoints": [...] }
     ]
   }
   ```
5. Move that file into `data/choreography/` and point a song's
   `"choreography"` field at it in `data/songs.json`.

At gameplay time, `song-loader.js`'s `getTargetPoseAtTime()` finds the two
keyframes bracketing the current video timestamp and **linearly
interpolates** between them, so the target pose moves smoothly instead of
snapping every time a new keyframe is reached — you don't need a keyframe
for every single frame, just enough to describe the choreography's key
moments (every 0.2–1s is usually plenty).

### The bundled "Shoes That Move" song

**About the audio:** this is a real, original song — written and
performed by the repo owner's family a couple of years ago — used here
with their permission, since they hold the rights to it. It is not a
cover of, or otherwise related to, any commercially released song; using
someone else's copyrighted composition (even a home-recorded cover of it)
in a public repo would be copyright infringement regardless of personal,
non-commercial intent. If you want to swap in a different song, see
"Adding a new song" below — just make sure you actually hold (or have
permission to use) the rights to whatever audio you commit.

**About the choreography:** `tools/generate_shoes_that_move.py` runs
`librosa.beat.beat_track()` on the actual audio to get the song's real
beat timestamps (not an idealized fixed-BPM grid), then choreographs a
real waltz **box step** — the standard beginner ballroom pattern: weight
shifts right-together, then left-together, with a gentle rise-and-fall —
timed to those real beats via forward kinematics, the same technique a
game rigger would use. Every few cycles the arms lift into a turn frame
for variety, which is itself standard ballroom vocabulary, not an
invented gesture. Because the dancer faces the camera head-on, the step's
forward/back component (which wouldn't read on a flat 2D figure anyway)
is expressed as the two things a front-facing camera actually shows:
side-to-side weight transfer and rise/fall. The routine runs for exactly
the length of the song (see "Exact video/audio length" below), and since
the script controls the joint-angle math driving the animation, it dumps
the *exact same coordinates* straight into
`data/choreography/shoes-that-move.json`, so the target poses line up
with the video perfectly, frame for frame.

**About the dancer's look:** the character is a shaded "storybook
illustration" style figure — outlined shapes, cel-shaded highlight/shadow
bands for a sense of volume, a ground shadow, a simple expressive face —
pushed as far toward a realistic adult body proportion and rendering
quality as a procedurally-drawn 2D illustration reasonably can go. It's
deliberately still an illustration, not an attempt at photorealism:
procedurally-rendered "photoreal" humans (without an actual 3D character
rig/asset or real footage to draw from, neither of which this pipeline
has) tend to land in the uncanny valley well before they land anywhere
near "real." If you want a genuinely real-looking dancer, the honest way
to get one is to film an actual person (yourself, a sibling, whoever)
performing a routine and run that footage through `choreo-editor.html`
(see "Choreography authoring pipeline" above) — that video, not a
rendered character, becomes what plays on screen.

You don't need Python/ffmpeg/Pillow/librosa to *play* the game — only to
regenerate this asset (e.g. to swap in a different song):

```bash
python3 tools/generate_shoes_that_move.py /path/to/your/song.m4a
```

### Exact video/audio length

The generator renders however many video frames the song's real duration
needs, then muxes with `ffmpeg -shortest`, so the final clip is trimmed
to the audio's exact length (the bundled song lands within ~2ms). If you
regenerate with your own audio, the same holds: the dance always runs
exactly as long as the song does, however long that is.

---

## Adding a new song

1. **Get a video clip.** Keep it short (30–90 seconds) and compressed —
   see "Keeping the repo small" below. Drop it in `assets/videos/`.
2. **Make a thumbnail.** Any small JPG/PNG works, e.g.:
   ```bash
   ffmpeg -ss 5 -i assets/videos/your-song.mp4 -frames:v 1 assets/videos/your-song-thumb.jpg
   ```
3. **Author the choreography.** Open `choreo-editor.html`, load your video,
   record keyframes (see above), export, and save the result to
   `data/choreography/your-song.json`.
4. **Register it** in `data/songs.json`:
   ```json
   {
     "id": "your-song",
     "title": "Your Song Title",
     "artist": "Artist Name",
     "bpm": 128,
     "durationSec": 45,
     "video": "assets/videos/your-song.mp4",
     "thumbnail": "assets/videos/your-song-thumb.jpg",
     "choreography": "data/choreography/your-song.json",
     "difficulties": ["easy", "medium", "hard"]
   }
   ```
5. Reload `songs.html` — it fetches `data/songs.json` fresh, so your new
   song shows up immediately, thumbnail and all.

**Difficulty** doesn't require separate choreography files today — Easy /
Medium / Hard all use the *same* target poses, just with different
**scoring leniency** (see `DIFFICULTY_LENIENCY` in `js/scoring.js`): Easy
divides the measured pose error by 1.35 before scoring (more forgiving),
Hard by 0.75 (stricter). A natural follow-up, not implemented here, would
be authoring genuinely simplified choreography for Easy mode ("move
complexity" rather than just leniency) — that just means recording a
second, simpler keyframe file and referencing it per-difficulty.

---

## The scoring math, in plain terms

A pose is 17 (x, y) points. You can't compare the live webcam pose to the
target pose using raw coordinates, because someone standing closer to the
camera has a bigger spread of points than someone standing far away, even
performing the identical move. So before comparing, `scoring.js`
normalizes each pose:

1. **Re-center** on the hip midpoint — now it doesn't matter *where on
   screen* the person is standing.
2. **Rescale** by torso length (hip-center to shoulder-center distance) —
   now it doesn't matter *how big* they appear (i.e. how far from the
   camera), because everything is measured in "torso units" instead of
   pixels.

With both poses in this normalized space, it measures the straight-line
distance between each pair of corresponding joints (shoulders, elbows,
wrists, hips, knees, ankles — 12 joints; face points are skipped, they're
noisy and don't matter for "did you do the move"), averages that into one
number (the mean joint error), and converts it to a 0–100 similarity
score. Similarity crosses tunable thresholds
(`JUDGMENT_THRESHOLDS` in `js/scoring.js`) to become a judgment:

| Similarity | Judgment | Points |
|---|---|---|
| ≥ 90 | Perfect | 100 |
| ≥ 75 | Great | 70 |
| ≥ 55 | Good | 40 |
| below / not visible | Miss | 0 |

Judgments are recorded on a fixed tick (`JUDGMENT_INTERVAL` in
`js/game.js`, default every 0.5s) rather than every animation frame, so
the HUD isn't spamming a new judgment 60 times a second.

---

## Multi-person tracking: how player assignment works (Phase 5)

MoveNet MultiPose gives you a list of detected bodies every frame, but not
IDs you can fully trust turn to turn. `player-assignment.js` documents
the tradeoff between two approaches:

- **Left-to-right ordering** (sort bodies by X position, assign
  left→right): dead simple, but two players crossing paths will swap
  slots.
- **Fixed screen zones** (divide the camera view into N equal vertical
  strips, one per active player, and assign each body to whichever zone
  its hip-center falls in): far more stable for beginners, at the cost of
  needing players to roughly stay in "their third of the screen."

Dancitron uses **zones** by default (with left-to-right as a same-file
fallback for the rare case a zone briefly has zero or two people in it),
and draws the zone dividers + labels on screen during gameplay so players
know where to stand.

---

## Why the AI libraries are vendored, not loaded from a CDN

`vendor/tf.min.js` and `vendor/pose-detection.min.js` are the official
TensorFlow.js and `@tensorflow-models/pose-detection` browser bundles,
committed directly into the repo instead of pulled from `jsdelivr`/`unpkg`
at runtime. This keeps the game working fully offline once loaded (true to
the "local, offline-capable" goal) and avoids depending on a third-party
CDN's uptime. They were fetched once via `npm install
@tensorflow/tfjs@4.20.0 @tensorflow-models/pose-detection@2.1.3` and
copied out of `node_modules/*/dist/*.min.js`.

**The MoveNet *model weights* themselves are not vendored** — the
pose-detection library fetches those from Google's TF Hub CDN
(`tfhub.dev` / `storage.googleapis.com`) the first time a page needs them,
then the browser's HTTP cache keeps them around. That means the very
first time you play (or use the choreo editor) on a given browser, an
internet connection is needed for that one model download — after that,
everything (webcam capture, pose inference, scoring) runs 100% locally
with no data leaving the device. If you want a fully self-contained
offline bundle, download the model files it requests from
`https://tfhub.dev/google/tfjs-model/movenet/multipose/lightning/1` and
`.../singlepose/lightning/4`, put them under `vendor/movenet/`, and pass
`{ modelUrl: "vendor/movenet/.../model.json" }` into
`poseDetection.createDetector` in `js/pose-detector.js`.

---

## Keeping the repo small (video guidelines)

GitHub (and GitHub Pages) work best with small repos. For any video you
add to `assets/videos/`:

- **Keep clips short**: 30–90 seconds is plenty for a dance round.
- **Cap resolution at 960×540 or 1280×720** — this is a background video
  people glance at while dancing, not a movie.
- **Re-encode with a reasonable CRF**, e.g.:
  ```bash
  ffmpeg -i your-raw-clip.mov -vf scale=960:540 -c:v libx264 -crf 26 \
    -preset veryfast -c:a aac -b:a 96k assets/videos/your-song.mp4
  ```
  The bundled "Shoes That Move" song (93s, 960×540) comes out to about
  3.3MB with these settings — a good ballpark to aim for per minute of
  song.
- Avoid committing raw/unedited source footage; `.gitignore` already
  excludes a few common raw formats (`.mov`, `.avi`, `.mkv`) and an
  `assets/videos/_raw/` folder you can use as a local-only scratch space
  for originals before you compress them down.

---

## Deploying to GitHub Pages

1. Push this repository to GitHub (it's a plain static site — no build
   step, nothing to compile).
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a
   branch**.
4. Pick your default branch (e.g. `main`) and the **`/ (root)`** folder,
   then **Save**.
5. GitHub will publish the site at
   `https://<your-username>.github.io/<repo-name>/` within a minute or two
   (check the **Actions** tab for the "pages build and deployment" run).
6. Because all paths in this project are relative (`css/style.css`,
   `data/songs.json`, etc.), it works whether the site is served from the
   domain root or a `/<repo-name>/` subpath — no config changes needed.

That's it — no server, no environment variables, no secrets. Camera access
requires HTTPS (or `localhost`), and GitHub Pages serves everything over
HTTPS by default, so webcam permission prompts work correctly once
deployed.

---

## Browser requirements

- A modern browser with WebGL (for TensorFlow.js's GPU-accelerated
  backend) and `getUserMedia` (webcam) support — recent Chrome, Edge,
  Firefox, or Safari all work.
- Camera permission is requested once, on the "Get Ready" screen of
  `game.html`, right before a round starts (not on every page load).

### Getting your whole body in frame

After the camera starts, Dancitron shows you your own live feed on a
"Can we see you?" check screen before the countdown begins, specifically
so you can confirm you're fully in frame (head to feet) before dancing
starts. How much of your body actually fits in the shot is determined by
where the webcam is physically pointed and how far back you stand from
it — no software setting can add field of view a webcam's lens doesn't
have. If you're cut off:
- **Stand further back** from the camera — this has the biggest effect.
- **Angle the webcam down** if it's adjustable (e.g. propped up rather
  than laptop-built-in), so it's pointed more toward the floor.
- **Prop the laptop/camera up higher** (on a stack of books, a shelf,
  etc.) so its downward-tilted view covers more of the room vertically.
On the gameplay screen itself, the camera view uses "contain" framing
(never crops what the camera captured — you may see letterboxing instead,
which is the right tradeoff over cutting off feet or heads).
