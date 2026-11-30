"""Builds the Capybara Rigby2D skeleton (Spine-format JSON 4.2 + atlas) from the approved art.

    python tools/anim/rigby_capybara.py

Cuts the sitting Capybara from art/rigby/capybara/reference/body.png and lifts
expressions (happy, sad, think, cheer, dizzy, yawn) from expressions.png.
Outputs:
  public/assets/animals/rigby/capybara/capybara.json
  public/assets/animals/rigby/capybara/capybara.atlas
  public/assets/animals/rigby/capybara/capybara.png
  public/assets/animals/capybara.png, capybara_blink.png
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cutout as co  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT / "art/rigby/capybara/reference"
PNGS = ROOT / "art/rigby/capybara/png"
OUT = ROOT / "public/assets/animals/rigby/capybara"
ICON_DIR = ROOT / "public/assets/animals"

RES = 3.0               # atlas pixels per design unit (200 * 3 = 600 px tall)
DESIGN_HEIGHT = 200.0
LINE_RGB = (79, 30, 14)

# ------------------------------------------------------------------ sources (in body.png 2048x2048 pixels)
CS_CX, CS_FEET, CS_TOP = 980.0, 1835.0, 204.0
CS_HEAD_PIVOT = (900.0, 1180.0)
CS_EYE = (1045.0, 655.0)
CS_MUZZLE = (555.0, 854.0)
CS_CHEEK = (1115.0, 845.0)
CS_EAR_PIVOT = {"l": (720.0, 310.0), "r": (1315.0, 420.0)}
CS_EAR_TIP = {"l": (680.0, 215.0), "r": (1405.0, 300.0)}
CS_ARM = {"l": (720.0, 1600.0), "r": (980.0, 1620.0)}
CS_FOOT = {"l": (470.0, 1660.0), "r": (1320.0, 1670.0)}
CS_BELLY = (1280.0, 1460.0)

U = DESIGN_HEIGHT / (CS_FEET - CS_TOP)
CS = co.Frame(U, CS_CX, CS_FEET)

up = lambda y: -y
deg = lambda r: -r

# ------------------------------------------------------------------ bones (design space, y DOWN)
HEAD_X, HEAD_Y = CS.units(*CS_HEAD_PIVOT)


def _head_space(p):
    x, y = CS.units(*p)
    return x - HEAD_X, y - HEAD_Y


def _rel(p_child, p_parent):
    cx, cy = CS.units(*p_child)
    px, py = CS.units(*p_parent)
    return cx - px, cy - py


BONES: dict[str, tuple[str | None, float, float, float]] = {
    "root": (None, 0, 0, 0),
    "shadow": ("root", 0, 0, 0),
    "capybara": ("root", 0, 0, 0),
    "body": ("capybara", 0, 0, 0),
    "belly": ("body", *CS.units(*CS_BELLY), 0),
    "foot_l": ("body", *CS.units(*CS_FOOT["l"]), 0),
    "foot_r": ("body", *CS.units(*CS_FOOT["r"]), 0),
    "arm_l": ("body", *CS.units(*CS_ARM["l"]), 0),
    "arm_r": ("body", *CS.units(*CS_ARM["r"]), 0),
    "head": ("body", HEAD_X, HEAD_Y, 0),
    "ear_l": ("head", *_head_space(CS_EAR_PIVOT["l"]), 0),
    "ear_r": ("head", *_head_space(CS_EAR_PIVOT["r"]), 0),
    "ear_l2": ("ear_l", *_rel(CS_EAR_TIP["l"], CS_EAR_PIVOT["l"]), 0),
    "ear_r2": ("ear_r", *_rel(CS_EAR_TIP["r"], CS_EAR_PIVOT["r"]), 0),
    "face": ("head", 0, 0, 0),
    "eye": ("face", *_head_space(CS_EYE), 0),
    "mouth": ("face", *_head_space(CS_MUZZLE), 0),
    "cheek": ("face", *_head_space(CS_CHEEK), 0),
    "fx": ("face", 0, 0, 0),
}


def world(bone: str) -> tuple[float, float, float]:
    parent, x, y, r = BONES[bone]
    if parent is None:
        return x, y, r
    px, py, pr = world(parent)
    c, s = math.cos(math.radians(pr)), math.sin(math.radians(pr))
    return px + x * c - y * s, py + x * s + y * c, pr + r


def origin(bone: str) -> tuple[float, float]:
    x, y, _ = world(bone)
    return x, y


parts: dict[str, tuple[Image.Image, tuple[float, float, float, float]]] = {}


def _median(rgb: np.ndarray, mask: np.ndarray) -> np.ndarray:
    picked = rgb[mask > 0.5]
    return np.median(picked, axis=0) if len(picked) else np.array([210.0, 140.0, 75.0], dtype=np.float32)


def _muzzle_info(img: np.ndarray) -> tuple[float, float, float]:
    r, g, b = img[:, :, 0], img[:, :, 1], img[:, :, 2]
    m = ((r > 105) & (r < 175) & (g > 65) & (g < 130) & (b > 45) & (b < 105)).astype(np.uint8)
    n, lab, stats, cen = cv2.connectedComponentsWithStats(m, connectivity=8)
    best = max(range(1, n), key=lambda i: stats[i, cv2.CC_STAT_AREA])
    return float(cen[best][0]), float(cen[best][1]), float(stats[best, cv2.CC_STAT_WIDTH])


def _align_cell_to_body(cell: np.ndarray, body_shape, body_muzzle) -> np.ndarray:
    cx, cy, cw = _muzzle_info(cell)
    bx, by, bw = body_muzzle
    scale = cw / bw  # cell -> body inverse scale (p_cell = p_body * scale + offset)
    tx = cx - bx * scale
    ty = cy - by * scale
    return co.warp_to(cell, scale, tx, ty, body_shape)


def build_parts() -> None:
    body = co.load(REF / "body.png")
    alpha = co.silhouette(body)
    H, W = body.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

    # 1. Paint out open eye & muzzle ink on bare_body so swapped expressions never ghost underneath
    bare = body.copy()
    ex, ey = CS_EYE
    d_eye = np.clip(((xx - ex) / 138.0) ** 2 + ((yy - ey) / 138.0) ** 2, 0, 2)
    eye_hole = np.clip((1.0 - d_eye) * 20.0, 0, 1)
    eye_ring = ((d_eye > 1.08) & (d_eye < 1.48)).astype(np.float32)
    fur_col = _median(body, eye_ring)
    bare = bare * (1 - eye_hole[..., None]) + fur_col * eye_hole[..., None]

    # Muzzle ink (nostrils + :3 smile) inside the brown muzzle oval
    mx, my = CS_MUZZLE
    muzzle_inner = ((((xx - (mx - 8)) / 205.0) ** 2 + ((yy - my) / 215.0) ** 2) < 1.0).astype(np.uint8)
    ink = (co.luminance(body) < 120).astype(np.uint8) * muzzle_inner
    ink_dil = cv2.dilate(ink, np.ones((7, 7), np.uint8), iterations=2)
    ink_ring = cv2.dilate(ink_dil, np.ones((7, 7), np.uint8), iterations=3) - ink_dil
    muzzle_col = _median(body, ink_ring.astype(np.float32))
    ink_soft = cv2.GaussianBlur(ink_dil.astype(np.float32), (0, 0), 2.0)
    bare = bare * (1 - ink_soft[..., None]) + muzzle_col * ink_soft[..., None]

    parts["capybara"] = co.cut(bare, alpha, CS, origin("body"), RES)

    # 2. Lift open eye & idle mouth from body.png
    eye_win = np.clip((1.0 - (((xx - ex) / 150.0) ** 2 + ((yy - ey) / 150.0) ** 2)) * 20, 0, 1)
    mouth_win = np.clip((1.0 - (((xx - mx) / 175.0) ** 2 + ((yy - my) / 205.0) ** 2)) * 20, 0, 1)

    def lift_region(img: np.ndarray, ref_bare: np.ndarray, win: np.ndarray, min_diff: float = 28.0,
                    select: np.ndarray | None = None):
        diff = np.abs(img - ref_bare).max(axis=2) * win
        if select is not None:
            diff = diff * select.astype(np.float32)
        a = np.clip((diff - min_diff * 0.5) / (min_diff * 1.2), 0.0, 1.0)
        a[win < 0.05] = 0.0
        return img.astype(np.float32), a.astype(np.float32)

    e_rgb, e_a = lift_region(body, bare, eye_win, 24.0)
    parts["eye_open"] = co.cut(e_rgb, e_a, CS, origin("eye"), RES)
    m_rgb, m_a = lift_region(body, bare, mouth_win, 24.0)
    parts["mouth_idle"] = co.cut(m_rgb, m_a, CS, origin("mouth"), RES)

    # 3. Extract 6 expressions from expressions.png (2x3 grid)
    ex_sheet = co.load(REF / "expressions.png")
    eh, ew = ex_sheet.shape[:2]
    cw, ch = ew // 3, eh // 2
    body_muz = _muzzle_info(body)
    expr_map = {
        "happy": (0, 0),
        "sad": (0, 1),
        "think": (0, 2),
        "cheer": (1, 0),
        "dizzy": (1, 1),
        "yawn": (1, 2),
    }

    # Expand eye window slightly for sad tear drop
    eye_win_tear = np.clip((1.0 - (((xx - (ex + 25)) / 185.0) ** 2 + ((yy - (ey + 55)) / 215.0) ** 2)) * 20, 0, 1)
    # Mouth window for yawn (slightly larger)
    mouth_win_big = np.clip((1.0 - (((xx - mx) / 190.0) ** 2 + ((yy - (my + 15)) / 225.0) ** 2)) * 20, 0, 1)

    for name, (r, c) in expr_map.items():
        cell = ex_sheet[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
        warped = _align_cell_to_body(cell, body.shape, body_muz)
        ew_use = eye_win_tear if name == "sad" else eye_win
        mw_use = mouth_win_big if name == "yawn" else mouth_win
        eye_sel = None
        if name == "sad":
            # Keep dark outline/iris, white catchlights, and blue tear; exclude orange fur where blush sits
            lum_w = co.luminance(warped)
            eye_sel = (lum_w < 135) | (lum_w > 225) | (warped[:, :, 2] > warped[:, :, 0] + 5)
        er, ea = lift_region(warped, bare, ew_use, 32.0, eye_sel)
        mr, ma = lift_region(warped, bare, mw_use, 32.0)
        parts[f"eye_{name}"] = co.cut(er, ea, CS, origin("eye"), RES)
        parts[f"mouth_{name}"] = co.cut(mr, ma, CS, origin("mouth"), RES)

        if name == "cheer":
            # Full cheer body (arms up!)
            ch_alpha = co.silhouette(warped)
            # Keep cheer body with its own starry eye & open smile for crispness
            parts["capybara_cheer"] = co.cut(warped, ch_alpha, CS, origin("body"), RES)

        if name == "dizzy":
            # Shock lines outside the head
            head_mask = co.poly_mask(body.shape, [(250, 200), (1480, 200), (1480, 1200), (250, 1200)], feather=10)
            shock_win = np.clip(co.poly_mask(body.shape, [(150, 220), (1680, 220), (1680, 750), (150, 750)]) - head_mask, 0, 1)
            dark_shock = ((co.luminance(warped) < 130) & (shock_win > 0.5)).astype(np.float32)
            dark_shock = cv2.GaussianBlur(dark_shock, (0, 0), 0.8)
            parts["fx_dizzy"] = co.cut(warped, dark_shock, CS, origin("fx"), RES)

    # 4. Soft ground shadow
    sh_w, sh_h = int(round(130 * RES)), int(round(26 * RES))
    sy, sx = np.mgrid[0:sh_h, 0:sh_w].astype(np.float32)
    sd = ((sx - sh_w / 2) / (sh_w * 0.44)) ** 2 + ((sy - sh_h / 2) / (sh_h * 0.42)) ** 2
    sa = np.clip(1.0 - sd, 0.0, 1.0) ** 1.7 * 0.36
    sh_rgba = np.zeros((sh_h, sh_w, 4), np.uint8)
    sh_rgba[..., :3] = (35, 18, 8)
    sh_rgba[..., 3] = np.round(sa * 255).astype(np.uint8)
    parts["shadow"] = (Image.fromarray(sh_rgba, "RGBA"), (-sh_w / (2 * RES), -sh_h / (2 * RES), sh_w / RES, sh_h / RES))

    # 5. Export static icons (capybara.png, capybara_blink.png)
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    icon_rgba = np.zeros((*body.shape[:2], 4), np.uint8)
    icon_rgba[..., :3] = np.clip(body, 0, 255).astype(np.uint8)
    icon_rgba[..., 3] = np.round(np.clip(alpha, 0, 1) * 255).astype(np.uint8)
    icon_pil = Image.fromarray(icon_rgba, "RGBA")
    bbox = icon_pil.getbbox()
    if bbox:
        cropped = icon_pil.crop(bbox)
        cropped.thumbnail((480, 480), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
        canvas.paste(cropped, ((512 - cropped.width) // 2, (512 - cropped.height) // 2))
        canvas.save(ICON_DIR / "capybara.png")

    # 6. Seasonal Winter Outfit (hat + scarf in Chunky Kawaii Vector style)
    _build_winter_outfit(body)

    PNGS.mkdir(parents=True, exist_ok=True)
    for k, (im, _) in parts.items():
        im.save(PNGS / f"{k}.png")


def _build_winter_outfit(body_rgb: np.ndarray) -> None:
    """Draws a Chunky Kawaii Vector winter beanie/Santa hat + cozy striped scarf in 2048px space."""
    from PIL import ImageDraw

    S = 2  # 2x supersampling over 2048x2048 -> 4096x4096 for crisp vector edges
    W, H = body_rgb.shape[1] * S, body_rgb.shape[0] * S
    OUTLINE_RED = (107, 17, 26, 255)
    OUTLINE_CREAM = (107, 59, 36, 255)
    RED = (230, 57, 70, 255)
    RED_SHADE = (188, 32, 46, 255)
    CREAM = (255, 246, 232, 255)
    CREAM_SHADE = (232, 214, 192, 255)
    GOLD = (255, 209, 102, 255)
    HIGHLIGHT = (255, 255, 255, 230)
    STROKE = 16 * S

    # --- A. Winter Hat (anchored on head bone) ---
    hat_can = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hat_can)

    # Smooth floppy cone body (sampled quadratic Bezier)
    def qbez(p0, p1, p2, steps=18):
        pts = []
        for i in range(steps + 1):
            t = i / steps
            x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
            y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
            pts.append((x * S, y * S))
        return pts

    cone_pts = (
        qbez((735, 310), (880, 70), (1120, 125))
        + qbez((1120, 125), (1270, 160), (1355, 295))[1:]
        + [(1275 * S, 375 * S), (735 * S, 310 * S)]
    )
    hd.polygon(cone_pts, fill=RED)
    shade_pts = (
        qbez((1060, 118), (1245, 155), (1355, 295))
        + [(1275 * S, 375 * S), (1125 * S, 340 * S), (1175 * S, 220 * S)]
    )
    hd.polygon(shade_pts, fill=RED_SHADE)
    hd.line(cone_pts, fill=OUTLINE_RED, width=STROKE, joint="curve")

    # White fluffy pom-pom on right tip
    px, py, pr = 1365 * S, 295 * S, 68 * S
    hd.ellipse([px - pr, py - pr, px + pr, py + pr], fill=CREAM, outline=OUTLINE_CREAM, width=STROKE)
    hd.arc([px - pr + 18, py - pr + 18, px + pr - 18, py + pr - 18], 200, 290, fill=HIGHLIGHT, width=10 * S)

    # Fluffy cream cuff across forehead/ears
    cuff_pts = [(710 * S, 295 * S), (985 * S, 260 * S), (1285 * S, 365 * S)]
    hd.line(cuff_pts, fill=OUTLINE_CREAM, width=116 * S, joint="curve")
    hd.ellipse([710 * S - 58 * S, 295 * S - 58 * S, 710 * S + 58 * S, 295 * S + 58 * S], fill=OUTLINE_CREAM)
    hd.ellipse([1285 * S - 58 * S, 365 * S - 58 * S, 1285 * S + 58 * S, 365 * S + 58 * S], fill=OUTLINE_CREAM)

    hd.line(cuff_pts, fill=CREAM, width=84 * S, joint="curve")
    hd.ellipse([710 * S - 42 * S, 295 * S - 42 * S, 710 * S + 42 * S, 295 * S + 42 * S], fill=CREAM)
    hd.ellipse([1285 * S - 42 * S, 365 * S - 42 * S, 1285 * S + 42 * S, 365 * S + 42 * S], fill=CREAM)

    # Glossy sticker highlight on red hat top-left
    hd.arc([815 * S, 130 * S, 1080 * S, 260 * S], 195, 255, fill=HIGHLIGHT, width=14 * S)

    hat_2048 = hat_can.resize((body_rgb.shape[1], body_rgb.shape[0]), Image.Resampling.LANCZOS)
    hat_arr = np.asarray(hat_2048, dtype=np.float32)
    parts["outfit_hat"] = co.cut(hat_arr[..., :3], hat_arr[..., 3] / 255.0, CS, origin("head"), RES)

    # --- B. Cozy Striped Winter Scarf (seamless chin-hugging collar + weighted mesh on head/body) ---
    scarf_can = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scarf_can)
    SCARF_OUTLINE = (79, 30, 14, 255)  # exact Capybara dark brown outline for seamless integration

    # Soft shadow cast onto the chest below the scarf
    shadow_pts = qbez((545, 1170), (980, 1345), (1505, 1150), steps=24)
    sd.line(shadow_pts, fill=(95, 45, 15, 70), width=110 * S, joint="curve")

    # Hanging scarf tail (curved plump ribbon resting on chest)
    tail_pts = (
        qbez((665, 1190), (630, 1330), (618, 1445), steps=12)
        + [(778 * S, 1472 * S)]
        + qbez((778, 1472), (795, 1340), (822, 1205), steps=12)
    )
    sd.polygon(tail_pts, fill=RED)
    # Cream + Gold stripes near bottom of tail
    stripe_pts = [(626 * S, 1375 * S), (620 * S, 1420 * S), (782 * S, 1445 * S), (788 * S, 1400 * S)]
    sd.polygon(stripe_pts, fill=CREAM)
    stripe_gold = [(632 * S, 1340 * S), (628 * S, 1372 * S), (790 * S, 1396 * S), (794 * S, 1365 * S)]
    sd.polygon(stripe_gold, fill=GOLD)
    sd.line(tail_pts + [tail_pts[0]], fill=SCARF_OUTLINE, width=STROKE, joint="curve")

    # Plump collar tucked right under the chin curve (510,1085 -> 920,1245 -> 1525,1075)
    wrap_pts = qbez((510, 1085), (920, 1245), (1525, 1075), steps=28)
    sd.line(wrap_pts, fill=SCARF_OUTLINE, width=132 * S, joint="curve")
    sd.ellipse([510 * S - 66 * S, 1085 * S - 66 * S, 510 * S + 66 * S, 1085 * S + 66 * S], fill=SCARF_OUTLINE)
    sd.ellipse([1525 * S - 66 * S, 1075 * S - 66 * S, 1525 * S + 66 * S, 1075 * S + 66 * S], fill=SCARF_OUTLINE)

    sd.line(wrap_pts, fill=RED, width=98 * S, joint="curve")
    sd.ellipse([510 * S - 49 * S, 1085 * S - 49 * S, 510 * S + 49 * S, 1085 * S + 49 * S], fill=RED)
    sd.ellipse([1525 * S - 49 * S, 1075 * S - 49 * S, 1525 * S + 49 * S, 1075 * S + 49 * S], fill=RED)

    # Cel-shading along bottom edge of collar + glossy top-left highlight
    shade_wrap = qbez((550, 1125), (920, 1272), (1495, 1110), steps=22)
    sd.line(shade_wrap, fill=RED_SHADE, width=26 * S, joint="curve")
    hi_wrap = qbez((565, 1068), (740, 1140), (880, 1175), steps=12)
    sd.line(hi_wrap, fill=HIGHLIGHT, width=12 * S, joint="curve")

    # Plump rounded scarf knot (cream/gold/red harmony)
    sd.rounded_rectangle([650 * S, 1125 * S, 795 * S, 1265 * S], radius=42 * S, fill=GOLD, outline=SCARF_OUTLINE, width=STROKE)
    sd.arc([670 * S, 1142 * S, 765 * S, 1205 * S], 190, 265, fill=HIGHLIGHT, width=11 * S)

    scarf_2048 = scarf_can.resize((body_rgb.shape[1], body_rgb.shape[0]), Image.Resampling.LANCZOS)
    scarf_arr = np.asarray(scarf_2048, dtype=np.float32)
    # Clip cleanly to Capybara's outer silhouette on both left cheek and right neck edge
    body_sil = co.silhouette(body_rgb)
    xx_2048 = np.arange(body_rgb.shape[1], dtype=np.float32)[None, :]
    yy_2048 = np.arange(body_rgb.shape[0], dtype=np.float32)[:, None]
    edge_clip = np.where((xx_2048 > 1050) | (yy_2048 < 1180), body_sil, 1.0)
    scarf_arr[..., 3] *= edge_clip
    scarf_2048 = Image.fromarray(np.clip(scarf_arr, 0, 255).astype(np.uint8), "RGBA")
    parts["outfit_scarf"] = co.cut(scarf_arr[..., :3], scarf_arr[..., 3] / 255.0, CS, origin("body"), RES)

    # Save composite preview for visual inspection
    prev = Image.fromarray(np.clip(body_rgb, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    prev = Image.alpha_composite(prev, scarf_2048)
    prev = Image.alpha_composite(prev, hat_2048)
    PNGS.mkdir(parents=True, exist_ok=True)
    prev.save(PNGS / "preview_winter.png")


# ------------------------------------------------------------------ one unbroken mesh
def weight_maps(box, part_name: str) -> dict[str, np.ndarray]:
    x0, y0, bw, bh = box
    img = parts[part_name][0]
    W, H = img.size
    gx = x0 + (np.arange(W, dtype=np.float32) + 0.5) / W * bw
    gy = y0 + (np.arange(H, dtype=np.float32) + 0.5) / H * bh
    ux, uy = np.meshgrid(gx, gy)

    def u_pt(p):
        return CS.units(*p)

    def radial(p, rx, ry, sigma=6.0):
        px, py = u_pt(p)
        d = np.sqrt(((ux - px) / rx) ** 2 + ((uy - py) / ry) ** 2)
        m = (d <= 1.0).astype(np.float32)
        return cv2.GaussianBlur(m, (0, 0), sigma * RES)

    # Head vs body split along the chin line
    hx, hy = u_pt((900, 1180))
    head_raw = (uy < hy - 0.08 * (ux - hx)).astype(np.float32)
    head = cv2.GaussianBlur(head_raw, (0, 0), 7.5 * RES)

    ear_l = radial(CS_EAR_PIVOT["l"], 14.0, 15.0, 4.5)
    ear_l_tip = radial(CS_EAR_TIP["l"], 10.0, 10.0, 3.5)
    ear_r = radial(CS_EAR_PIVOT["r"], 15.0, 16.0, 4.5)
    ear_r_tip = radial(CS_EAR_TIP["r"], 10.0, 11.0, 3.5)

    belly = radial(CS_BELLY, 36.0, 36.0, 9.0)
    arm_l = radial(CS_ARM["l"], 18.0, 22.0, 4.5)
    arm_r = radial(CS_ARM["r"], 18.0, 22.0, 4.5)
    foot_l = radial(CS_FOOT["l"], 20.0, 18.0, 4.5)
    foot_r = radial(CS_FOOT["r"], 22.0, 20.0, 4.5)

    return {
        "head": head,
        "ear_l": ear_l,
        "ear_l_tip": ear_l_tip,
        "ear_r": ear_r,
        "ear_r_tip": ear_r_tip,
        "belly": belly,
        "arm_l": arm_l,
        "arm_r": arm_r,
        "foot_l": foot_l,
        "foot_r": foot_r,
    }


def _vertex_weights(m: dict[str, float]) -> list[tuple[float, str]]:
    head = m["head"]
    w: dict[str, float] = {}
    for s in ("l", "r"):
        e = head * m[f"ear_{s}"]
        w[f"ear_{s}2"] = e * m[f"ear_{s}_tip"]
        w[f"ear_{s}"] = e - w[f"ear_{s}2"]
    w["head"] = max(0.0, head - sum(w.values()))
    rest = 1.0 - head
    for b in ("arm_l", "arm_r", "foot_l", "foot_r"):
        w[b] = rest * m[b]
    torso = max(0.0, rest - sum(w[b] for b in ("arm_l", "arm_r", "foot_l", "foot_r")))
    w["belly"] = torso * m["belly"]
    w["body"] = max(0.0, 1.0 - sum(w.values()))
    top = sorted(((val, k) for k, val in w.items() if val > 0.01), reverse=True)[:4]
    tot = sum(val for val, _ in top) or 1.0
    return [(val / tot, k) for val, k in top]


def build_mesh(part_name: str) -> dict:
    from scipy.spatial import Delaunay

    img, box = parts[part_name]
    x0, y0, bw, bh = box
    alpha = np.asarray(img)[..., 3]
    maps = weight_maps(box, part_name)

    solid = cv2.dilate((alpha > 8).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=3)
    contours, _ = cv2.findContours(solid, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    outline = max(contours, key=cv2.contourArea)[:, 0, :].astype(np.float64)
    seg = np.linalg.norm(np.diff(np.vstack([outline, outline[:1]]), axis=0), axis=1)
    arc = np.concatenate([[0], np.cumsum(seg)])
    step = 3.2 * RES
    hull = []
    for d in np.arange(0, arc[-1], step):
        i = min(np.searchsorted(arc, d, side="right") - 1, len(outline) - 1)
        f = (d - arc[i]) / max(seg[i], 1e-9)
        hull.append(outline[i] + f * (outline[(i + 1) % len(outline)] - outline[i]))
    hull = np.array(hull)
    poly = hull.astype(np.float32).reshape(-1, 1, 2)

    inner = []
    spacing = 5.0 * RES
    for r, y in enumerate(np.arange(spacing / 2, alpha.shape[0], spacing * 0.866)):
        for x in np.arange(spacing / 2 + (spacing / 2 if r % 2 else 0), alpha.shape[1], spacing):
            if cv2.pointPolygonTest(poly, (float(x), float(y)), True) >= step * 0.5:
                inner.append((x, y))
    pts = np.vstack([hull, np.array(inner)]) if inner else hull
    tri = Delaunay(pts)
    keep = [t for t in tri.simplices if cv2.pointPolygonTest(poly, (float(pts[t].mean(axis=0)[0]), float(pts[t].mean(axis=0)[1])), False) >= 0]

    names = list(BONES)
    frames = {b: world(b) for b in BONES}
    W, H = alpha.shape[1], alpha.shape[0]
    uvs, verts = [], []
    for x, y in pts:
        u, v = float(np.clip(x / W, 0, 1)), float(np.clip(y / H, 0, 1))
        q = np.array([x0 + u * bw, y0 + v * bh])
        yi, xi = int(min(y, H - 1)), int(min(x, W - 1))
        m = {k: float(np.clip(w[yi, xi], 0, 1)) for k, w in maps.items()}
        top = _vertex_weights(m)
        verts.append(len(top))
        for w, bone in top:
            wx, wy, wr = frames[bone]
            cs_, sn = math.cos(math.radians(wr)), math.sin(math.radians(wr))
            dx, dy = q[0] - wx, q[1] - wy
            verts += [names.index(bone), round(dx * cs_ + dy * sn, 3), round(up(-dx * sn + dy * cs_), 3), round(w, 4)]
        uvs += [round(u, 5), round(v, 5)]
    tris = [int(i) for t in keep for i in t]
    return {"type": "mesh", "uvs": uvs, "triangles": tris, "vertices": verts, "hull": len(hull),
            "width": round(bw, 3), "height": round(bh, 3)}


# ------------------------------------------------------------------ atlas
def pack_atlas() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    pad = 4
    items = sorted(parts.items(), key=lambda kv: kv[1][0].height, reverse=True)
    max_w = 2048
    x, y, row_h = pad, pad, 0
    placed = []
    for name, (im, _) in items:
        if x + im.width + pad > max_w:
            x = pad
            y += row_h + pad
            row_h = 0
        placed.append((name, im, x, y))
        x += im.width + pad
        row_h = max(row_h, im.height)
    atlas_w = 1 << (max((p[2] + p[1].width + pad) for p in placed) - 1).bit_length()
    atlas_h = 1 << (y + row_h + pad - 1).bit_length()
    page = Image.new("RGBA", (atlas_w, atlas_h), (0, 0, 0, 0))
    lines = ["capybara.png", f"size: {atlas_w},{atlas_h}", "filter: Linear,Linear"]
    for name, im, px, py in placed:
        page.paste(im, (px, py))
        lines += [name, f"  bounds: {px},{py},{im.width},{im.height}"]
    page.save(OUT / "capybara.png")
    (OUT / "capybara.atlas").write_text("\n".join(lines) + "\n", encoding="utf-8")


# ------------------------------------------------------------------ animations & springs
SLOTS = [
    ("shadow", "shadow", "shadow"),
    ("body", "body", "capybara"),
    ("scarf", "body", "outfit_scarf"),
    ("eye", "eye", "eye_open"),
    ("mouth", "mouth", "mouth_idle"),
    ("fx", "fx", None),
    ("hat", "head", "outfit_hat"),
]

SLOT_ATTACHMENTS = {
    "shadow": ["shadow"],
    "body": ["capybara", "capybara_cheer"],
    "scarf": [],
    "eye": ["eye_open", "eye_happy", "eye_sad", "eye_think", "eye_cheer", "eye_dizzy", "eye_yawn"],
    "mouth": ["mouth_idle", "mouth_happy", "mouth_sad", "mouth_think", "mouth_cheer", "mouth_dizzy", "mouth_yawn"],
    "fx": ["fx_dizzy"],
    "hat": [],
}

EASE = {"io": (0.42, 0, 0.58, 1), "o": (0.0, 0.0, 0.58, 1), "i": (0.42, 0, 1, 1), "back": (0.34, 1.56, 0.64, 1)}
FPS = 30.0


def curve(t1, v1, t2, v2, ease):
    if ease == "step":
        return "stepped"
    if ease in ("lin", None):
        return None
    x1, y1, x2, y2 = EASE[ease]
    dt = t2 - t1
    out = []
    for a, b in zip(v1, v2):
        dv = b - a
        out += [round(t1 + x1 * dt, 4), round(a + y1 * dv, 4), round(t1 + x2 * dt, 4), round(a + y2 * dv, 4)]
    return out


def timeline(keys, kind):
    keys = sorted(keys, key=lambda k: k[0])
    out = []
    for i, k in enumerate(keys):
        t, v = k[0], k[1]
        ease = k[2] if len(k) > 2 else "io"
        vals = list(v) if isinstance(v, (tuple, list)) else [v]
        e = {"time": round(t, 4)}
        if kind == "rotate":
            e["value"] = round(vals[0], 3)
        else:
            e["x"], e["y"] = round(vals[0], 3), round(vals[1], 3)
        if i + 1 < len(keys):
            nxt = keys[i + 1]
            nv = list(nxt[1]) if isinstance(nxt[1], (tuple, list)) else [nxt[1]]
            c = curve(t, vals, nxt[0], nv, ease)
            if c is not None:
                e["curve"] = c
        out.append(e)
    return out


class Anim:
    def __init__(self):
        self.bones: dict = {}
        self.slots: dict = {}
        self.events: list = []

    def rot(self, bone, *keys):
        self.bones.setdefault(bone, {})["rotate"] = timeline([(k[0], deg(k[1])) + tuple(k[2:]) for k in keys], "rotate")

    def move(self, bone, *keys):
        self.bones.setdefault(bone, {})["translate"] = timeline(
            [(k[0], (k[1][0], up(k[1][1]))) + tuple(k[2:]) for k in keys], "translate")

    def scale(self, bone, *keys):
        self.bones.setdefault(bone, {})["scale"] = timeline(keys, "scale")

    def show(self, slot, *keys):
        self.slots.setdefault(slot, {})["attachment"] = [{"time": round(t, 4), "name": n} for t, n in keys]

    def event(self, t, name):
        self.events.append({"time": round(t, 4), "name": name})

    def json(self):
        d = {"bones": self.bones, "slots": self.slots}
        if self.events:
            d["events"] = sorted(self.events, key=lambda e: e["time"])
        return d


def _spring(drive_fn, dur: float, freq: float, damp: float, peak: float, loop: bool = False) -> list[float]:
    n = int(round(dur * FPS))
    dt = 1.0 / FPS
    w = 2 * math.pi * freq
    x, v = 0.0, 0.0
    passes = 3 if loop else 1
    out = []
    for p in range(passes):
        out = []
        for i in range(n + 1):
            t = i * dt
            d = drive_fn(t % dur if loop else t)
            a = d - w * w * x - 2 * damp * w * v
            v += a * dt
            x += v * dt
            out.append(x)
    m = max(abs(val) for val in out) or 1.0
    return [val / m * peak for val in out]


def _sample(keys, t: float, idx: int | None = None):
    if t <= keys[0][0]:
        v = keys[0][1]
        return v[idx] if idx is not None else v
    for i in range(len(keys) - 1):
        t1, v1 = keys[i][0], keys[i][1]
        t2, v2 = keys[i + 1][0], keys[i + 1][1]
        if t <= t2:
            f = (t - t1) / max(t2 - t1, 1e-6)
            f = f * f * (3 - 2 * f)
            if idx is not None:
                return v1[idx] + f * (v2[idx] - v1[idx])
            return v1 + f * (v2 - v1)
    v = keys[-1][1]
    return v[idx] if idx is not None else v


def _accel(fn, t: float) -> float:
    h = 1.0 / FPS
    return (fn(t + h) - 2 * fn(t) + fn(t - h)) / (h * h)


def anim_idle() -> dict:
    a = Anim()
    DUR = 3.0
    # Jelly 2.5D breathing
    a.scale("body", (0, (1, 1)), (1.5, (1.018, 0.982)), (DUR, (1, 1)))
    a.scale("belly", (0, (1, 1)), (1.5, (1.05, 1.035)), (DUR, (1, 1)))
    a.move("head", (0, (0, 0)), (1.5, (0, 1.8)), (DUR, (0, 0)))

    # 2.5D head tilt + face parallax slide
    head_rot = [(0, 0), (0.7, 0), (1.1, -4.5), (1.9, -4.5), (2.3, 3.5), (2.7, 0), (DUR, 0)]
    a.rot("head", *head_rot)
    a.move("face", (0, (0, 0)), (0.7, (0, 0)), (1.1, (-2.6, 0.6)), (1.9, (-2.6, 0.6)), (2.3, (2.2, -0.4)), (2.7, (0, 0)), (DUR, (0, 0)))

    # Ears trail on springs + cute flick on front ear
    spin = lambda t: _accel(lambda u: _sample(head_rot, u % DUR), t)
    ear_lag = _spring(lambda t: -spin(t), DUR, 2.8, 0.28, 7.5, loop=True)
    flick = [(0, 0), (0.55, 0), (0.62, -11), (0.70, 0), (0.77, -7), (0.85, 0), (DUR, 0)]
    for bone, is_r in (("ear_l", False), ("ear_r", True)):
        keys = []
        for i, val in enumerate(ear_lag):
            t = round(i / FPS, 4)
            ang = val + (_sample(flick, t) if is_r else 0.0)
            keys.append((t, ang, "lin"))
        a.rot(bone, *keys)

    # Blink at 2.15s
    a.show("eye", (0, "eye_open"), (2.15, "eye_yawn"), (2.28, "eye_open"))
    return a.json()


def anim_found() -> dict:
    a = Anim()
    DUR = 2.2
    a.show("eye", (0, "eye_open"), (0.10, "eye_happy"), (0.56, "eye_open"), (0.82, "eye_happy"), (1.85, "eye_open"))
    a.show("mouth", (0, "mouth_idle"), (0.10, "mouth_happy"), (1.85, "mouth_idle"))

    # Hop + jelly squash
    a.scale("capybara", (0, (0.85, 1.15), "o"), (0.16, (1.06, 0.96), "io"), (0.34, (0.96, 1.06), "io"),
            (0.54, (1.10, 0.90), "o"), (0.74, (0.97, 1.04), "io"), (0.96, (1.02, 0.98), "io"), (1.3, (1, 1)), (DUR, (1, 1)))
    a.move("capybara", (0, (0, 0), "o"), (0.28, (0, -24), "i"), (0.54, (0, 0), "o"), (DUR, (0, 0)))
    a.rot("head", (0, 0), (0.28, -5), (0.54, 6), (0.85, -4), (1.3, 3), (1.8, 0), (DUR, 0))
    a.move("face", (0, (0, 0)), (0.28, (-2.8, -0.5)), (0.54, (3.2, 0.8)), (0.85, (-2.4, 0)), (1.3, (2.0, 0)), (1.8, (0, 0)), (DUR, (0, 0)))
    a.rot("ear_l", (0, 0), (0.30, 14), (0.56, -15), (0.86, 10), (1.2, -5), (1.6, 0), (DUR, 0))
    a.rot("ear_r", (0, 0), (0.30, -14), (0.56, 15), (0.86, -10), (1.2, 5), (1.6, 0), (DUR, 0))
    a.scale("belly", (0, (1, 1)), (0.54, (1.08, 0.93)), (0.76, (0.96, 1.05)), (1.05, (1.03, 0.98)), (1.4, (1, 1)), (DUR, (1, 1)))
    a.event(0.75, "voice")
    a.event(2.02, "settled")
    return a.json()


def anim_cheer() -> dict:
    a = Anim()
    DUR = 1.8
    # Swap to full arms-up cheer pose on bounce!
    a.show("body", (0, "capybara"), (0.14, "capybara_cheer"), (1.55, "capybara"))
    a.show("eye", (0, "eye_open"), (0.14, None), (1.55, "eye_open"))
    a.show("mouth", (0, "mouth_idle"), (0.14, None), (1.55, "mouth_idle"))
    a.scale("capybara", (0, (1, 1)), (0.10, (1.09, 0.91), "o"), (0.24, (0.94, 1.08), "io"),
            (0.42, (1.06, 0.95), "io"), (0.65, (1, 1)), (1.50, (1.06, 0.94)), (1.65, (0.98, 1.02)), (DUR, (1, 1)))
    a.move("capybara", (0, (0, 0)), (0.24, (0, -22), "o"), (0.42, (0, 0), "i"), (0.75, (0, -10)), (1.0, (0, 0)), (DUR, (0, 0)))
    a.rot("capybara", (0, 0), (0.24, -4), (0.5, 4), (0.8, -3), (1.1, 2), (1.5, 0), (DUR, 0))
    return a.json()


def anim_sad() -> dict:
    a = Anim()
    DUR = 1.6
    a.show("eye", (0, "eye_sad"))
    a.show("mouth", (0, "mouth_sad"))
    a.rot("head", (0, 4), (0.8, 6.5), (DUR, 4))
    a.move("head", (0, (0, 2.5)), (0.8, (0, 4.2)), (DUR, (0, 2.5)))
    a.move("face", (0, (1.5, 1.0)), (0.8, (2.2, 1.8)), (DUR, (1.5, 1.0)))
    a.rot("ear_l", (0, -14), (0.8, -18), (DUR, -14))
    a.rot("ear_r", (0, 14), (0.8, 18), (DUR, 14))
    a.scale("belly", (0, (1, 1)), (0.8, (1.03, 0.97)), (DUR, (1, 1)))
    return a.json()


def anim_think() -> dict:
    a = Anim()
    DUR = 1.8
    a.show("eye", (0, "eye_think"))
    a.show("mouth", (0, "mouth_think"))
    a.rot("head", (0, -5), (0.9, -7), (DUR, -5))
    a.move("face", (0, (-2.8, -0.5)), (0.9, (-3.6, -0.8)), (DUR, (-2.8, -0.5)))
    a.rot("ear_r", (0, 0), (0.5, -8), (0.7, 0), (DUR, 0))
    a.scale("belly", (0, (1, 1)), (0.9, (1.03, 0.98)), (DUR, (1, 1)))
    return a.json()


def anim_dizzy() -> dict:
    a = Anim()
    DUR = 1.2
    a.show("eye", (0, "eye_dizzy"))
    a.show("mouth", (0, "mouth_dizzy"))
    a.show("fx", (0, "fx_dizzy"))
    a.rot("head", (0, -5), (0.3, 5), (0.6, -5), (0.9, 5), (DUR, -5))
    a.move("face", (0, (-2.5, -1.5)), (0.3, (2.5, 1.5)), (0.6, (-2.5, 1.5)), (0.9, (2.5, -1.5)), (DUR, (-2.5, -1.5)))
    a.scale("fx", (0, (0.95, 0.95)), (0.3, (1.06, 1.06)), (0.6, (0.95, 0.95)), (0.9, (1.06, 1.06)), (DUR, (0.95, 0.95)))
    return a.json()


def anim_yawn() -> dict:
    a = Anim()
    DUR = 1.8
    a.show("eye", (0, "eye_open"), (0.2, "eye_yawn"), (1.45, "eye_open"))
    a.show("mouth", (0, "mouth_idle"), (0.2, "mouth_yawn"), (1.45, "mouth_idle"))
    a.rot("head", (0, 0), (0.4, 5), (1.0, 6), (1.5, 0), (DUR, 0))
    a.scale("mouth", (0, (1, 1)), (0.45, (1.12, 1.16)), (1.1, (1.08, 1.12)), (1.5, (1, 1)), (DUR, (1, 1)))
    a.scale("belly", (0, (1, 1)), (0.6, (1.06, 1.04)), (1.4, (1, 1)), (DUR, (1, 1)))
    return a.json()


def skins() -> list[dict]:
    atts: dict = {}
    for slot, _bone, _ in SLOTS:
        atts[slot] = {}
        for a in SLOT_ATTACHMENTS[slot]:
            if a in ("capybara", "capybara_cheer"):
                atts[slot][a] = build_mesh(a)
                continue
            x, y, w, h = parts[a][1]
            cx, cy = x + w / 2, y + h / 2
            atts[slot][a] = {"x": round(cx, 3), "y": round(up(cy), 3), "width": round(w, 3), "height": round(h, 3)}

    # Winter skin includes all default attachments PLUS winter hat & weighted scarf mesh
    winter_atts = {k: dict(v) for k, v in atts.items()}
    hat_x, hat_y, hat_w, hat_h = parts["outfit_hat"][1]
    winter_atts["hat"]["outfit_hat"] = {
        "x": round(hat_x + hat_w / 2, 3),
        "y": round(up(hat_y + hat_h / 2), 3),
        "width": round(hat_w, 3),
        "height": round(hat_h, 3),
    }
    winter_atts["scarf"]["outfit_scarf"] = build_mesh("outfit_scarf")
    return [
        {"name": "default", "attachments": atts},
        {"name": "winter", "attachments": winter_atts},
    ]


def skeleton() -> dict:
    bones = []
    for name, (parent, x, y, r) in BONES.items():
        b: dict = {"name": name}
        if parent:
            b["parent"] = parent
        if x:
            b["x"] = round(x, 3)
        if y:
            b["y"] = round(up(y), 3)
        if r:
            b["rotation"] = round(deg(r), 3)
        bones.append(b)
    slots = []
    for slot, bone, att in SLOTS:
        s: dict = {"name": slot, "bone": bone}
        if att:
            s["attachment"] = att
        slots.append(s)
    return {
        "skeleton": {
            "hash": "capybara",
            "spine": "4.2.00",
            "x": -95,
            "y": -6,
            "width": 195,
            "height": DESIGN_HEIGHT,
            "images": "",
            "audio": "",
        },
        "bones": bones,
        "slots": slots,
        "skins": skins(),
        "events": {"voice": {}, "settled": {}},
        "animations": {
            "idle": anim_idle(),
            "found": anim_found(),
            "cheer": anim_cheer(),
            "sad": anim_sad(),
            "think": anim_think(),
            "dizzy": anim_dizzy(),
            "yawn": anim_yawn(),
        },
    }


def main() -> None:
    build_parts()
    pack_atlas()
    data = skeleton()
    (OUT / "capybara.json").write_text(json.dumps(data, indent=1), encoding="utf-8")
    print(f"capybara: {len(parts)} parts, {len(BONES)} bones, {len(SLOTS)} slots -> {OUT}")


if __name__ == "__main__":
    main()
