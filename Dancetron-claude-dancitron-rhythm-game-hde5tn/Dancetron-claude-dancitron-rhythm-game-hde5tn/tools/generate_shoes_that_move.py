#!/usr/bin/env python3
"""
Generates the bundled "Shoes That Move" song for Dancitron.

The audio is a real, original recording (see README.md "About the bundled
Shoes That Move song" for provenance) -- this script analyzes its actual
beat timing with librosa and choreographs a real waltz box step to it, so
the dancer's steps land on the song's real beats instead of an arbitrary
metronome grid.

Why a "box step": it's the standard beginner waltz pattern -- weight
shifts right-side-together, then left-side-together, with a gentle
rise-and-fall -- real, danceable, teachable technique, not an invented
pose sequence. Because the character faces the camera head-on, the
step's forward/back component (which wouldn't read on a flat 2D figure
anyway) is expressed as the two visible components a front-facing camera
actually shows: side-to-side weight transfer and rise/fall. Every few
cycles the arms lift into a turn frame for a bit of visual variety, which
is itself standard ballroom vocabulary, not an ad-libbed gesture.

Pipeline:
  1. librosa.beat.beat_track()   -> real beat timestamps from the source
                                     audio (not an idealized BPM grid).
  2. box_step_pose_at(t)         -> forward-kinematics pose, interpolating
                                     between named box-step anchors keyed
                                     to consecutive real beat timestamps.
  3. render_frame()              -> PIL draws one shaded, proportioned
                                     "storybook illustration" dancer --
                                     stylized rather than photoreal (see
                                     README for why procedural photo-
                                     realism isn't attempted).
  4. frames + source audio -> ffmpeg -> assets/videos/shoes-that-move.mp4
  5. box_step_pose_at() sampled @ 10Hz -> data/choreography/shoes-that-move.json

Run:  python3 tools/generate_shoes_that_move.py <path-to-source-audio>
"""
import bisect
import json
import math
import os
import shutil
import subprocess
import sys

import librosa
import numpy as np
from PIL import Image, ImageDraw

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
W, H = 960, 540
FPS = 30

OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRAMES_DIR = "/tmp/dancitron_shoes_frames"
VIDEO_OUT = os.path.join(OUT_DIR, "assets", "videos", "shoes-that-move.mp4")
THUMB_OUT = os.path.join(OUT_DIR, "assets", "videos", "shoes-that-move-thumb.jpg")
CHOREO_OUT = os.path.join(OUT_DIR, "data", "choreography", "shoes-that-move.json")

KEYPOINT_NAMES = [
    "nose", "left_eye", "right_eye", "left_ear", "right_ear",
    "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
    "left_wrist", "right_wrist", "left_hip", "right_hip",
    "left_knee", "right_knee", "left_ankle", "right_ankle",
]

# ---------------------------------------------------------------------------
# Rig proportions (torso units) -- adjusted toward realistic adult body
# proportions (roughly 7.5 head-heights tall) rather than a stylized
# "big head" cartoon ratio.
# ---------------------------------------------------------------------------
TORSO_LEN = 1.0
HEAD_R = 0.17
NECK = 0.12
SHOULDER_HALF_W = 0.24
HIP_HALF_W = 0.16
UPPER_ARM = 0.58
FOREARM = 0.52
UPPER_LEG = 0.72
LOWER_LEG = 0.68
PIXELS_PER_UNIT = 0.145
BASE_HIP_Y = 0.53
BASE_HIP_X = 0.5


def rot(vec, angle):
    c, s = math.cos(angle), math.sin(angle)
    x, y = vec
    return (x * c - y * s, x * s + y * c)


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def scale(a, k):
    return (a[0] * k, a[1] * k)


def ease(p):
    return p * p * (3 - 2 * p)


def lerp_params(a, b, frac):
    keys = set(a) | set(b)
    return {k: a.get(k, 0.0) + (b.get(k, 0.0) - a.get(k, 0.0)) * frac for k in keys}


def build_skeleton(params):
    hip_center = (BASE_HIP_X + params.get("hip_x", 0.0) * PIXELS_PER_UNIT * 2,
                  BASE_HIP_Y + params.get("hip_y", 0.0))
    lean = params.get("lean", 0.0)
    up_vec = rot((0, -1), lean)
    shoulder_center = add(hip_center, scale(up_vec, TORSO_LEN * PIXELS_PER_UNIT))
    side_vec = rot((1, 0), lean)

    l_shoulder = add(shoulder_center, scale(side_vec, -SHOULDER_HALF_W * PIXELS_PER_UNIT))
    r_shoulder = add(shoulder_center, scale(side_vec, SHOULDER_HALF_W * PIXELS_PER_UNIT))
    l_hip = add(hip_center, scale(side_vec, -HIP_HALF_W * PIXELS_PER_UNIT))
    r_hip = add(hip_center, scale(side_vec, HIP_HALF_W * PIXELS_PER_UNIT))

    neck = add(shoulder_center, scale(up_vec, NECK * PIXELS_PER_UNIT))
    nose = add(neck, scale(up_vec, HEAD_R * 0.9 * PIXELS_PER_UNIT))
    eye_off = scale(side_vec, HEAD_R * 0.35 * PIXELS_PER_UNIT)
    l_eye = add(nose, eye_off)
    r_eye = add(nose, scale(eye_off, -1))
    ear_off = scale(side_vec, HEAD_R * 0.7 * PIXELS_PER_UNIT)
    l_ear = add(neck, ear_off)
    r_ear = add(neck, scale(ear_off, -1))

    def limb(origin, shoulder_angle, elbow_angle, upper_len, lower_len, mirror):
        m = -1 if mirror else 1
        dir1 = rot((0, 1), shoulder_angle * m)
        mid = add(origin, scale(dir1, upper_len * PIXELS_PER_UNIT))
        dir2 = rot(dir1, elbow_angle * m)
        end = add(mid, scale(dir2, lower_len * PIXELS_PER_UNIT))
        return mid, end

    l_elbow, l_wrist = limb(l_shoulder, params["l_sh"], params["l_el"], UPPER_ARM, FOREARM, mirror=False)
    r_elbow, r_wrist = limb(r_shoulder, params["r_sh"], params["r_el"], UPPER_ARM, FOREARM, mirror=True)
    l_knee, l_ankle = limb(l_hip, params["l_hip"], params["l_kn"], UPPER_LEG, LOWER_LEG, mirror=False)
    r_knee, r_ankle = limb(r_hip, params["r_hip"], params["r_kn"], UPPER_LEG, LOWER_LEG, mirror=True)

    return {
        "nose": nose, "left_eye": l_eye, "right_eye": r_eye,
        "left_ear": l_ear, "right_ear": r_ear,
        "left_shoulder": l_shoulder, "right_shoulder": r_shoulder,
        "left_elbow": l_elbow, "right_elbow": r_elbow,
        "left_wrist": l_wrist, "right_wrist": r_wrist,
        "left_hip": l_hip, "right_hip": r_hip,
        "left_knee": l_knee, "right_knee": r_knee,
        "left_ankle": l_ankle, "right_ankle": r_ankle,
    }


# ---------------------------------------------------------------------------
# Choreography: a real waltz box step (6 counts), danced to the song's
# actual detected beats. Arms hold a steady "frame" (as real ballroom
# technique does -- the legs and rise/fall do the dancing, not flailing
# arms), with a turn variant for variety every few cycles.
# ---------------------------------------------------------------------------
BASE_FRAME = dict(l_sh=0.5, r_sh=-1.1, l_el=0.35, r_el=0.3)
TURN_FRAME = dict(l_sh=-1.7, r_sh=-1.4, l_el=0.2, r_el=0.3)
BOW_POSE = dict(hip_x=0.0, hip_y=0.02, lean=0.35, l_sh=0.5, r_sh=-1.0, l_el=0.3, r_el=0.4,
                 l_hip=0.05, r_hip=-0.05, l_kn=0.15, r_kn=0.15)
FINALE_POSE = dict(hip_x=0.0, hip_y=-0.06, lean=0.0, l_sh=-2.0, r_sh=2.2, l_el=0.1, r_el=-0.2,
                    l_hip=0.28, r_hip=-0.15, l_kn=0.1, r_kn=0.2)

# Box step anchors, counts 1-6 (leg/hip/body only -- arms come from the
# frame in effect for that cycle).
BOX_STEPS = [
    dict(hip_x=0.09, hip_y=-0.05, l_hip=0.15, r_hip=-0.08, l_kn=0.45, r_kn=0.12),   # 1: weight right, rising
    dict(hip_x=-0.09, hip_y=-0.07, l_hip=-0.08, r_hip=0.15, l_kn=0.12, r_kn=0.42),  # 2: weight left, rise peak
    dict(hip_x=0.0, hip_y=0.05, l_hip=0.05, r_hip=-0.05, l_kn=0.22, r_kn=0.22),     # 3: close, lower
    dict(hip_x=-0.09, hip_y=-0.05, l_hip=-0.08, r_hip=0.15, l_kn=0.12, r_kn=0.45),  # 4: weight left, rising
    dict(hip_x=0.09, hip_y=-0.07, l_hip=0.15, r_hip=-0.08, l_kn=0.42, r_kn=0.12),   # 5: weight right, rise peak
    dict(hip_x=0.0, hip_y=0.05, l_hip=-0.05, r_hip=0.05, l_kn=0.22, r_kn=0.22),     # 6: close, lower
]

TURN_CYCLE_EVERY = 5  # every 5th box-step cycle uses the turn frame + a lean sway


def anchor_pose(beat_index):
    """Full params (legs+body+arms) for the anchor at a given beat index."""
    cycle = beat_index // 6
    count = beat_index % 6
    leg_body = dict(BOX_STEPS[count])
    is_turn_cycle = (cycle + 1) % TURN_CYCLE_EVERY == 0
    frame = TURN_FRAME if is_turn_cycle else BASE_FRAME
    params = {**leg_body, **frame}
    if is_turn_cycle:
        params["lean"] = 0.18 * math.sin(count / 6 * 2 * math.pi)
    else:
        params["lean"] = 0.0
    return params


def make_pose_lookup(beat_times, duration):
    """Returns pose_at(t): a function driving the dancer entirely off the
    song's real beat timestamps, with a short bow before the first beat
    and a held flourish after the last one."""

    def pose_at(t):
        if t <= beat_times[0]:
            frac = ease(max(0.0, t / beat_times[0])) if beat_times[0] > 0 else 1.0
            return build_skeleton(lerp_params(BOW_POSE, {**anchor_pose(0), **BASE_FRAME, "lean": 0.0}, frac))
        if t >= beat_times[-1]:
            tail = duration - beat_times[-1]
            frac = ease(min(1.0, (t - beat_times[-1]) / tail)) if tail > 0 else 1.0
            last_anchor = anchor_pose(len(beat_times) - 1)
            return build_skeleton(lerp_params(last_anchor, FINALE_POSE, frac))

        idx = bisect.bisect_right(beat_times, t) - 1
        idx = max(0, min(idx, len(beat_times) - 2))
        t0, t1 = beat_times[idx], beat_times[idx + 1]
        frac = ease((t - t0) / (t1 - t0)) if t1 > t0 else 0.0
        a, b = anchor_pose(idx), anchor_pose(idx + 1)
        return build_skeleton(lerp_params(a, b, frac))

    return pose_at


# ---------------------------------------------------------------------------
# Rendering: shaded "storybook illustration" character. Cel-shaded bands
# (highlight / mid / shadow tones per shape) fake soft volume cheaply
# across thousands of frames, rather than attempting per-pixel gradients.
# Deliberately stylized, not photoreal -- see README for why.
# ---------------------------------------------------------------------------
SKIN = (230, 180, 138)
SKIN_MID = (214, 161, 120)
SKIN_SHADE = (190, 138, 101)
OUTLINE = (64, 42, 34)
BG_TOP = (24, 12, 42)
BG_BOTTOM = (78, 22, 54)

OUTFIT = (32, 84, 116)
OUTFIT_MID = (24, 66, 92)
OUTFIT_SHADE = (16, 48, 68)
HAIR = (61, 38, 22)
HAIR_MID = (48, 29, 16)
HAIR_SHADE = (36, 21, 11)
LEG = (38, 36, 52)
LEG_MID = (29, 27, 41)
LEG_SHADE = (21, 19, 31)
SHADOW_COLOR = (10, 4, 16)


def lerp_color(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))


def hsv_to_rgb(h, s, v):
    h = (h / 60.0) % 6
    i = int(h)
    f = h - i
    p = v * (1 - s)
    q = v * (1 - f * s)
    t_ = v * (1 - (1 - f) * s)
    r, g, b = [(v, t_, p), (q, v, p), (p, v, t_), (p, q, v), (t_, p, v), (v, p, q)][i]
    return (int(r * 255), int(g * 255), int(b * 255))


def draw_limb_shaded(draw, a, b, width, light, mid, shade, outline=OUTLINE):
    """A limb drawn as three offset strokes (highlight/mid/shadow) instead
    of one flat color -- a cheap cel-shading trick that reads as rounded
    3D form rather than a flat cutout."""
    ax, ay = a[0] * W, a[1] * H
    bx, by = b[0] * W, b[1] * H
    draw.line([(ax, ay), (bx, by)], fill=outline, width=width + 4)
    draw.line([(ax, ay), (bx, by)], fill=mid, width=width)
    # perpendicular offset for the highlight/shadow bands
    dx, dy = bx - ax, by - ay
    length = math.hypot(dx, dy) or 1
    px, py = -dy / length, dx / length
    off = width * 0.28
    draw.line([(ax + px * off, ay + py * off), (bx + px * off, by + py * off)], fill=light, width=max(2, int(width * 0.5)))
    draw.line([(ax - px * off, ay - py * off), (bx - px * off, by - py * off)], fill=shade, width=max(2, int(width * 0.45)))
    r = width / 2
    draw.ellipse([ax - r, ay - r, ax + r, ay + r], fill=mid)
    draw.ellipse([bx - r, by - r, bx + r, by + r], fill=mid)


def draw_character(draw, kp):
    def P(name):
        return (kp[name][0] * W, kp[name][1] * H)

    shoulder_mid = ((P("left_shoulder")[0] + P("right_shoulder")[0]) / 2,
                    (P("left_shoulder")[1] + P("right_shoulder")[1]) / 2)
    hip_mid = ((P("left_hip")[0] + P("right_hip")[0]) / 2,
               (P("left_hip")[1] + P("right_hip")[1]) / 2)
    facing_right = (P("right_shoulder")[0] - P("left_shoulder")[0]) > 0

    # Ground shadow (grounds the figure, adds depth)
    ankle_mid = ((P("left_ankle")[0] + P("right_ankle")[0]) / 2, max(P("left_ankle")[1], P("right_ankle")[1]))
    shadow_w = abs(P("left_ankle")[0] - P("right_ankle")[0]) + 46
    draw.ellipse([ankle_mid[0] - shadow_w / 2, ankle_mid[1] - 8, ankle_mid[0] + shadow_w / 2, ankle_mid[1] + 12],
                 fill=SHADOW_COLOR)

    # Legs
    leg_w = 18
    draw_limb_shaded(draw, kp["left_hip"], kp["left_knee"], leg_w, LEG_MID, LEG, LEG_SHADE)
    draw_limb_shaded(draw, kp["left_knee"], kp["left_ankle"], leg_w - 2, LEG_MID, LEG, LEG_SHADE)
    draw_limb_shaded(draw, kp["right_hip"], kp["right_knee"], leg_w, LEG_MID, LEG, LEG_SHADE)
    draw_limb_shaded(draw, kp["right_knee"], kp["right_ankle"], leg_w - 2, LEG_MID, LEG, LEG_SHADE)
    for ankle in ("left_ankle", "right_ankle"):
        ax, ay = P(ankle)
        draw.ellipse([ax - 11, ay - 5, ax + 11, ay + 10], fill=(42, 28, 22), outline=OUTLINE, width=2)

    # Torso: tapered polygon (shoulder-width at top, narrower at waist) for
    # a more anatomical silhouette than a straight-sided rectangle.
    waist_l = (hip_mid[0] * 0.35 + P("left_hip")[0] * 0.65, hip_mid[1] * 0.4 + P("left_shoulder")[1] * 0.6)
    waist_r = (hip_mid[0] * 0.35 + P("right_hip")[0] * 0.65, hip_mid[1] * 0.4 + P("right_shoulder")[1] * 0.6)
    torso_poly = [P("left_shoulder"), P("right_shoulder"), waist_r, P("right_hip"), P("left_hip"), waist_l]
    draw.polygon(torso_poly, fill=OUTFIT_MID, outline=OUTLINE, width=3)
    shade_poly = [shoulder_mid, P("right_shoulder"), waist_r, P("right_hip"), hip_mid] if facing_right else \
                 [shoulder_mid, P("left_shoulder"), waist_l, P("left_hip"), hip_mid]
    draw.polygon(shade_poly, fill=OUTFIT_SHADE)
    light_poly = [shoulder_mid, P("left_shoulder") if facing_right else P("right_shoulder"), hip_mid]
    draw.polygon(light_poly, fill=OUTFIT)
    draw.line([shoulder_mid, hip_mid], fill=OUTLINE, width=2)

    # Arms (on top of torso)
    arm_w = 15
    draw_limb_shaded(draw, kp["left_shoulder"], kp["left_elbow"], arm_w, OUTFIT, OUTFIT_MID, OUTFIT_SHADE)
    draw_limb_shaded(draw, kp["left_elbow"], kp["left_wrist"], arm_w - 3, SKIN, SKIN_MID, SKIN_SHADE)
    draw_limb_shaded(draw, kp["right_shoulder"], kp["right_elbow"], arm_w, OUTFIT, OUTFIT_MID, OUTFIT_SHADE)
    draw_limb_shaded(draw, kp["right_elbow"], kp["right_wrist"], arm_w - 3, SKIN, SKIN_MID, SKIN_SHADE)
    for wrist in ("left_wrist", "right_wrist"):
        wx, wy = P(wrist)
        draw.ellipse([wx - 7, wy - 7, wx + 7, wy + 7], fill=SKIN_MID, outline=OUTLINE, width=2)

    # Neck + head
    head_r = H * HEAD_R * 0.42
    head_center = (shoulder_mid[0], shoulder_mid[1] - head_r * 1.85)
    draw.line([shoulder_mid, head_center], fill=SKIN_MID, width=int(head_r * 0.7))

    # Hair back layer
    hair_poly = [
        (head_center[0] - head_r * 1.15, head_center[1] - head_r * 0.1),
        (head_center[0] + head_r * 1.15, head_center[1] - head_r * 0.1),
        (head_center[0] + head_r * 1.0, head_center[1] - head_r * 1.15),
        (head_center[0] - head_r * 1.0, head_center[1] - head_r * 1.15),
    ]
    draw.polygon(hair_poly, fill=HAIR_MID, outline=OUTLINE, width=2)
    draw.polygon([
        (head_center[0], head_center[1] - head_r * 1.2),
        (head_center[0] + head_r * 0.55, head_center[1] - head_r * 0.95),
        (head_center[0] - head_r * 0.55, head_center[1] - head_r * 0.95),
    ], fill=HAIR)
    draw.polygon([
        (head_center[0] - head_r * 0.9, head_center[1] - head_r * 0.5),
        (head_center[0] - head_r * 0.6, head_center[1] - head_r * 1.0),
        (head_center[0] - head_r * 0.3, head_center[1] - head_r * 0.7),
    ], fill=HAIR_SHADE)

    # Face -- kept simple and warm on purpose. An earlier version gave this
    # character "realistic" eyes (white sclera + dark pupil + catchlight)
    # and a distinct patch of cheek shading; combined with an otherwise
    # cartoon-proportioned head, that read as uncanny rather than lifelike
    # (mixing a realistic eye render with a stylized face is a classic
    # uncanny-valley trap). Simple, friendly eyes and no harsh facial
    # shading patch keeps it warm and clearly a friendly illustration --
    # the more realistic body proportions/shading do the "not a stick
    # figure" work instead, without the face tipping into creepy.
    draw.ellipse([head_center[0] - head_r, head_center[1] - head_r,
                  head_center[0] + head_r, head_center[1] + head_r], fill=SKIN_MID, outline=OUTLINE, width=2)

    eye_y = head_center[1] - head_r * 0.03
    for dx in (-0.36, 0.36):
        ex = head_center[0] + dx * head_r
        # soft brow, a gentle arc rather than a stern straight line
        draw.arc([ex - 6, eye_y - 11, ex + 6, eye_y - 3], start=200, end=340, fill=HAIR_SHADE, width=2)
        # a simple warm, friendly eye -- no white sclera, no catchlight
        draw.ellipse([ex - 3, eye_y - 3.4, ex + 3, eye_y + 3.4], fill=(58, 36, 28))
        draw.ellipse([ex - 1.1, eye_y - 1.8, ex + 0.4, eye_y - 0.6], fill=(120, 88, 74))  # soft highlight, not stark white
    draw.arc([head_center[0] - head_r * 0.3, eye_y + head_r * 0.18,
              head_center[0] + head_r * 0.3, eye_y + head_r * 0.52],
             start=15, end=165, fill=(150, 90, 80), width=3)
    for dx in (-0.5, 0.5):
        bx = head_center[0] + dx * head_r
        by = head_center[1] + head_r * 0.28
        draw.ellipse([bx - 5, by - 3.5, bx + 5, by + 3.5], fill=(226, 155, 145))

    cx, cy = head_center[0] - head_r * 0.85, head_center[1] - head_r * 1.05
    draw.line([(cx, cy), (cx - 9, cy - 20)], fill=(190, 45, 60), width=3)


def render_frame(t, kp):
    img = Image.new("RGB", (W, H))
    for y in range(H):
        col = lerp_color(BG_TOP, BG_BOTTOM, y / H)
        ImageDraw.Draw(img).line([(0, y), (W, y)], fill=col)
    draw = ImageDraw.Draw(img)

    floor_y = int(H * 0.94)
    draw.line([(0, floor_y), (W, floor_y)], fill=(16, 7, 26), width=3)

    beat_phase = t % 1.0
    pulse = 0.5 + 0.5 * math.sin(beat_phase * 2 * math.pi)
    for i in range(12):
        cx = int(W * (i + 0.5) / 12)
        cy = int(18 + 8 * math.sin(t * 1.6 + i))
        r = int(3 + 4 * pulse)
        c = hsv_to_rgb((i * 30 + t * 25) % 360, 0.55, 0.9)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c)

    draw_character(draw, kp)
    return img


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 tools/generate_shoes_that_move.py <path-to-source-audio>")
        sys.exit(1)
    source_audio = sys.argv[1]
    if not os.path.exists(source_audio):
        print(f"Audio file not found: {source_audio}")
        sys.exit(1)

    print("Analyzing source audio (tempo + real beat timestamps)...")
    y, sr = librosa.load(source_audio, sr=None, mono=True)
    duration = len(y) / sr
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
    tempo_val = float(tempo[0]) if hasattr(tempo, "__len__") else float(tempo)
    print(f"Duration: {duration:.2f}s, detected tempo: {tempo_val:.1f} BPM, {len(beat_times)} beats")

    pose_at = make_pose_lookup(beat_times, duration)

    if os.path.exists(FRAMES_DIR):
        shutil.rmtree(FRAMES_DIR)
    os.makedirs(FRAMES_DIR)

    n_frames = math.ceil(duration * FPS) + 2
    print(f"Rendering {n_frames} frames ({duration:.1f}s @ {FPS}fps)...")
    for i in range(n_frames):
        t = i / FPS
        kp = pose_at(t)
        img = render_frame(t, kp)
        img.save(os.path.join(FRAMES_DIR, f"f{i:05d}.png"))
        if i % 200 == 0:
            print(f"  frame {i}/{n_frames}")

    print("Encoding video (muxing with the source audio)...")
    os.makedirs(os.path.dirname(VIDEO_OUT), exist_ok=True)
    cmd = [
        "ffmpeg", "-y",
        "-framerate", str(FPS), "-i", os.path.join(FRAMES_DIR, "f%05d.png"),
        "-i", source_audio,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-preset", "veryfast",
        "-c:a", "aac", "-b:a", "160k",
        "-shortest",
        VIDEO_OUT,
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    print(f"Wrote {VIDEO_OUT} ({os.path.getsize(VIDEO_OUT)/1024:.0f} KB)")

    final_probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of",
         "default=noprint_wrappers=1:nokey=1", VIDEO_OUT],
        capture_output=True, text=True, check=True,
    )
    final_duration = float(final_probe.stdout.strip())
    print(f"Source audio duration: {duration:.3f}s | Final video duration: {final_duration:.3f}s "
          f"(delta {abs(final_duration - duration)*1000:.0f}ms)")

    print("Extracting thumbnail...")
    subprocess.run(["ffmpeg", "-y", "-ss", str(min(10, final_duration / 2)), "-i", VIDEO_OUT,
                     "-frames:v", "1", "-q:v", "3", THUMB_OUT],
                    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)

    print("Sampling choreography keyframes...")
    sample_hz = 10
    n_samples = int(final_duration * sample_hz) + 1
    keyframes = []
    for i in range(n_samples):
        t = min(i / sample_hz, final_duration)
        kp = pose_at(t)
        keyframes.append({
            "t": round(t, 3),
            "keypoints": [
                {"x": round(kp[name][0], 4), "y": round(kp[name][1], 4), "score": 1.0}
                for name in KEYPOINT_NAMES
            ],
        })

    choreo = {
        "songId": "shoes-that-move",
        "fps_sampled": sample_hz,
        "duration": final_duration,
        "keypointNames": KEYPOINT_NAMES,
        "keyframes": keyframes,
    }
    os.makedirs(os.path.dirname(CHOREO_OUT), exist_ok=True)
    with open(CHOREO_OUT, "w") as f:
        json.dump(choreo, f)
    print(f"Wrote {CHOREO_OUT} ({len(keyframes)} keyframes)")

    shutil.rmtree(FRAMES_DIR)
    print(f"Done. Detected tempo for songs.json: {round(tempo_val)} BPM")


if __name__ == "__main__":
    main()
