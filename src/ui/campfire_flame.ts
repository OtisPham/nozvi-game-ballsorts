import Phaser from 'phaser';
import { getStreakFlameTier, StreakFlameTierInfo } from '../core/streak';

export interface CampfireOptions {
  scale?: number;
  depth?: number;
  showBadge?: boolean;
  interactive?: boolean;
  onTap?: (info: StreakFlameTierInfo) => void;
}

/**
 * Animated cozy campfire/hearth for Win Streak visualization.
 * Evolves across 5 tiers: unlit logs (0) -> small warm fire (1-2) ->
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
    // Soft shadow under logs
    baseG.fillStyle(0x090d16, 0.55);
    baseG.fillEllipse(0, 8, 66, 18);

    // Small stones around firepit
    const stones = [
      { sx: -24, sy: 6, r: 6 },
      { sx: -12, sy: 10, r: 5.5 },
      { sx: 12, sy: 10, r: 5.5 },
      { sx: 24, sy: 6, r: 6 }
    ];
    stones.forEach((st) => {
      baseG.fillStyle(0x475569, 1);
      baseG.fillCircle(st.sx, st.sy, st.r);
      baseG.fillStyle(0x64748b, 0.7);
      baseG.fillCircle(st.sx - 1.5, st.sy - 1.5, st.r * 0.45);
    });

    // Crossed logs
    baseG.fillStyle(0x5c3419, 1);
    baseG.fillRoundedRect(-26, -3, 52, 11, 5);
    baseG.fillStyle(0x7c4a26, 1);
    baseG.fillRoundedRect(-22, -6, 44, 9, 4.5);
    // Warm ember bed when lit
    if (this.info.tier > 0) {
      baseG.fillStyle(this.info.colorInt, 0.85);
      baseG.fillEllipse(0, -3, 28, 9);
    } else {
      baseG.fillStyle(0x334155, 0.8);
      baseG.fillEllipse(0, -3, 22, 7);
    }
    this.container.add(baseG);

    // 3. Unlit smoke wisps OR multi-layered animated flame
    if (this.info.tier === 0) {
      for (let i = 0; i < 2; i++) {
        const wisp = scene.add.circle(-4 + i * 9, -12, 4.5, 0x94a3b8, 0.28);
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

      // Outer flame teardrop
      flameG.fillStyle(this.info.colorInt, 0.96);
      flameG.fillEllipse(0, -18, 34, 42);
      flameG.fillTriangle(-16, -18, 16, -18, 0, -50);

      // Side tongues for higher tiers
      if (this.info.tier >= 2) {
        flameG.fillStyle(this.info.glowInt, 0.9);
        flameG.fillEllipse(-12, -13, 14, 22);
        flameG.fillTriangle(-18, -14, -6, -14, -13, -34);
        flameG.fillEllipse(12, -13, 14, 22);
        flameG.fillTriangle(6, -14, 18, -14, 13, -34);
      }

      // Bright inner core
      flameG.fillStyle(this.info.innerColorInt, 0.95);
      flameG.fillEllipse(0, -12, 18, 24);
      flameG.fillTriangle(-8, -13, 8, -13, 0, -32);

      flameContainer.add(flameG);
      this.container.add(flameContainer);

      // Flicker & sway animation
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

      // Rising ember sparks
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

    // 4. Compact streak badge pill below logs
    if (showBadge) {
      const badgeBg = scene.add.graphics();
      badgeBg.fillStyle(0x0f172a, 0.92);
      badgeBg.fillRoundedRect(-31, 16, 62, 24, 12);
      badgeBg.lineStyle(1.5, this.info.colorInt, 0.85);
      badgeBg.strokeRoundedRect(-31, 16, 62, 24, 12);
      const badgeTxt = scene.add
        .text(0, 28, `🔥 ${Math.max(0, streak)}`, {
          fontFamily: 'sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: this.info.colorHex
        })
        .setOrigin(0.5);
      this.container.add([badgeBg, badgeTxt]);
    }

    // 5. Optional tap target
    if (interactive && opts.onTap) {
      const hitZone = scene.add
        .zone(0, -10, 92, 92)
        .setInteractive({ useHandCursor: true });
      hitZone.on('pointerdown', () => opts.onTap?.(this.info));
      this.container.add(hitZone);
    }
  }

  public destroy(): void {
    this.container.destroy();
  }
}
