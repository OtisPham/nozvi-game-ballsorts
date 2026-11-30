"""Cuts a character's body parts out of flat cartoon art: dark outlines on a white page.

Used by the rig generators (tools/anim/rigby_<id>.py) to build a Rigby2D skeleton straight
from the approved character sheet, so the animated animal looks exactly like the art.

Images are float32 RGB arrays (0..255) indexed [y, x]; masks and alphas are float32 0..1.
A source maps to the rig's design space (units, y down) by `Frame`: units = (px - origin) * k.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

LINE_DARK = 150          # luminance under which a pixel counts as outline (blocks the page fill)


def load(path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)


def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb.mean(axis=2)


def silhouette(rgb: np.ndarray) -> np.ndarray:
    """Alpha of the character: everything the page fill (from the border, through light pixels)
    cannot reach. Keeps the largest piece. The anti-aliased rim against the page gets partial
    alpha from its darkness relative to the page around it (so a soft ground shadow stays out)."""
    lum = luminance(rgb)
    free = (lum >= LINE_DARK).astype(np.uint8)
    _, lab = cv2.connectedComponents(free, connectivity=4)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    border = border[border > 0]
    page = np.isin(lab, border) & (free > 0)
    fg = (~page).astype(np.uint8)
    n, lab2, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
    if n > 1:
        keep = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        fg = (lab2 == keep).astype(np.uint8)
    alpha = fg.astype(np.float32)
    rim = cv2.dilate(fg, np.ones((3, 3), np.uint8), iterations=2).astype(bool) & ~fg.astype(bool)
    page_lum = cv2.dilate(np.where(fg > 0, 0, lum).astype(np.float32), np.ones((7, 7), np.uint8))
    a = np.clip((page_lum - lum) / np.maximum(page_lum - 60.0, 1.0), 0.0, 1.0)
    alpha[rim] = a[rim]
    return alpha


def poly_mask(shape, pts, feather: float = 0.0) -> np.ndarray:
    """Filled polygon (pixel coords) as a 0..1 mask, optionally blurred by `feather` pixels."""
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.round(np.asarray(pts, np.float64) * 16).astype(np.int32)], 255, cv2.LINE_AA, 4)
    m = m.astype(np.float32) / 255.0
    if feather > 0:
        m = cv2.GaussianBlur(m, (0, 0), feather)
    return m


def disc_mask(shape, cx, cy, r) -> np.ndarray:
    m = np.zeros(shape[:2], np.uint8)
    cv2.circle(m, (int(round(cx * 16)), int(round(cy * 16))), int(round(r * 16)), 255, -1, cv2.LINE_AA, 4)
    return m.astype(np.float32) / 255.0


def draw_line(rgb: np.ndarray, pts, color, width: float) -> None:
    """Draws an anti-aliased polyline into rgb (in place)."""
    layer = np.zeros(rgb.shape[:2], np.uint8)
    cv2.polylines(layer, [np.round(np.asarray(pts, np.float64) * 16).astype(np.int32)], False, 255,
                  max(1, int(round(width))), cv2.LINE_AA, 4)
    a = (layer.astype(np.float32) / 255.0)[..., None]
    rgb[:] = rgb * (1 - a) + np.asarray(color, np.float32) * a


def register(img: np.ndarray, template: np.ndarray, near: tuple[int, int], scales) -> tuple[float, float, float]:
    """Finds where `template` (outline map, 0/1) sits in `img`'s outline map near pixel `near`
    (the template's expected top-left), trying each scale. Returns (scale, x, y) of the best fit."""
    edges = (luminance(img) < 110).astype(np.float32)
    best = (-2.0, 1.0, 0.0, 0.0)
    th, tw = template.shape
    for s in scales:
        t = cv2.resize(template, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        x0, y0 = max(0, near[0] - 24), max(0, near[1] - 24)
        win = edges[y0:y0 + t.shape[0] + 48, x0:x0 + t.shape[1] + 48]
        if win.shape[0] < t.shape[0] or win.shape[1] < t.shape[1]:
            continue
        r = cv2.matchTemplate(win, t, cv2.TM_CCOEFF_NORMED)
        _, mv, _, ml = cv2.minMaxLoc(r)
        if mv > best[0]:
            best = (mv, s, x0 + ml[0], y0 + ml[1])
    return best[1], best[2], best[3]


def warp_to(img: np.ndarray, scale: float, tx: float, ty: float, shape) -> np.ndarray:
    """Resamples img so that reference pixel p reads img at p * scale + (tx, ty)."""
    m = np.float32([[scale, 0, tx], [0, scale, ty]])
    return cv2.warpAffine(img, m, (shape[1], shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def feature(variant: np.ndarray, base: np.ndarray, window: np.ndarray, line_rgb, select: np.ndarray,
            center: tuple[float, float], radius: float, core: float = 45.0,
            min_area: int = 12) -> tuple[np.ndarray, np.ndarray]:
    """Lifts the marks where `variant` differs from `base` (a face feature drawn on the same head)
    inside `window`: pixels allowed by `select` (e.g. dark or pink ink), in pieces whose centre
    lies within `radius` of `center`. Returns (rgb, alpha): opaque where the mark is solid
    (holes filled, so eye highlights stay), and un-blended against the base on its rim."""
    diff = np.abs(variant - base).max(axis=2) * window
    solid = ((diff > core) & select).astype(np.uint8)
    n, lab, stats, cen = cv2.connectedComponentsWithStats(solid, connectivity=8)
    solid = np.isin(lab, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= min_area
                          and math.dist(cen[i], center) <= radius]).astype(np.uint8)
    filled = solid.copy()
    contours, _ = cv2.findContours(solid, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(filled, contours, -1, 1, -1)
    ring = cv2.dilate(filled, np.ones((3, 3), np.uint8), iterations=2).astype(bool) & ~filled.astype(bool)
    ref = np.abs(np.asarray(line_rgb, np.float32) - base).max(axis=2)
    alpha = filled.astype(np.float32)
    a = np.clip(diff / np.maximum(ref, 1.0), 0.0, 1.0) * window
    alpha[ring] = a[ring]
    safe = np.maximum(alpha, 1e-3)[..., None]
    rgb = np.where(filled[..., None] > 0, variant, np.clip(base + (variant - base) / safe, 0, 255))
    return rgb.astype(np.float32), alpha


@dataclass
class Frame:
    """Maps source pixels to design units: units = (px - (x0, y0)) * k."""
    k: float
    x0: float
    y0: float

    def units(self, x: float, y: float) -> tuple[float, float]:
        return (x - self.x0) * self.k, (y - self.y0) * self.k


def bleed(rgba: np.ndarray) -> np.ndarray:
    """Spreads edge colours into fully transparent pixels so filtering never pulls in black."""
    out = rgba.astype(np.float32).copy()
    a = out[..., 3] / 255.0
    acc = out[..., :3] * a[..., None]
    w = a.copy()
    for _ in range(4):
        acc = cv2.blur(acc, (5, 5))
        w = cv2.blur(w, (5, 5))
    fill = acc / np.maximum(w, 1e-4)[..., None]
    clear = out[..., 3] == 0
    out[clear, :3] = fill[clear]
    return out


def cut(rgb: np.ndarray, alpha: np.ndarray, frame: Frame, origin: tuple[float, float], res: float,
        scale: float = 1.0) -> tuple[Image.Image, tuple[float, float, float, float]]:
    """Crops (rgb, alpha) to the alpha's bounds and resamples it to `res` px per unit.
    Returns the image and its box (x, y, w, h) in units relative to `origin` (the bone, in
    design space). `scale` enlarges the part about the origin (e.g. a wide-open eye)."""
    ys, xs = np.nonzero(alpha > 0.004)
    h, w = alpha.shape
    x0, y0 = max(0, xs.min() - 2), max(0, ys.min() - 2)
    x1, y1 = min(w, xs.max() + 3), min(h, ys.max() + 3)
    rgba = np.dstack([rgb[y0:y1, x0:x1], alpha[y0:y1, x0:x1] * 255.0])
    rgba = bleed(np.clip(rgba, 0, 255))
    ux, uy = frame.units(x0, y0)
    wu, hu = (x1 - x0) * frame.k * scale, (y1 - y0) * frame.k * scale
    size = (max(1, round(wu * res)), max(1, round(hu * res)))
    img = Image.fromarray(np.round(rgba).astype(np.uint8), "RGBA").convert("RGBa")
    img = img.resize(size, Image.LANCZOS).convert("RGBA")
    box = ((ux - origin[0]) * scale, (uy - origin[1]) * scale, wu, hu)
    return img, box
