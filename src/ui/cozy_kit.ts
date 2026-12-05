import Phaser from 'phaser';
import { BUTTON_TONE_MAP, COZY_PALETTE, CozyButtonTone } from '../config/ui_colors';
import { SoundManager } from '../audio/sound';

export function addCozyIcon(
  scene: Phaser.Scene,
  x: number,
  y: number,
  textureKey: string,
  size: number,
  fallbackColor: number = COZY_PALETTE.goldFace
): Phaser.GameObjects.GameObject {
  if (textureKey && scene.textures.exists(textureKey)) {
    return scene.add.image(x, y, textureKey).setDisplaySize(size, size);
  }
  const g = scene.add.graphics();
  g.fillStyle(fallbackColor, 1);
  g.fillCircle(x, y, size * 0.42);
  g.lineStyle(2.5, COZY_PALETTE.outline, 1);
  g.strokeCircle(x, y, size * 0.42);
  return g;
}

export function drawCozyCardGraphics(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number = 26,
  fillColor: number = COZY_PALETTE.creamCard,
  borderColor: number = COZY_PALETTE.outline,
  borderWidth: number = 3.5,
  shadowAlpha: number = 0.22
): void {
  if (shadowAlpha > 0) {
    g.fillStyle(COZY_PALETTE.shadow, shadowAlpha);
    g.fillRoundedRect(x, y + 7, w, h, radius);
  }
  g.fillStyle(fillColor, 1);
  g.fillRoundedRect(x, y, w, h, radius);

  // Subtle top cream sheen
  g.fillStyle(COZY_PALETTE.creamHighlight, 0.55);
  g.fillRoundedRect(x + 8, y + 4, w - 16, Math.min(22, h * 0.16), Math.max(6, radius - 8));

  // Inner soft caramel frame
  g.lineStyle(2, COZY_PALETTE.creamBorder, 0.75);
  g.strokeRoundedRect(x + 5, y + 5, w - 10, h - 10, Math.max(8, radius - 4));

  // Outer chunky cartoon outline (never pure black)
  g.lineStyle(borderWidth, borderColor, 0.95);
  g.strokeRoundedRect(x, y, w, h, radius);
}

export function drawVectorStar(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fillColor: number,
  strokeColor: number = COZY_PALETTE.outline,
  strokeWidth: number = 2.5
): void {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
  }
  g.fillStyle(fillColor, 1);
  g.fillPoints(pts, true);
  if (strokeWidth > 0) {
    g.lineStyle(strokeWidth, strokeColor, 0.95);
    g.strokePoints(pts, true, true);
  }
}

export interface CozyButtonOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  subLabel?: string;
  tone?: CozyButtonTone;
  iconKey?: string;
  iconSize?: number;
  fontSize?: string;
  radius?: number;
  disabled?: boolean;
  soundMgr?: SoundManager;
  onClick?: () => void;
}

export interface CozyButtonHandle {
  container: Phaser.GameObjects.Container;
  labelText: Phaser.GameObjects.Text;
  setEnabled: (enabled: boolean, newTone?: CozyButtonTone) => void;
  setLabel: (text: string) => void;
}

export function createCozyButton(scene: Phaser.Scene, opts: CozyButtonOptions): CozyButtonHandle {
  const {
    x,
    y,
    width,
    height,
    label,
    subLabel,
    iconKey,
    iconSize = Math.min(34, height - 18),
    fontSize = '18px',
    radius = Math.min(22, Math.round(height * 0.36)),
    soundMgr,
    onClick
  } = opts;

  let isEnabled = !opts.disabled;
  let currentTone: CozyButtonTone = isEnabled ? (opts.tone ?? 'emerald') : 'disabled';

  const cont = scene.add.container(x, y);
  const bg = scene.add.graphics();
  const faceGroup = scene.add.container(0, 0);

  const drawState = (pressed: boolean) => {
    const t = BUTTON_TONE_MAP[currentTone];
    const hw = width / 2;
    const hh = height / 2;
    const lipDepth = 5;
    const faceOffset = pressed ? 3 : 0;

    bg.clear();
    // Soft ground shadow
    bg.fillStyle(COZY_PALETTE.shadow, 0.22);
    bg.fillRoundedRect(-hw, -hh + 6, width, height, radius);

    // 3D extruded bottom lip
    bg.fillStyle(t.lip, 1);
    bg.fillRoundedRect(-hw, -hh + lipDepth, width, height - 2, radius);
    bg.lineStyle(2.5, COZY_PALETTE.outline, 0.95);
    bg.strokeRoundedRect(-hw, -hh + lipDepth, width, height - 2, radius);

    // Top tactile face
    bg.fillStyle(t.face, 1);
    bg.fillRoundedRect(-hw, -hh + faceOffset, width, height - lipDepth, radius);

    // Specular glossy highlight band
    bg.fillStyle(t.rim, 0.35);
    bg.fillRoundedRect(-hw + 10, -hh + 4 + faceOffset, width - 20, Math.max(6, Math.round((height - lipDepth) * 0.28)), Math.max(6, radius - 6));

    // Crisp warm espresso outline
    bg.lineStyle(2.5, COZY_PALETTE.outline, 0.95);
    bg.strokeRoundedRect(-hw, -hh + faceOffset, width, height - lipDepth, radius);

    faceGroup.setY(faceOffset - 2);
  };

  const hasIcon = Boolean(iconKey && scene.textures.exists(iconKey));
  const textY = subLabel ? -10 : 0;

  const lbl = scene.add
    .text(0, textY, label, {
      fontFamily: 'sans-serif',
      fontSize,
      fontStyle: 'bold',
      color: BUTTON_TONE_MAP[currentTone].text,
      align: 'center'
    })
    .setOrigin(0.5);

  const iconImg = hasIcon && iconKey
    ? scene.add.image(0, 0, iconKey).setDisplaySize(iconSize, iconSize)
    : null;
  if (iconImg) {
    faceGroup.add(iconImg);
  }
  faceGroup.add(lbl);

  let subTxt: Phaser.GameObjects.Text | null = null;
  if (subLabel) {
    subTxt = scene.add
      .text(0, 14, subLabel, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: currentTone === 'emerald' ? '#dcfce7' : COZY_PALETTE.inkBody
      })
      .setOrigin(0.5);
    faceGroup.add(subTxt);
  }

  const layoutFace = () => {
    lbl.setScale(1);
    const maxW = width - 26;
    if (iconImg) {
      const gap = 8;
      const availTextW = Math.max(40, maxW - iconSize - gap);
      if (lbl.width > availTextW) {
        lbl.setScale(availTextW / lbl.width);
      }
      const drawnLblW = lbl.width * lbl.scaleX;
      const totalW = iconSize + gap + drawnLblW;
      const iconX = -totalW / 2 + iconSize / 2;
      const lblX = iconX + iconSize / 2 + gap + drawnLblW / 2;
      iconImg.setX(iconX);
      lbl.setX(lblX);
      if (subTxt) subTxt.setX(lblX);
    } else {
      if (lbl.width > maxW) {
        lbl.setScale(maxW / lbl.width);
      }
      lbl.setX(0);
      if (subTxt) subTxt.setX(0);
    }
  };
  layoutFace();

  cont.add([bg, faceGroup]);
  drawState(false);

  cont.setSize(width, height + 6);
  if (isEnabled && onClick) {
    cont.setInteractive({ useHandCursor: true });
  }

  cont.on('pointerdown', () => {
    if (!isEnabled) return;
    drawState(true);
    scene.tweens.killTweensOf(cont);
    scene.tweens.add({ targets: cont, scale: 0.97, duration: 60, ease: 'Quad.easeOut' });
  });

  cont.on('pointerup', () => {
    if (!isEnabled) return;
    drawState(false);
    scene.tweens.killTweensOf(cont);
    scene.tweens.add({ targets: cont, scale: 1, duration: 90, ease: 'Back.easeOut' });
    soundMgr?.playUiTap();
    onClick?.();
  });

  cont.on('pointerout', () => {
    if (!isEnabled) return;
    drawState(false);
    scene.tweens.killTweensOf(cont);
    cont.setScale(1);
  });

  return {
    container: cont,
    labelText: lbl,
    setEnabled(enabled: boolean, newTone?: CozyButtonTone) {
      isEnabled = enabled;
      currentTone = enabled ? (newTone ?? opts.tone ?? 'emerald') : 'disabled';
      lbl.setColor(BUTTON_TONE_MAP[currentTone].text);
      drawState(false);
      if (enabled) {
        cont.setInteractive({ useHandCursor: true });
      } else {
        cont.disableInteractive();
      }
    },
    setLabel(text: string) {
      lbl.setText(text);
      layoutFace();
    }
  };
}

export type BannerFlavor = 'gold' | 'coral' | 'teal';

export interface ModalShellOptions {
  width: number;
  height: number;
  title?: string;
  bannerFlavor?: BannerFlavor;
  bannerScale?: number;
  showClose?: boolean;
  depth?: number;
  soundMgr?: SoundManager;
  onClose?: () => void;
}

export interface ModalShellHandle {
  root: Phaser.GameObjects.Container;
  card: Phaser.GameObjects.Container;
  close: (playSound?: boolean) => void;
  onDestroy: (fn: () => void) => void;
}

export function createModalShell(scene: Phaser.Scene, opts: ModalShellOptions): ModalShellHandle {
  const {
    width,
    height,
    title,
    bannerFlavor = 'gold',
    bannerScale = 1,
    showClose = true,
    depth = 1000,
    soundMgr,
    onClose
  } = opts;

  const cleanupCallbacks: (() => void)[] = [];
  const root = scene.add.container(360, scene.scale.height / 2).setDepth(depth);

  // Full-viewport backdrop + input blocker
  const backdrop = scene.add.graphics();
  backdrop.fillStyle(COZY_PALETTE.backdrop, COZY_PALETTE.backdropAlpha);
  backdrop.fillRect(-360, -scene.scale.height / 2, 720, scene.scale.height);
  root.add(backdrop);

  const blocker = scene.add.zone(0, 0, 720, scene.scale.height).setInteractive();
  root.add(blocker);

  const card = scene.add.container(0, 0);
  const panelG = scene.add.graphics();
  drawCozyCardGraphics(panelG, -width / 2, -height / 2, width, height, 30);
  card.add(panelG);

  // Overlapping 2.5D Canva Ribbon Banner
  if (title) {
    const bannerY = -height / 2 + 4;
    const bannerKey = bannerFlavor === 'coral'
      ? 'ui_banner_coral'
      : bannerFlavor === 'teal'
        ? 'ui_banner_teal'
        : 'ui_banner_gold';
    const bW = Math.min(width - 28, Math.round(416 * bannerScale));
    const bH = Math.round(bW * (144 / 384));

    if (scene.textures.exists(bannerKey)) {
      const bImg = scene.add.image(0, bannerY, bannerKey).setDisplaySize(bW, bH);
      card.add(bImg);
    } else {
      const fb = scene.add.graphics();
      const fill = bannerFlavor === 'coral' ? COZY_PALETTE.coralFace : bannerFlavor === 'teal' ? COZY_PALETTE.tealFace : COZY_PALETTE.goldFace;
      fb.fillStyle(fill, 1);
      fb.fillRoundedRect(-bW / 2, bannerY - 30, bW, 60, 26);
      fb.lineStyle(3, COZY_PALETTE.outline, 1);
      fb.strokeRoundedRect(-bW / 2, bannerY - 30, bW, 60, 26);
      card.add(fb);
    }

    const titleColor = bannerFlavor === 'gold' ? '#4a2504' : '#ffffff';
    const titleStroke = bannerFlavor === 'gold' ? '#fff4d2' : '#4f1e0e';
    const titleTxt = scene.add
      .text(0, bannerY - 6, title, {
        fontFamily: 'sans-serif',
        fontSize: title.length > 20 ? '21px' : '25px',
        fontStyle: 'bold',
        color: titleColor,
        stroke: titleStroke,
        strokeThickness: bannerFlavor === 'gold' ? 3 : 5
      })
      .setOrigin(0.5);
    card.add(titleTxt);
  }

  let closed = false;
  const close = (playSound = true) => {
    if (closed) return;
    closed = true;
    if (playSound) soundMgr?.playModalClose();
    cleanupCallbacks.forEach(fn => {
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    });
    root.destroy();
    onClose?.();
  };

  if (showClose) {
    const cx = width / 2 - 12;
    const cy = -height / 2 + 12;
    const closeBtn = scene.add.container(cx, cy);
    const cg = scene.add.graphics();
    cg.fillStyle(COZY_PALETTE.shadow, 0.24);
    cg.fillCircle(0, 4, 23);
    cg.fillStyle(COZY_PALETTE.coralFace, 1);
    cg.fillCircle(0, 0, 23);
    cg.lineStyle(3, COZY_PALETTE.outline, 1);
    cg.strokeCircle(0, 0, 23);
    // Crisp vector X (zero Unicode character dependency)
    cg.lineStyle(3.5, 0xffffff, 1);
    cg.lineBetween(-7, -7, 7, 7);
    cg.lineBetween(-7, 7, 7, -7);
    closeBtn.add(cg);
    closeBtn.setSize(52, 52).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => close(true));
    card.add(closeBtn);
  }

  root.add(card);

  // Tactile pop-in entrance
  card.setScale(0.86).setAlpha(0);
  scene.tweens.add({
    targets: card,
    scale: 1,
    alpha: 1,
    duration: 210,
    ease: 'Back.easeOut'
  });
  soundMgr?.playModalOpen();

  return {
    root,
    card,
    close,
    onDestroy(fn: () => void) {
      cleanupCallbacks.push(fn);
    }
  };
}

export interface CozyToggleOptions {
  x: number;
  y: number;
  width?: number;
  label: string;
  iconKey: string;
  iconBgColor?: number;
  getValue: () => boolean;
  onToggle: () => void;
  soundMgr?: SoundManager;
}

export function createCozyToggleRow(scene: Phaser.Scene, opts: CozyToggleOptions): Phaser.GameObjects.Container {
  const width = opts.width ?? 460;
  const hw = width / 2;
  const row = scene.add.container(opts.x, opts.y);

  const bg = scene.add.graphics();
  bg.fillStyle(COZY_PALETTE.creamWell, 1);
  bg.fillRoundedRect(-hw, -34, width, 68, 18);
  bg.lineStyle(2, COZY_PALETTE.creamBorder, 0.95);
  bg.strokeRoundedRect(-hw, -34, width, 68, 18);

  // Icon badge tile
  bg.fillStyle(opts.iconBgColor ?? COZY_PALETTE.creamCardLight, 1);
  bg.fillRoundedRect(-hw + 12, -22, 44, 44, 12);
  bg.lineStyle(2, COZY_PALETTE.outline, 0.85);
  bg.strokeRoundedRect(-hw + 12, -22, 44, 44, 12);
  row.add(bg);

  row.add(addCozyIcon(scene, -hw + 34, 0, opts.iconKey, 30));

  row.add(
    scene.add
      .text(-hw + 70, 0, opts.label, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0, 0.5)
  );

  // Animated Toggle Switch
  const switchCont = scene.add.container(hw - 48, 0);
  const track = scene.add.graphics();
  const knob = scene.add.graphics();
  knob.fillStyle(COZY_PALETTE.shadow, 0.24);
  knob.fillCircle(0, 2, 13);
  knob.fillStyle(0xffffff, 1);
  knob.fillCircle(0, 0, 13);
  knob.lineStyle(2, COZY_PALETTE.outline, 0.9);
  knob.strokeCircle(0, 0, 13);

  const drawTrack = (on: boolean) => {
    track.clear();
    track.fillStyle(on ? COZY_PALETTE.emeraldFace : 0xc6b49d, 1);
    track.fillRoundedRect(-33, -17, 66, 34, 17);
    track.lineStyle(2.5, COZY_PALETTE.outline, 0.9);
    track.strokeRoundedRect(-33, -17, 66, 34, 17);
  };

  const initOn = opts.getValue();
  drawTrack(initOn);
  knob.setX(initOn ? 15 : -15);
  switchCont.add([track, knob]);
  row.add(switchCont);

  row.setSize(width, 68).setInteractive({ useHandCursor: true });
  row.on('pointerdown', () => {
    opts.onToggle();
    const nowOn = opts.getValue();
    drawTrack(nowOn);
    scene.tweens.killTweensOf(knob);
    scene.tweens.add({
      targets: knob,
      x: nowOn ? 15 : -15,
      duration: 140,
      ease: 'Back.easeOut'
    });
    opts.soundMgr?.playToggle(nowOn);
  });

  return row;
}
