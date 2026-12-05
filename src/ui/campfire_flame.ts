import Phaser from 'phaser';
import { getStreakFlameTier, StreakFlameTierInfo } from '../core/streak';
import { COZY_PALETTE } from '../config/ui_colors';

export interface CampfireOptions {
  scale?: number;
  depth?: number;
  showBadge?: boolean;
  interactive?: boolean;
  onTap?: (info: StreakFlameTierInfo) => void;
}

/**
 * Animated cozy campfire/hearth for Win Streak visualization.
 * Evolves across 5 tiers: unlit logs (0) -> warm embers (1-2) ->
 * cozy flame (3-4) -> blazing hearth (5-9) -> mythic blue flame (10+).
 */
export class CampfireFlame {
  public readonly container: Phaser.GameObjects.Container;
  public readonly info: StreakFlameTierInfo;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    streak: number,
    opts: CampfireOptions = {}
  ) {
    const scale = opts.scale ?? 1;
    const depth = opts.depth ?? 6;
    const showBadge = opts.showBadge ?? true;
    const interactive = opts.interactive ?? false;

    this.info = getStreakFlameTier(streak);
    this.container = scene.add.container(x, y).setDepth(depth).setScale(scale);

    // 1. Warm ambient hearth glow (behind logs & flame)
    if (this.info.tier > 0) {
      const glowRadius = 36 + this.info.tier * 14;
      const outerGlow = scene.add.circle(0, -18, glowRadius, this.info.glowInt, 0.14 + this.info.tier * 0.035);
      const innerGlow = scene.add.circle(0, -16, glowRadius * 0.56, this.info.innerColorInt, 0.12 + this.info.tier * 0.025);
      this.container.add([outerGlow, innerGlow]);

      scene.tweens.add({
        targets: outerGlow,
        scaleX: 1.12,
        scaleY: 1.08,
        alpha: 0.22 + this.info.tier * 0.04,
        duration: 950 - this.info.tier * 70,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
      scene.tweens.add({
        targets: innerGlow,
        scaleX: 1.15,
        scaleY: 1.12,
        duration: 620,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }

    // 2. Hearth stones & crossed wooden logs
    const baseG = scene.add.graphics();
    baseG.fillStyle(COZY_PALETTE.shadow, 0.25);
    baseG.fillEllipse(0, 9, 68, 18);

    const stones = [
      { sx: -24, sy: 6, r: 6 },
      { sx: -12, sy: 10, r: 5.5 },
      { sx: 12, sy: 10, r: 5.5 },
      { sx: 24, sy: 6, r: 6 }
    ];
    stones.forEach((st) => {
      baseG.fillStyle(0x78716c, 1);
      baseG.fillCircle(st.sx, st.sy, st.r);
      baseG.lineStyle(1.5, COZY_PALETTE.outline, 0.85);
      baseG.strokeCircle(st.sx, st.sy, st.r);
      baseG.fillStyle(0xa8a29e, 0.75);
      baseG.fillCircle(st.sx - 1.5, st.sy - 1.5, st.r * 0.42);
    });

    // Crossed logs with warm brown outline
    baseG.fillStyle(0x6b3a1b, 1);
    baseG.fillRoundedRect(-26, -3, 52, 11, 5);
    baseG.lineStyle(2, COZY_PALETTE.outline, 0.9);
    baseG.strokeRoundedRect(-26, -3, 52, 11, 5);

    baseG.fillStyle(0x8c512a, 1);
    baseG.fillRoundedRect(-22, -6, 44, 9, 4.5);
    baseG.strokeRoundedRect(-22, -6, 44, 9, 4.5);

    if (this.info.tier > 0) {
      baseG.fillStyle(this.info.colorInt, 0.88);
      baseG.fillEllipse(0, -3, 28, 9);
    } else {
      baseG.fillStyle(0x57534e, 0.75);
      baseG.fillEllipse(0, -3, 22, 7);
    }
    this.container.add(baseG);

    // 3. Unlit smoke wisps OR multi-layered animated flame
    if (this.info.tier === 0) {
      for (let i = 0; i < 2; i++) {
        const wisp = scene.add.circle(-4 + i * 9, -12, 4.5, 0xa8a29e, 0.34);
        this.container.add(wisp);
        scene.tweens.add({
          targets: wisp,
          y: -36 - i * 8,
          x: -2 + i * 10,
          alpha: 0,
          scale: 1.5,
          duration: 1700 + i * 400,
          delay: i * 650,
          repeat: -1,
          ease: 'Sine.easeOut'
        });
      }
    } else {
      const fScale = this.info.flameScale;
      const flameContainer = scene.add.container(0, -4).setScale(fScale);
      const flameG = scene.add.graphics();

      flameG.fillStyle(this.info.colorInt, 0.96);
      flameG.fillEllipse(0, -18, 34, 42);
      flameG.fillTriangle(-16, -18, 16, -18, 0, -50);

      if (this.info.tier >= 2) {
        flameG.fillStyle(this.info.glowInt, 0.9);
        flameG.fillEllipse(-12, -13, 14, 22);
        flameG.fillTriangle(-18, -14, -6, -14, -13, -34);
        flameG.fillEllipse(12, -13, 14, 22);
        flameG.fillTriangle(6, -14, 18, -14, 13, -34);
      }

      flameG.fillStyle(this.info.innerColorInt, 0.95);
      flameG.fillEllipse(0, -12, 18, 24);
      flameG.fillTriangle(-8, -13, 8, -13, 0, -32);

      flameContainer.add(flameG);
      this.container.add(flameContainer);

      scene.tweens.add({
        targets: flameContainer,
        scaleY: fScale * 1.12,
        scaleX: fScale * 0.94,
        angle: 3,
        duration: 280,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });

      for (let i = 0; i < this.info.emberCount; i++) {
        const startX = ((i % 3) - 1) * 9;
        const spark = scene.add.circle(startX, -18, i % 2 === 0 ? 2.5 : 2, this.info.innerColorInt, 0.9);
        this.container.add(spark);
        scene.tweens.add({
          targets: spark,
          y: -52 - (i % 3) * 14 * fScale,
          x: startX + (i % 2 === 0 ? 10 : -10),
          alpha: 0,
          scale: 0.3,
          duration: 1050 + (i % 4) * 240,
          delay: i * 190,
          repeat: -1,
          ease: 'Quad.easeOut'
        });
      }
    }

    // 4. Warm Cream Cozy Streak Badge Pill below logs (Canva flame icon, zero emoji)
    if (showBadge) {
      const badgeBg = scene.add.graphics();
      badgeBg.fillStyle(COZY_PALETTE.shadow, 0.2);
      badgeBg.fillRoundedRect(-35, 19, 70, 26, 13);
      badgeBg.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
      badgeBg.fillRoundedRect(-35, 16, 70, 26, 13);
      badgeBg.lineStyle(2, this.info.tier > 0 ? this.info.colorInt : COZY_PALETTE.creamBorder, 0.95);
      badgeBg.strokeRoundedRect(-35, 16, 70, 26, 13);
      this.container.add(badgeBg);

      if (scene.textures.exists('ui_icon_flame')) {
        const flIc = scene.add.image(-14, 29, 'ui_icon_flame').setDisplaySize(18, 18);
        if (this.info.tier === 0) flIc.setTint(0x9ca3af);
        this.container.add(flIc);
      } else {
        const dot = scene.add.circle(-14, 29, 5, this.info.colorInt, 1);
        this.container.add(dot);
      }

      const badgeTxt = scene.add
        .text(8, 29, `${Math.max(0, streak)}`, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: this.info.tier > 0 ? this.info.colorHex : COZY_PALETTE.inkMuted
        })
        .setOrigin(0.5);
      this.container.add(badgeTxt);
    }

    // 5. Optional tap target
    if (interactive && opts.onTap) {
      const hitZone = scene.add
        .zone(0, -10, 96, 96)
        .setInteractive({ useHandCursor: true });
      hitZone.on('pointerdown', () => opts.onTap?.(this.info));
      this.container.add(hitZone);
    }
  }

  public destroy(): void {
    this.container.destroy();
  }
}
