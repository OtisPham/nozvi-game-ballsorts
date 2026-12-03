import Phaser from 'phaser';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState } from '../core/meta';
import { SoundManager } from '../audio/sound';
import { EnergyState, MAX_LIVES } from '../core/energy';
import { CapybaraMascot } from '../rigby/capybara_mascot';
import { getScreenLayout, ScreenLayout } from './layout';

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
    this.soundMgr = new SoundManager(this.settings.soundEnabled);

    this.selectedStage = this.progression.current_level;
    this.cameras.main.setBackgroundColor(0xefe6d8);
    this.layout = getScreenLayout(this);

    this.buildScrollableMap();
    this.buildTopOverlayBar();
    this.buildStagePreviewBar();
    this.setupScrollControls();
  }

  private buildScrollableMap() {
    this.mapContainer = this.add.container(0, 0);

    const totalNodes = Math.max(20, this.progression.max_unlocked_level + 6);
    const stepY = 175;
    const baseY = 980;

    // Compute S-curve coordinates (Level 1 at bottom -> Level N at top)
    const points: { lv: number; x: number; y: number }[] = [];
    for (let i = 0; i < totalNodes; i++) {
      const lv = i + 1;
      const x = 360 + Math.sin(i * 0.85) * 185;
      const y = baseY - i * stepY;
      points.push({ lv, x, y });
    }

    // Background ambient stars/dots
    const bgG = this.add.graphics();
    for (let i = 0; i < totalNodes * 3; i++) {
      const rx = 40 + ((i * 197) % 640);
      const ry = baseY + 120 - i * 62;
      const col = i % 3 === 0 ? 0x00f5d4 : i % 3 === 1 ? 0xffd166 : 0xff758f;
      bgG.fillStyle(col, 0.35);
      bgG.fillCircle(rx, ry, (i % 3) + 2);
    }
    this.mapContainer.add(bgG);

    // Draw winding S-curve path segments
    const pathG = this.add.graphics();
    for (let i = 0; i < points.length - 1; i++) {
      const p1 = points[i];
      const p2 = points[i + 1];
      const isUnlockedSeg = p2.lv <= this.progression.max_unlocked_level;

      // Outer glow for unlocked path
      if (isUnlockedSeg) {
        pathG.lineStyle(18, 0x00f5d4, 0.2);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
        pathG.lineStyle(8, 0x00f5d4, 0.92);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
      } else {
        pathG.lineStyle(8, 0x3b2d3c, 0.75);
        this.drawSmoothSegment(pathG, p1.x, p1.y, p2.x, p2.y);
      }
    }
    this.mapContainer.add(pathG);

    // Bonus Chest along path near current level
    const chestIdx = Math.min(points.length - 2, Math.max(1, this.progression.current_level - 2));
    const cp1 = points[chestIdx];
    const cp2 = points[chestIdx + 1];
    const chestX = (cp1.x + cp2.x) / 2 - 48;
    const chestY = (cp1.y + cp2.y) / 2;
    const chestCont = this.add.container(chestX, chestY);
    const chBg = this.add.graphics();
    chBg.fillStyle(0xf6d365, 0.16);
    chBg.fillRoundedRect(-38, -38, 76, 76, 20);
    chBg.fillStyle(0x161f30, 1);
    chBg.fillRoundedRect(-32, -32, 64, 64, 16);
    chBg.lineStyle(2.5, 0xffd166, 1);
    chBg.strokeRoundedRect(-32, -32, 64, 64, 16);
    const chIcon = this.add.text(0, -2, '🎁', { fontSize: '28px' }).setOrigin(0.5);
    const chBadgeBg = this.add.graphics();
    chBadgeBg.fillStyle(0xe63946, 1);
    chBadgeBg.fillRoundedRect(-26, 22, 52, 18, 9);
    const chBadgeTxt = this.add.text(0, 31, 'CLAIM', {
      fontFamily: 'sans-serif',
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    chestCont.add([chBg, chIcon, chBadgeBg, chBadgeTxt]);
    chestCont.setSize(64, 64).setInteractive({ useHandCursor: true });
    chestCont.on('pointerdown', () => {
      this.soundMgr.playCollect();
      this.meta.coins += 30;
      StorageService.save(this.progression, this.meta, this.settings);
      chBadgeTxt.setText('✓ DONE');
    });
    this.mapContainer.add(chestCont);

    // Draw level nodes
    points.forEach(pt => {
      const isCurrent = pt.lv === this.progression.current_level;
      const isUnlocked = pt.lv <= this.progression.max_unlocked_level;
      const isDone = pt.lv < this.progression.max_unlocked_level;
      const isBoss = pt.lv >= 10 && pt.lv % 10 === 0;

      const node = this.add.container(pt.x, pt.y);
      const ng = this.add.graphics();

      if (isCurrent) {
        // Large Glowing Cyan Current Node
        ng.fillStyle(0x00f5d4, 0.22);
        ng.fillCircle(0, 0, 54);
        ng.fillStyle(0x0d262b, 1);
        ng.fillCircle(0, 0, 42);
        ng.lineStyle(3.5, 0x00f5d4, 1);
        ng.strokeCircle(0, 0, 42);
        node.add(ng);

        node.add(this.add.text(0, -6, `${pt.lv}`, {
          fontFamily: 'sans-serif',
          fontSize: '28px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0.5));
        node.add(this.add.text(0, 20, '▶', { fontSize: '14px', color: '#00f5d4' }).setOrigin(0.5));

        // Avatar + Ready! ⚡ pill above current node
        const avBg = this.add.graphics();
        avBg.fillStyle(0x0f172a, 1);
        avBg.fillCircle(0, -68, 22);
        avBg.lineStyle(2.5, 0x00f5d4, 1);
        avBg.strokeCircle(0, -68, 22);
        avBg.fillStyle(0xffffff, 1);
        avBg.fillRoundedRect(-44, -110, 88, 24, 12);
        node.add(avBg);
        node.add(this.add.text(0, -68, '🐧', { fontSize: '22px' }).setOrigin(0.5));
        node.add(this.add.text(0, -98, 'Ready! ⚡', {
          fontFamily: 'sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#062620'
        }).setOrigin(0.5));

        const tapLbl = this.add.text(0, 58, '● TAP TO PLAY', {
          fontFamily: 'sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#00f5d4'
        }).setOrigin(0.5);
        node.add(tapLbl);

        this.tweens.add({
          targets: node,
          scale: 1.05,
          duration: 900,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut'
        });
      } else if (isBoss) {
        // Boss Milestone Node
        ng.fillStyle(0xe63946, 0.22);
        ng.fillCircle(0, 0, 46);
        ng.fillStyle(0x2a1218, 1);
        ng.fillCircle(0, 0, 36);
        ng.lineStyle(3, 0xff5400, 1);
        ng.strokeCircle(0, 0, 36);
        ng.fillStyle(0xb81424, 1);
        ng.fillRoundedRect(-28, 24, 56, 18, 9);
        node.add(ng);

        node.add(this.add.text(0, -10, '🔥', { fontSize: '18px' }).setOrigin(0.5));
        node.add(this.add.text(0, 10, `${pt.lv}`, {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0.5));
        node.add(this.add.text(0, 33, 'BOSS', {
          fontFamily: 'sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0.5));
      } else if (isUnlocked) {
        // Completed / Unlocked Node
        ng.fillStyle(0x10282e, 1);
        ng.fillCircle(0, 0, 34);
        ng.lineStyle(2.5, 0x00f5d4, 0.85);
        ng.strokeCircle(0, 0, 34);
        node.add(ng);
        node.add(this.add.text(0, 0, `${pt.lv}`, {
          fontFamily: 'sans-serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0.5));
        if (isDone) {
          node.add(this.add.text(0, 44, '★★★', { fontSize: '13px', color: '#ffd166' }).setOrigin(0.5));
        }
      } else {
        // Locked Future Node
        ng.fillStyle(0x141a26, 0.95);
        ng.fillCircle(0, 0, 32);
        ng.lineStyle(2, 0x2a344a, 1);
        ng.strokeCircle(0, 0, 32);
        node.add(ng);
        node.add(this.add.text(0, -6, '🔒', { fontSize: '14px' }).setOrigin(0.5));
        node.add(this.add.text(0, 12, `${pt.lv}`, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          color: '#7b889e'
        }).setOrigin(0.5));
        node.add(this.add.text(0, 42, 'Locked', {
          fontFamily: 'sans-serif',
          fontSize: '11px',
          color: '#5a657a'
        }).setOrigin(0.5));
      }

      if (isUnlocked) {
        node.setSize(84, 84).setInteractive({ useHandCursor: true });
        node.on('pointerdown', () => {
          this.soundMgr.playSelect();
          if (this.selectedStage === pt.lv) {
            this.scene.start('GameScene', { level: pt.lv });
          } else {
            this.selectedStage = pt.lv;
            this.updateStagePreview();
          }
        });
      }

      this.mapContainer.add(node);
    });

    // Center scroll on current level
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
      const headerBottom = 118 + this.layout.safeTop;
      const previewTop = this.layout.footerY - 112;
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
      this.scrollY = Phaser.Math.Clamp(this.scrollY - deltaY * 0.6, this.minScrollY, this.maxScrollY);
      this.mapContainer.y = this.scrollY;
    });
  }

  private buildTopOverlayBar() {
    const safeTop = this.layout.safeTop;
    const g = this.add.graphics();
    g.fillStyle(0xefe6d8, 0.94);
    g.fillRect(0, 0, 720, 118 + safeTop);

    // Compact Back to Home button (top-left)
    const backBtn = this.add.container(54, 38 + safeTop);
    const bBg = this.add.graphics();
    bBg.fillStyle(0xfffdf8, 1);
    bBg.fillRoundedRect(-40, -24, 80, 48, 24);
    bBg.lineStyle(1.5, 0xe5d4be, 1);
    bBg.strokeRoundedRect(-40, -24, 80, 48, 24);
    const bTxt = this.add.text(0, 0, '◀ Home', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#6e472b'
    }).setOrigin(0.5);
    backBtn.add([bBg, bTxt]);
    backBtn.setSize(80, 48).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.scene.start('HomeScene');
    });

    // Spacious top stats bar (right)
    g.fillStyle(0xfffdf8, 1);
    g.fillRoundedRect(106, 14 + safeTop, 594, 48, 24);
    g.lineStyle(1.5, 0xe5d4be, 1);
    g.strokeRoundedRect(106, 14 + safeTop, 594, 48, 24);
    this.add.text(403, 38 + safeTop, `⚡ ${this.energy.lives}      🪙 ${this.meta.coins.toLocaleString('en-US')}      ⭐ ${this.meta.stars}`, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#8b5a3c'
    }).setOrigin(0.5);

    this.add.text(360, 88 + safeTop, 'LEVEL PROGRESSION MAP (Drag to scroll)', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#c86d2d'
    }).setOrigin(0.5);
  }

  private buildStagePreviewBar() {
    const previewTop = this.layout.height - this.layout.safeBottom - 122;
    const g = this.add.graphics();
    g.fillStyle(0x8c7051, 0.14);
    g.fillRoundedRect(20, previewTop + 4, 680, 98, 22);
    g.fillStyle(0xfffdf8, 0.98);
    g.fillRoundedRect(20, previewTop, 680, 98, 22);
    g.lineStyle(1.5, 0xe5d4be, 1);
    g.strokeRoundedRect(20, previewTop, 680, 98, 22);

    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    new CapybaraMascot(this, 62, previewTop + 86, 72, 12, outfit);

    this.stageTitleTxt = this.add.text(104, previewTop + 32, '', {
      fontFamily: 'sans-serif',
      fontSize: '25px',
      fontStyle: 'bold',
      color: '#5c3a21'
    }).setOrigin(0, 0.5);

    this.stageSubTxt = this.add.text(104, previewTop + 66, '', {
      fontFamily: 'sans-serif',
      fontSize: '17px',
      color: '#8c6244'
    }).setOrigin(0, 0.5);

    const playBtn = this.add.container(586, previewTop + 49);
    const pBg = this.add.graphics();
    pBg.fillStyle(0x15803d, 1);
    pBg.fillRoundedRect(-94, -30, 188, 64, 18);
    pBg.fillStyle(0x22c55e, 1);
    pBg.fillRoundedRect(-94, -33, 188, 60, 18);
    const pTxt = this.add.text(0, -1, '▶  PLAY', {
      fontFamily: 'sans-serif',
      fontSize: '23px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    playBtn.add([pBg, pTxt]);
    playBtn.setSize(188, 64).setInteractive({ useHandCursor: true });
    playBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.scene.start('GameScene', { level: this.selectedStage });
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
        ? `⚡ ${this.energy.lives} Lives · Tap Play to start`
        : `⚡ Out of lives! +1 life in ${this.energy.formatCountdown()}`
    );
  }


}
