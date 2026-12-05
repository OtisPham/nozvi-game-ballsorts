import Phaser from 'phaser';
import { EventThemePalette, TubeStyle } from '../config/ui_colors';

type TubeSkinDrawer = (
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  theme: EventThemePalette
) => void;

function drawGlassTube(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  theme: EventThemePalette
): void {
  const r = w / 2;
  const topY = -h / 2;
  const botY = h / 2;

  // Soft 2.5D drop shadow
  g.fillStyle(0x8c765c, 0.16);
  g.fillRoundedRect(-r + 4, topY + 6, w, h, { tl: 4, tr: 4, bl: r, br: r });

  // Main glass body
  g.fillStyle(theme.tubeGlass, theme.tubeGlassAlpha);
  g.fillRoundedRect(-r, topY, w, h, { tl: 4, tr: 4, bl: r, br: r });

  // Subtle right-side cylindrical cel-shade
  g.fillStyle(0xc8b8a6, 0.2);
  g.fillRoundedRect(r - Math.max(8, w * 0.22), topY + 6, Math.max(8, w * 0.22), h - r * 0.4, {
    tl: 0,
    tr: 4,
    bl: 0,
    br: r * 0.8
  });

  // Chunky colored outer outline
  g.lineStyle(3.5, theme.tubeBorder, Math.min(1, theme.tubeBorderAlpha + 0.15));
  g.strokeRoundedRect(-r, topY, w, h, { tl: 4, tr: 4, bl: r, br: r });

  // 2.5D elliptical mouth rim (gives instant cylinder depth)
  g.fillStyle(theme.tubeGlass, Math.min(1, theme.tubeGlassAlpha + 0.16));
  g.fillEllipse(0, topY + 2, w + 10, 14);
  g.lineStyle(3, theme.tubeBorder, Math.min(1, theme.tubeBorderAlpha + 0.2));
  g.strokeEllipse(0, topY + 2, w + 10, 14);
  g.lineStyle(2, 0xffffff, 0.45);
  g.strokeEllipse(0, topY + 1, w + 4, 9);

  // Glossy Duolingo-style sticker highlight on left
  g.lineStyle(3.5, 0xffffff, 0.48);
  g.lineBetween(-r + 7, topY + 14, -r + 7, botY - r - 4);
  g.fillStyle(0xffffff, 0.55);
  g.fillCircle(-r + 7, botY - r + 4, 2.2);
}

function drawChimneyTube(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  theme: EventThemePalette
): void {
  const halfW = w / 2;
  const topY = -h / 2;
  const botY = h / 2;
  const wallW = Math.max(8, Math.round(w * 0.11));
  const baseH = 12;
  const rimH = 12;
  const rimOut = 5;

  const brickMain = 0xc94a38;
  const brickDark = 0x9b3124;
  const brickLight = 0xe36b56;
  const outlineColor = 0x4a1712;

  // Soft drop shadow
  g.fillStyle(0x4a1712, 0.22);
  g.fillRoundedRect(-halfW + 4, topY + 4, w, h, { tl: 4, tr: 4, bl: 12, br: 12 });

  // Transparent warm-dark flue center so balls inside stay crisp and readable
  g.fillStyle(0x160c0b, 0.44);
  g.fillRoundedRect(-halfW + wallW - 1, topY + 2, w - (wallW - 1) * 2, h - baseH, {
    tl: 0,
    tr: 0,
    bl: 6,
    br: 6
  });
  g.fillStyle(theme.tubeGlass, theme.tubeGlassAlpha * 0.45);
  g.fillRoundedRect(-halfW + wallW - 1, topY + 2, w - (wallW - 1) * 2, h - baseH, {
    tl: 0,
    tr: 0,
    bl: 6,
    br: 6
  });

  // 2.5D dark elliptical chimney mouth opening
  g.fillStyle(0x1b0b0a, 0.85);
  g.fillEllipse(0, topY + 3, w - 4, 12);
  g.lineStyle(2.5, outlineColor, 0.9);
  g.strokeEllipse(0, topY + 3, w - 4, 12);

  // Left & right chunky 2.5D brick walls (left lit, right cel-shaded)
  const drawSideWall = (x: number, isLeft: boolean) => {
    const wallH = h - baseH + 2;
    g.fillStyle(isLeft ? brickMain : brickDark, 1);
    g.fillRoundedRect(x, topY + rimH - 2, wallW, wallH - rimH + 2, {
      tl: 0,
      tr: 0,
      bl: isLeft ? 8 : 0,
      br: isLeft ? 0 : 8
    });

    // Glossy left-edge sticker highlight
    if (isLeft) {
      g.fillStyle(brickLight, 0.65);
      g.fillRoundedRect(x + 2, topY + rimH + 2, 3, wallH - rimH - 8, 1.5);
    }

    // Mortar seams every 16px
    g.lineStyle(1.5, outlineColor, 0.65);
    for (let my = topY + rimH + 12; my < botY - baseH; my += 16) {
      g.lineBetween(x + 1, my, x + wallW - 1, my);
    }

    g.lineStyle(2.5, outlineColor, 0.95);
    g.strokeRoundedRect(x, topY + rimH - 2, wallW, wallH - rimH + 2, {
      tl: 0,
      tr: 0,
      bl: isLeft ? 8 : 0,
      br: isLeft ? 0 : 8
    });
  };

  drawSideWall(-halfW, true);
  drawSideWall(halfW - wallW, false);

  // Bottom brick base
  g.fillStyle(brickDark, 1);
  g.fillRoundedRect(-halfW, botY - baseH, w, baseH, { tl: 0, tr: 0, bl: 10, br: 10 });
  g.fillStyle(brickMain, 0.85);
  g.fillRect(-halfW + 3, botY - baseH + 2, w - 6, 4);
  g.lineStyle(2, outlineColor, 0.9);
  g.strokeRoundedRect(-halfW, botY - baseH, w, baseH, { tl: 0, tr: 0, bl: 10, br: 10 });

  // Flared chibi chimney crown caps (left & right only, keeping mouth open)
  const capW = wallW + rimOut + 3;
  const drawRimCap = (cx: number) => {
    g.fillStyle(brickMain, 1);
    g.fillRoundedRect(cx, topY, capW, rimH, 4);
    g.fillStyle(brickLight, 0.5);
    g.fillRoundedRect(cx + 2, topY + 2, capW - 4, 3, 2);
    g.lineStyle(2, outlineColor, 0.95);
    g.strokeRoundedRect(cx, topY, capW, rimH, 4);
  };
  drawRimCap(-halfW - rimOut);
  drawRimCap(halfW - wallW - 3);

  // Chunky 2.5D snow clumps with colored outline (Duolingo Chunky Cartoon style)
  const snowOutline = 0x5c7c9e;
  const drawChibiSnowCap = (sx: number, sy: number, sw: number) => {
    g.lineStyle(2, snowOutline, 0.9);
    g.fillStyle(0xc6e2ff, 1);
    g.fillRoundedRect(sx, sy + 2, sw, 10, 5);
    g.strokeRoundedRect(sx, sy + 2, sw, 10, 5);

    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(sx + 1, sy, sw - 2, 7, 3.5);
    g.fillCircle(sx + 4, sy + 6, 3.5);
    g.fillCircle(sx + sw - 4, sy + 6, 3.8);
  };

  // Snow on left & right top rim caps
  drawChibiSnowCap(-halfW - rimOut - 1, topY - 4, capW + 2);
  drawChibiSnowCap(halfW - wallW - 4, topY - 4, capW + 2);

  // Small chibi snow tufts clinging to the outer sides of both brick walls
  const midSnowY = topY + Math.round(h * 0.42);
  g.fillStyle(0xd8ecff, 0.95);
  g.fillCircle(-halfW - 1, midSnowY + 2, 4);
  g.fillCircle(halfW + 1, midSnowY + 12, 4);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(-halfW - 1.5, midSnowY, 4);
  g.fillCircle(-halfW + 1, midSnowY + 3, 2.5);
  g.fillCircle(halfW + 1.5, midSnowY + 10, 4);
  g.fillCircle(halfW - 1, midSnowY + 13, 2.5);
}

function drawBambooTube(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  theme: EventThemePalette
): void {
  const halfW = w / 2;
  const topY = -h / 2;
  const botY = h / 2;
  const wallW = Math.max(8, Math.round(w * 0.11));
  const baseH = 14;
  const rimH = 12;

  const bamMain = 0x7cb518;
  const bamDark = 0x558214;
  const bamLight = 0xaacc00;
  const nodeColor = 0xd4e09b;
  const outline = 0x2c4210;

  // Soft 2.5D drop shadow
  g.fillStyle(0x2c4210, 0.22);
  g.fillRoundedRect(-halfW + 4, topY + 6, w, h, { tl: 6, tr: 6, bl: 16, br: 16 });

  // Translucent warm-green interior so Chibi Animal Heads stay crisp
  g.fillStyle(0x0b1712, 0.42);
  g.fillRoundedRect(-halfW + wallW - 1, topY + 2, w - (wallW - 1) * 2, h - baseH, {
    tl: 0,
    tr: 0,
    bl: 10,
    br: 10
  });
  g.fillStyle(theme.tubeGlass, theme.tubeGlassAlpha * 0.6);
  g.fillRoundedRect(-halfW + wallW - 1, topY + 2, w - (wallW - 1) * 2, h - baseH, {
    tl: 0,
    tr: 0,
    bl: 10,
    br: 10
  });

  // 2.5D elliptical mouth opening
  g.fillStyle(0x13261b, 0.85);
  g.fillEllipse(0, topY + 3, w - 2, 12);
  g.lineStyle(2.5, outline, 0.9);
  g.strokeEllipse(0, topY + 3, w - 2, 12);

  // Left & right chunky 2.5D bamboo walls
  const drawWall = (x: number, isLeft: boolean) => {
    const wallH = h - baseH + 2;
    g.fillStyle(isLeft ? bamMain : bamDark, 1);
    g.fillRoundedRect(x, topY + 4, wallW, wallH - 4, {
      tl: 4,
      tr: 4,
      bl: isLeft ? 8 : 0,
      br: isLeft ? 0 : 8
    });

    if (isLeft) {
      g.fillStyle(bamLight, 0.65);
      g.fillRoundedRect(x + 2, topY + 8, 3, wallH - 14, 1.5);
    }

    g.lineStyle(2.5, outline, 0.95);
    g.strokeRoundedRect(x, topY + 4, wallW, wallH - 4, {
      tl: 4,
      tr: 4,
      bl: isLeft ? 8 : 0,
      br: isLeft ? 0 : 8
    });
  };
  drawWall(-halfW, true);
  drawWall(halfW - wallW, false);

  // Bamboo node rings (segmented joints) at 1/3 and 2/3 height on walls
  [topY + Math.round(h * 0.34), topY + Math.round(h * 0.67)].forEach(ny => {
    [-halfW - 2, halfW - wallW - 1].forEach((nx, i) => {
      g.fillStyle(i === 0 ? nodeColor : bamMain, 1);
      g.fillRoundedRect(nx, ny - 3, wallW + 3, 7, 3.5);
      g.lineStyle(2, outline, 0.9);
      g.strokeRoundedRect(nx, ny - 3, wallW + 3, 7, 3.5);
    });
  });

  // Rounded 2.5D bamboo bottom base
  g.fillStyle(bamDark, 1);
  g.fillRoundedRect(-halfW - 1, botY - baseH, w + 2, baseH, { tl: 2, tr: 2, bl: 14, br: 14 });
  g.fillStyle(bamMain, 0.85);
  g.fillRoundedRect(-halfW + 3, botY - baseH + 2, w - 6, 5, 2.5);
  g.lineStyle(2.5, outline, 0.95);
  g.strokeRoundedRect(-halfW - 1, botY - baseH, w + 2, baseH, { tl: 2, tr: 2, bl: 14, br: 14 });

  // Top rim cuffs (left & right)
  const capW = wallW + 5;
  [-halfW - 3, halfW - wallW - 2].forEach((cx, i) => {
    g.fillStyle(i === 0 ? bamLight : bamMain, 1);
    g.fillRoundedRect(cx, topY, capW, rimH, 5);
    g.lineStyle(2.5, outline, 0.95);
    g.strokeRoundedRect(cx, topY, capW, rimH, 5);
  });

  // Cute chunky bamboo leaf sprouting from top-left rim
  g.fillStyle(0x80ed99, 1);
  g.fillEllipse(-halfW - 6, topY + 2, 14, 7);
  g.lineStyle(2, outline, 0.95);
  g.strokeEllipse(-halfW - 6, topY + 2, 14, 7);
}

const TUBE_SKIN_DRAWERS: Record<TubeStyle, TubeSkinDrawer> = {
  glass: drawGlassTube,
  chimney: drawChimneyTube,
  bamboo: drawBambooTube
};

export function drawTubeSkinByStyle(
  g: Phaser.GameObjects.Graphics,
  w: number,
  h: number,
  theme: EventThemePalette
): void {
  const style: TubeStyle = theme.tubeStyle || 'glass';
  const drawer = TUBE_SKIN_DRAWERS[style] || drawGlassTube;
  drawer(g, w, h, theme);
}
