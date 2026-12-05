import Phaser from 'phaser';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState } from '../core/meta';
import { SoundManager } from '../audio/sound';
import { EnergyState, MAX_LIVES } from '../core/energy';
import { COZY_PALETTE } from '../config/ui_colors';
import { CapybaraMascot, resolveAvatarTexture } from '../rigby/capybara_mascot';
import { getScreenLayout, ScreenLayout } from './layout';
import { addCozyIcon, createCozyButton, drawVectorStar } from '../ui/cozy_kit';
import { openCozyOutOfLivesModal } from '../ui/modals_shared';

export class MapScene extends Phaser.Scene {
  private progression!: ProgressionState;
  private meta!: MetaState;
  private settings!: GameSettings;
  private energy!: EnergyState;
  private soundMgr!: SoundManager;
  private layout!: ScreenLayout;

  private mapContainer!: Phaser.GameObjects.Container;
  private selectedStage: number = 1;
  private stageTitleTxt!: Phaser.GameObjects.Text;
  private stageSubTxt!: Phaser.GameObjects.Text;
  private coinsTopTxt!: Phaser.GameObjects.Text;
  private selectionRing!: Phaser.GameObjects.Graphics;
  private nodePositions: Map<number, { x: number; y: number }> = new Map();
  private activeModal: Phaser.GameObjects.Container | null = null;
  private scrollY: number = 0;
  private minScrollY: number = 0;
  private maxScrollY: number = 0;

  constructor() {
    super('MapScene');
  }

  create() {
    const data = StorageService.load();
    this.progression = data.progression;
    this.meta = data.meta;
    this.settings = data.settings;
    this.energy = data.energy;
    this.soundMgr = new SoundManager(this.settings.soundEnabled, this.settings.musicEnabled !== false);
    this.soundMgr.startBGM(this.meta.getTheme().id === 'christmas' ? 'winter' : 'home');
    this.input.once('pointerdown', () => this.soundMgr.unlock());

    this.events.once('shutdown', () => {
      this.soundMgr.stopBGM();
      if (this.activeModal) {
        this.activeModal.destroy();
        this.activeModal = null;
      }
    });

    this.selectedStage = this.progression.current_level;
    this.cameras.main.setBackgroundColor(0xefe6d8);
    this.layout = getScreenLayout(this);

    this.buildScrollableMap();
    this.buildTopOverlayBar();
    this.buildStagePreviewBar();
    this.setupScrollControls();
  }

  private tryLaunchSelectedStage() {
    if (!this.energy.hasLife()) {
      if (this.activeModal) {
        this.activeModal.destroy();
        this.activeModal = null;
      }
      this.activeModal = openCozyOutOfLivesModal(this, {
        meta: this.meta,
        energy: this.energy,
        soundMgr: this.soundMgr,
        onWatchAd: () => {
          this.energy.addLives(1);
          StorageService.save(this.progression, this.meta, this.settings, this.energy);
          this.soundMgr.playRewardClaim();
          this.activeModal = null;
          this.updateStagePreview();
        },
        onBuyWithCoins: () => {
          this.meta.coins -= 100;
          this.energy.addLives(MAX_LIVES);
          StorageService.save(this.progression, this.meta, this.settings, this.energy);
          this.soundMgr.playRewardClaim();
          this.coinsTopTxt?.setText(this.meta.coins.toLocaleString('en-US'));
          this.activeModal = null;
          this.updateStagePreview();
        },
        onRestoredByTimer: () => {
          this.activeModal = null;
          this.updateStagePreview();
        },
        onClosed: () => {
          this.activeModal = null;
        }
      });
      return;
    }
    this.scene.start('GameScene', { level: this.selectedStage });
  }

  private buildScrollableMap() {
    this.mapContainer = this.add.container(0, 0);
    this.nodePositions.clear();

    const totalNodes = Math.max(20, this.progression.max_unlocked_level + 6);
    const stepY = 175;
    const baseY = 980;

    const points: { lv: number; x: number; y: number }[] = [];
    for (let i = 0; i < totalNodes; i++) {
      const lv = i + 1;
      const x = 360 + Math.sin(i * 0.85) * 185;
      const y = baseY - i * stepY;
      points.push({ lv, x, y });
      this.nodePositions.set(lv, { x, y });
    }

    // Scenic Cozy Meadow Hills & Decorative Stepping Dots
    const bgG = this.add.graphics();
    for (let i = 0; i < totalNodes; i++) {
      const hillY = baseY + 60 - i * 210;
      const isLeft = i % 2 === 0;
      bgG.fillStyle(i % 3 === 0 ? 0xe6d6bf : 0xe9dbc6, 0.72);
      bgG.fillEllipse(isLeft ? 120 : 600, hillY, 440, 210);
      // Tiny meadow tufts
      const tx = isLeft ? 580 : 140;
      bgG.fillStyle(0xb7d9b0, 0.55);
      bgG.fillCircle(tx, hillY - 40, 20);
      bgG.fillCircle(tx + 22, hillY - 34, 15);
      bgG.fillStyle(0xf8ebd9, 0.8);
      bgG.fillCircle(80 + ((i * 157) % 560), hillY - 90, 6);
    }
    this.mapContainer.add(bgG);

    // Winding Trail Path (Cream border + Emerald unlocked / Warm Sand locked)
    const pathG = this.add.graphics();
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const isUnlockedSeg = p2.lv <= this.progression.max_unlocked_level;

      // Path outer espresso edge
      pathG.lineStyle(18, COZY_PALETTE.outline, 0.22);
      this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);

      if (isUnlockedSeg) {
        pathG.lineStyle(12, COZY_PALETTE.emeraldLip, 0.9);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
        pathG.lineStyle(7, COZY_PALETTE.emeraldFace, 1);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
      } else {
        pathG.lineStyle(10, COZY_PALETTE.creamBorder, 0.85);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
      }
    }
    this.mapContainer.add(pathG);

    // Selection highlight ring (tracks selectedStage)
    this.selectionRing = this.add.graphics();
    this.mapContainer.add(this.selectionRing);

    // Bonus Gift Chest along trail near current level
    const chestIdx = Math.min(points.length - 2, Math.max(1, this.progression.current_level - 2));
    const cp1 = points[chestIdx];
    const cp2 = points[chestIdx + 1];
    const chestX = (cp1.x + cp2.x) / 2 - 52;
    const chestY = (cp1.y + cp2.y) / 2;
    const chestCont = this.add.container(chestX, chestY);
    const chBg = this.add.graphics();
    chBg.fillStyle(COZY_PALETTE.shadow, 0.18);
    chBg.fillRoundedRect(-36, -32, 72, 72, 20);
    chBg.fillStyle(COZY_PALETTE.creamCardLight, 1);
    chBg.fillRoundedRect(-36, -36, 72, 72, 20);
    chBg.lineStyle(3, COZY_PALETTE.goldLip, 1);
    chBg.strokeRoundedRect(-36, -36, 72, 72, 20);
    chestCont.add(chBg);
    chestCont.add(addCozyIcon(this, 0, -4, 'ui_icon_gift', 48));

    const chBadgeBg = this.add.graphics();
    chBadgeBg.fillStyle(COZY_PALETTE.coralFace, 1);
    chBadgeBg.fillRoundedRect(-30, 22, 60, 22, 11);
    chBadgeBg.lineStyle(2, COZY_PALETTE.outline, 0.9);
    chBadgeBg.strokeRoundedRect(-30, 22, 60, 22, 11);
    const chBadgeTxt = this.add
      .text(0, 33, '+30', {
        fontFamily: 'sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff'
      })
      .setOrigin(0.5);
    chestCont.add([chBadgeBg, chBadgeTxt]);

    let chestClaimed = false;
    chestCont.setSize(76, 76).setInteractive({ useHandCursor: true });
    chestCont.on('pointerdown', () => {
      if (chestClaimed) return;
      chestClaimed = true;
      this.soundMgr.playRewardClaim();
      this.meta.coins += 30;
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.coinsTopTxt?.setText(this.meta.coins.toLocaleString('en-US'));
      chBadgeBg.clear();
      chBadgeBg.fillStyle(COZY_PALETTE.emeraldFace, 1);
      chBadgeBg.fillRoundedRect(-32, 22, 64, 22, 11);
      chBadgeBg.lineStyle(2, COZY_PALETTE.outline, 0.9);
      chBadgeBg.strokeRoundedRect(-32, 22, 64, 22, 11);
      chBadgeTxt.setText('DONE');
      this.tweens.add({ targets: chestCont, scale: 1.14, duration: 120, yoyo: true });
    });
    this.mapContainer.add(chestCont);

    // Draw Level Medallions
    points.forEach(pt => {
      const isCurrent = pt.lv === this.progression.current_level;
      const isUnlocked = pt.lv <= this.progression.max_unlocked_level;
      const isDone = pt.lv < this.progression.max_unlocked_level;
      const isBoss = pt.lv >= 10 && pt.lv % 10 === 0;

      const node = this.add.container(pt.x, pt.y);
      const ng = this.add.graphics();

      if (isCurrent) {
        // Large Glowing Gold & Emerald Current Medallion
        ng.fillStyle(COZY_PALETTE.emeraldFace, 0.22);
        ng.fillCircle(0, 0, 56);
        ng.fillStyle(COZY_PALETTE.shadow, 0.24);
        ng.fillCircle(0, 6, 44);
        ng.fillStyle(COZY_PALETTE.emeraldLip, 1);
        ng.fillCircle(0, 3, 44);
        ng.fillStyle(COZY_PALETTE.emeraldFace, 1);
        ng.fillCircle(0, 0, 44);
        ng.lineStyle(3.5, COZY_PALETTE.outline, 1);
        ng.strokeCircle(0, 0, 44);
        node.add(ng);

        node.add(
          this.add
            .text(0, -2, `${pt.lv}`, {
              fontFamily: 'sans-serif',
              fontSize: '30px',
              fontStyle: 'bold',
              color: '#ffffff',
              stroke: COZY_PALETTE.inkPrimary,
              strokeThickness: 4
            })
            .setOrigin(0.5)
        );

        // Player Avatar Medallion + READY tag above current node
        const avG = this.add.graphics();
        avG.fillStyle(COZY_PALETTE.shadow, 0.18);
        avG.fillCircle(0, -68, 25);
        avG.fillStyle(COZY_PALETTE.creamCardLight, 1);
        avG.fillCircle(0, -71, 25);
        avG.lineStyle(2.5, COZY_PALETTE.outline, 1);
        avG.strokeCircle(0, -71, 25);

        avG.fillStyle(COZY_PALETTE.goldFace, 1);
        avG.fillRoundedRect(-40, -114, 80, 24, 12);
        avG.lineStyle(2, COZY_PALETTE.outline, 1);
        avG.strokeRoundedRect(-40, -114, 80, 24, 12);
        node.add(avG);

        const avKey = resolveAvatarTexture(this, this.settings.avatarId);
        if (avKey) {
          node.add(this.add.image(0, -72, avKey).setDisplaySize(38, 38));
        }
        node.add(
          this.add
            .text(0, -102, 'READY', {
              fontFamily: 'sans-serif',
              fontSize: '11px',
              fontStyle: 'bold',
              color: COZY_PALETTE.inkOnGold
            })
            .setOrigin(0.5)
        );

        const tapBg = this.add.graphics();
        tapBg.fillStyle(COZY_PALETTE.creamCardLight, 0.96);
        tapBg.fillRoundedRect(-54, 44, 108, 24, 12);
        tapBg.lineStyle(2, COZY_PALETTE.outline, 0.9);
        tapBg.strokeRoundedRect(-54, 44, 108, 24, 12);
        node.add(tapBg);
        node.add(
          this.add
            .text(0, 56, 'TAP TO PLAY', {
              fontFamily: 'sans-serif',
              fontSize: '11px',
              fontStyle: 'bold',
              color: '#15803d'
            })
            .setOrigin(0.5)
        );

        this.tweens.add({
          targets: node,
          scale: 1.05,
          duration: 900,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        });
      } else if (isBoss) {
        // Boss Milestone Node (Coral & Gold Crest)
        ng.fillStyle(COZY_PALETTE.coralFace, 0.18);
        ng.fillCircle(0, 0, 48);
        ng.fillStyle(COZY_PALETTE.shadow, 0.22);
        ng.fillCircle(0, 5, 38);
        ng.fillStyle(isUnlocked ? COZY_PALETTE.coralLip : COZY_PALETTE.creamBorder, 1);
        ng.fillCircle(0, 2, 38);
        ng.fillStyle(isUnlocked ? COZY_PALETTE.coralFace : COZY_PALETTE.creamWell, 1);
        ng.fillCircle(0, 0, 38);
        ng.lineStyle(3, COZY_PALETTE.outline, 1);
        ng.strokeCircle(0, 0, 38);

        ng.fillStyle(COZY_PALETTE.goldFace, 1);
        ng.fillRoundedRect(-30, 24, 60, 20, 10);
        ng.lineStyle(2, COZY_PALETTE.outline, 1);
        ng.strokeRoundedRect(-30, 24, 60, 20, 10);
        node.add(ng);

        node.add(addCozyIcon(this, 0, -14, 'ui_icon_flame', 22));
        node.add(
          this.add
            .text(0, 9, `${pt.lv}`, {
              fontFamily: 'sans-serif',
              fontSize: '18px',
              fontStyle: 'bold',
              color: isUnlocked ? '#ffffff' : COZY_PALETTE.inkMuted
            })
            .setOrigin(0.5)
        );
        node.add(
          this.add
            .text(0, 34, 'BOSS', {
              fontFamily: 'sans-serif',
              fontSize: '10px',
              fontStyle: 'bold',
              color: COZY_PALETTE.inkOnGold
            })
            .setOrigin(0.5)
        );
      } else if (isUnlocked) {
        // Completed / Unlocked Warm Cream Medallion
        ng.fillStyle(COZY_PALETTE.shadow, 0.18);
        ng.fillCircle(0, 5, 36);
        ng.fillStyle(COZY_PALETTE.creamWellDark, 1);
        ng.fillCircle(0, 2, 36);
        ng.fillStyle(COZY_PALETTE.creamCardLight, 1);
        ng.fillCircle(0, 0, 36);
        ng.lineStyle(3, COZY_PALETTE.outline, 1);
        ng.strokeCircle(0, 0, 36);
        node.add(ng);
        node.add(
          this.add
            .text(0, 0, `${pt.lv}`, {
              fontFamily: 'sans-serif',
              fontSize: '21px',
              fontStyle: 'bold',
              color: COZY_PALETTE.inkPrimary
            })
            .setOrigin(0.5)
        );
        if (isDone) {
          const starsG = this.add.graphics();
          drawVectorStar(starsG, -17, 45, 7, 3.2, COZY_PALETTE.goldFace, COZY_PALETTE.outline, 1.5);
          drawVectorStar(starsG, 0, 47, 8, 3.6, COZY_PALETTE.goldFace, COZY_PALETTE.outline, 1.5);
          drawVectorStar(starsG, 17, 45, 7, 3.2, COZY_PALETTE.goldFace, COZY_PALETTE.outline, 1.5);
          node.add(starsG);
        }
      } else {
        // Locked Future Medallion
        ng.fillStyle(COZY_PALETTE.creamWellDark, 0.96);
        ng.fillCircle(0, 0, 33);
        ng.lineStyle(2.5, COZY_PALETTE.creamBorder, 1);
        ng.strokeCircle(0, 0, 33);
        node.add(ng);
        node.add(addCozyIcon(this, 0, -7, 'ui_icon_lock', 22));
        node.add(
          this.add
            .text(0, 14, `${pt.lv}`, {
              fontFamily: 'sans-serif',
              fontSize: '14px',
              fontStyle: 'bold',
              color: COZY_PALETTE.inkMuted
            })
            .setOrigin(0.5)
        );
      }

      if (isUnlocked) {
        node.setSize(88, 88).setInteractive({ useHandCursor: true });
        node.on('pointerdown', () => {
          this.soundMgr.playUiTap();
          if (this.selectedStage === pt.lv) {
            this.tryLaunchSelectedStage();
          } else {
            this.selectedStage = pt.lv;
            this.updateStagePreview();
          }
        });
      }

      this.mapContainer.add(node);
    });

    const curPt = points[Math.max(0, Math.min(points.length - 1, this.progression.current_level - 1))];
    this.minScrollY = -120;
    this.maxScrollY = Math.max(0, (totalNodes - 4) * stepY);
    this.scrollY = Phaser.Math.Clamp(620 - curPt.y, this.minScrollY, this.maxScrollY);
    this.mapContainer.y = this.scrollY;
  }

  private drawSmoothSegment(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number) {
    const steps = 14;
    g.beginPath();
    g.moveTo(x1, y1);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const ease = t * t * (3 - 2 * t);
      const px = x1 + (x2 - x1) * ease;
      const py = y1 + (y2 - y1) * t;
      g.lineTo(px, py);
    }
    g.strokePath();
  }

  private setupScrollControls() {
    let lastY = 0;
    let dragging = false;

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.activeModal) return;
      const headerBottom = 118 + this.layout.safeTop;
      const previewTop = this.layout.height - this.layout.safeBottom - 130;
      if (p.y > headerBottom && p.y < previewTop) {
        dragging = true;
        lastY = p.y;
      }
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!dragging) return;
      const dy = p.y - lastY;
      lastY = p.y;
      this.scrollY = Phaser.Math.Clamp(this.scrollY + dy, this.minScrollY, this.maxScrollY);
      this.mapContainer.y = this.scrollY;
    });

    this.input.on('pointerup', () => {
      dragging = false;
    });

    this.input.on('wheel', (_p: any, _gx: any, _gy: any, deltaY: number) => {
      if (this.activeModal) return;
      this.scrollY = Phaser.Math.Clamp(this.scrollY - deltaY * 0.6, this.minScrollY, this.maxScrollY);
      this.mapContainer.y = this.scrollY;
    });
  }

  private buildTopOverlayBar() {
    const safeTop = this.layout.safeTop;
    const g = this.add.graphics();
    g.fillStyle(0xefe6d8, 0.94);
    g.fillRect(0, 0, 720, 118 + safeTop);

    // Home Back Button (Canva cottage icon)
    const backBtn = createCozyButton(this, {
      x: 78,
      y: 42 + safeTop,
      width: 118,
      height: 50,
      label: 'Home',
      iconKey: 'ui_icon_home',
      iconSize: 26,
      fontSize: '15px',
      tone: 'neutral',
      soundMgr: this.soundMgr,
      onClick: () => this.scene.start('HomeScene')
    });
    backBtn.container.setDepth(2);

    // Stats Pill (Lives, Coins, Stars)
    g.fillStyle(COZY_PALETTE.shadow, 0.14);
    g.fillRoundedRect(150, 20 + safeTop, 550, 50, 25);
    g.fillStyle(COZY_PALETTE.creamCardLight, 1);
    g.fillRoundedRect(150, 17 + safeTop, 550, 50, 25);
    g.lineStyle(2.5, COZY_PALETTE.outline, 0.9);
    g.strokeRoundedRect(150, 17 + safeTop, 550, 50, 25);

    const rowY = 42 + safeTop;
    addCozyIcon(this, 194, rowY, 'ui_icon_energy', 28);
    this.add
      .text(218, rowY, `${this.energy.lives}/${MAX_LIVES}`, {
        fontFamily: 'sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#15803d'
      })
      .setOrigin(0, 0.5);

    addCozyIcon(this, 360, rowY, 'ui_icon_coin', 28);
    this.coinsTopTxt = this.add
      .text(384, rowY, this.meta.coins.toLocaleString('en-US'), {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0, 0.5);

    addCozyIcon(this, 548, rowY, 'ui_icon_star', 28);
    this.add
      .text(572, rowY, `${this.meta.stars}`, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#c2410c'
      })
      .setOrigin(0, 0.5);

    // Drag hint subtitle pill
    g.fillStyle(COZY_PALETTE.creamWell, 0.95);
    g.fillRoundedRect(180, 76 + safeTop, 360, 28, 14);
    g.lineStyle(1.5, COZY_PALETTE.creamBorder, 1);
    g.strokeRoundedRect(180, 76 + safeTop, 360, 28, 14);
    this.add
      .text(360, 90 + safeTop, 'ADVENTURE MAP  ·  Drag to explore', {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0.5);
  }

  private buildStagePreviewBar() {
    const previewTop = this.layout.height - this.layout.safeBottom - 126;
    const g = this.add.graphics();
    g.fillStyle(COZY_PALETTE.shadow, 0.18);
    g.fillRoundedRect(20, previewTop + 6, 680, 102, 26);
    g.fillStyle(COZY_PALETTE.creamCard, 0.99);
    g.fillRoundedRect(20, previewTop, 680, 102, 26);
    g.lineStyle(3, COZY_PALETTE.outline, 0.95);
    g.strokeRoundedRect(20, previewTop, 680, 102, 26);

    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    new CapybaraMascot(this, 66, previewTop + 88, 72, 12, outfit);

    this.stageTitleTxt = this.add
      .text(112, previewTop + 34, '', {
        fontFamily: 'sans-serif',
        fontSize: '23px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0, 0.5);

    addCozyIcon(this, 122, previewTop + 70, 'ui_icon_energy', 22);
    this.stageSubTxt = this.add
      .text(140, previewTop + 70, '', {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0, 0.5);

    createCozyButton(this, {
      x: 584,
      y: previewTop + 51,
      width: 192,
      height: 66,
      label: 'PLAY',
      iconKey: 'ui_icon_play',
      iconSize: 30,
      fontSize: '22px',
      tone: 'emerald',
      soundMgr: this.soundMgr,
      onClick: () => this.tryLaunchSelectedStage()
    });

    this.updateStagePreview();
  }

  private updateStagePreview() {
    const isHard = this.selectedStage >= 15 && this.selectedStage % 10 === 5;
    const isBoss = this.selectedStage >= 20 && this.selectedStage % 10 === 0;
    const tag = isBoss ? 'Very Hard (Boss)' : isHard ? 'Hard' : 'Normal';
    this.stageTitleTxt.setText(`Stage ${this.selectedStage}  ·  ${tag}`);
    this.stageSubTxt.setText(
      this.energy.hasLife()
        ? `${this.energy.lives}/${MAX_LIVES} Lives  ·  Tap Play to start`
        : `Out of lives! +1 life in ${this.energy.formatCountdown()}`
    );

    if (this.selectionRing) {
      this.selectionRing.clear();
      const pos = this.nodePositions.get(this.selectedStage);
      if (pos) {
        this.selectionRing.lineStyle(4, COZY_PALETTE.goldFace, 0.95);
        this.selectionRing.strokeCircle(pos.x, pos.y, 49);
      }
    }
  }
}
