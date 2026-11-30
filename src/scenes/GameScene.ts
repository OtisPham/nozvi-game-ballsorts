import Phaser from 'phaser';
import { Level, EngineCore, GameEvent, MoveStep, isHidden, trueColor } from '../core/engine';
import { GameSession } from '../core/session';
import { Generator } from '../core/generator';
import { Solver } from '../core/solver';
import { auditLevelRange, LevelAuditSummary } from '../core/level_auditor';
import { RNG } from '../core/rng';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState, getAvailableThemes } from '../core/meta';
import { SoundManager } from '../audio/sound';
import { CORE_UI_COLORS } from '../config/ui_colors';
import { EnergyState, MAX_LIVES, REGEN_MINUTES } from '../core/energy';
import { DailyQuestState } from '../core/quests';
import { AnalyticsService } from '../core/analytics';
import { drawTubeSkinByStyle } from './tube_skins';
import { CapybaraMascot } from '../rigby/capybara_mascot';

const SYMBOLS = ['●', '◆', '▲', '★', '■', '⬢', '✚', '☾', '♥'];
const DRAG_THRESHOLD_PX = 18;

interface TubeDisplay {
  colIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  ballSize: number;
  container: Phaser.GameObjects.Container;
  glassBg: Phaser.GameObjects.Graphics;
  targetRing: Phaser.GameObjects.Graphics;
  targetSprite?: Phaser.GameObjects.Sprite;
  targetSymbol?: Phaser.GameObjects.Text;
  lockBadge?: Phaser.GameObjects.Container;
  ballSprites: Phaser.GameObjects.Sprite[];
}

export class GameScene extends Phaser.Scene {
  private soundMgr!: SoundManager;
  private progression!: ProgressionState;
  private meta!: MetaState;
  private settings!: GameSettings;
  private energy!: EnergyState;
  private quests!: DailyQuestState;
  private livesCountdownTimer?: Phaser.Time.TimerEvent;

  private session!: GameSession;
  private rng: RNG = new RNG(12345);
  private isDailyMode: boolean = false;
  private dailyDateStr: string = '';
  private levelStartTime: number = Date.now();

  private tubes: TubeDisplay[] = [];
  private selectedSrc: number = -1;
  private selectedJ: number = -1;
  private liftedSprites: Phaser.GameObjects.Sprite[] = [];

  // Drag & Drop state (GDD §3)
  private dragCandidate: { src: number; j: number; startX: number; startY: number } | null = null;
  private isDragging: boolean = false;
  private dragGhosts: Phaser.GameObjects.Sprite[] = [];
  private lastDragX: number = 0;
  private lastTrailAt: number = 0;
  private hoveredDstCol: number = -1;

  // UI elements
  private hudContainer!: Phaser.GameObjects.Container;
  private hudBarBg!: Phaser.GameObjects.Graphics;
  private levelText!: Phaser.GameObjects.Text;
  private progressText!: Phaser.GameObjects.Text;
  private streakText!: Phaser.GameObjects.Text;
  private coinsText!: Phaser.GameObjects.Text;
  private undoBtnText!: Phaser.GameObjects.Text;
  private hintBtnText!: Phaser.GameObjects.Text;
  private extraTubeBtnText!: Phaser.GameObjects.Text;
  private shuffleBtnText!: Phaser.GameObjects.Text;
  private extraTubeBtn!: Phaser.GameObjects.Container;
  private pendingBooster: 'hint' | 'tube' | 'shuffle' | null = null;
  private pendingBoosterTimer?: Phaser.Time.TimerEvent;
  private boosterToast?: Phaser.GameObjects.Container;
  private autoFinishBtn?: Phaser.GameObjects.Container;
  private autoFinishQueue: MoveStep[] = [];
  private isAutoFinishing: boolean = false;
  private modalMascot?: CapybaraMascot;

  // Active modal
  private activeModal: Phaser.GameObjects.Container | null = null;
  private isAnimating: boolean = false;

  // Seasonal Christmas Decor
  private seasonalDecor: Phaser.GameObjects.Container | null = null;
  private snowEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;

  constructor() {
    super('GameScene');
  }

  create(launchData?: { level?: number; dailyDate?: string }) {
    const data = StorageService.load();
    this.progression = data.progression;
    this.meta = data.meta;
    this.settings = data.settings;
    this.energy = data.energy;
    this.quests = data.quests;
    this.soundMgr = new SoundManager(this.settings.soundEnabled, this.settings.musicEnabled !== false);
    this.soundMgr.startBGM();
    this.events.once('shutdown', () => this.soundMgr.stopBGM());

    this.updateBackground();
    this.buildHUD();
    this.setupDragListeners();

    const startLv = launchData?.level ?? this.progression.current_level;
    const dailyDate = launchData?.dailyDate ?? '';
    this.startLevel(startLv, dailyDate, true);
  }

  private setupDragListeners() {
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.dragCandidate || this.isAnimating || this.activeModal) return;
      const dist = Phaser.Math.Distance.Between(
        this.dragCandidate.startX,
        this.dragCandidate.startY,
        pointer.x,
        pointer.y
      );
      if (!this.isDragging && dist >= DRAG_THRESHOLD_PX) {
        this.beginDrag(pointer.x, pointer.y);
      } else if (this.isDragging) {
        this.updateDragGhosts(pointer.x, pointer.y);
      }
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (!this.dragCandidate) return;
      const cand = this.dragCandidate;
      this.dragCandidate = null;

      if (this.isDragging) {
        this.finishDrag(pointer.x, pointer.y, cand.src, cand.j);
      }
    });
  }

  private getBallTextureKey(ballVal: number): string {
    const theme = this.meta.getTheme();
    if (theme.useImageSkin) {
      if (isHidden(ballVal)) return `ball_${theme.id}_mystery`;
      return `ball_${theme.id}_${trueColor(ballVal)}`;
    }
    if (isHidden(ballVal)) return 'ball_mystery';
    const prefix = this.settings.colorBlindSymbols ? 'ball_sym' : 'ball';
    return `${prefix}_${theme.id}_${trueColor(ballVal)}`;
  }

  private beginDrag(px: number, py: number) {
    if (!this.dragCandidate) return;
    const { src, j } = this.dragCandidate;
    if (EngineCore.isLocked(this.session.state, src) || this.session.state.gone[src]) {
      this.dragCandidate = null;
      return;
    }

    this.isDragging = true;
    this.deselectSegment();
    this.selectedSrc = src;
    this.selectedJ = j;
    this.lastDragX = px;
    this.hoveredDstCol = -1;
    this.soundMgr.playSelect();
    this.soundMgr.playWhoosh();

    const tube = this.tubes[src];
    const theme = this.meta.getTheme();
    const cols = this.session.state.cols[src];

    // Hide original sprites during drag & create floating ghosts
    this.clearDragGhosts();
    for (let idx = j; idx < cols.length; idx++) {
      if (tube.ballSprites[idx]) {
        tube.ballSprites[idx].setAlpha(0.25);
      }
      const ballVal = cols[idx];
      const key = this.getBallTextureKey(ballVal);
      const ghost = this.add.sprite(px, py, key);
      ghost.setDisplaySize(tube.ballSize * 1.08, tube.ballSize * 1.08);
      ghost.setDepth(500 + idx);
      this.dragGhosts.push(ghost);
    }
    this.updateDragGhosts(px, py);
    this.highlightValidDestinations(src, j);
  }

  private highlightValidDestinations(src: number, j: number) {
    // Only pulse valid destination tubes in Tutorial Level 1; let players think on normal levels
    if (this.isDailyMode || this.progression.current_level !== 1) return;
    this.tubes.forEach(t => {
      if (t.colIndex !== src && EngineCore.moveInfo(this.session.state, src, j, t.colIndex) > 0) {
        this.tweens.add({
          targets: t.container,
          scale: 1.05,
          duration: 160,
          yoyo: true,
          repeat: -1
        });
      }
    });
  }

  private updateDragGhosts(px: number, py: number) {
    const ballSize = this.tubes[0]?.ballSize || 60;
    const vx = px - this.lastDragX;
    this.lastDragX = px;
    const tilt = Phaser.Math.Clamp(vx * 0.85, -15, 15);

    this.dragGhosts.forEach((g, idx) => {
      g.setPosition(px, py - idx * (ballSize * 0.85));
      g.setAngle(tilt);
    });

    // Soft sparkle trail while dragging
    const now = performance.now();
    if (now - this.lastTrailAt > 42 && this.dragGhosts.length > 0) {
      this.lastTrailAt = now;
      const dot = this.add.sprite(px + Phaser.Math.Between(-8, 8), py + Phaser.Math.Between(-8, 8), 'particle_star')
        .setDepth(80)
        .setScale(Phaser.Math.FloatBetween(0.45, 0.85))
        .setAlpha(0.75)
        .setTint(this.meta.getTheme().accent);
      this.tweens.add({
        targets: dot,
        alpha: 0,
        scale: 0.1,
        duration: 240,
        onComplete: () => dot.destroy()
      });
    }

    // Hover magnetic feedback on valid destination tubes
    const hoverDst = this.findTubeAt(px, py);
    if (hoverDst !== this.hoveredDstCol) {
      if (this.hoveredDstCol >= 0 && this.tubes[this.hoveredDstCol]) {
        this.tweens.killTweensOf(this.tubes[this.hoveredDstCol].container);
        this.tubes[this.hoveredDstCol].container.setScale(1.0);
      }
      this.hoveredDstCol = hoverDst;
      if (
        hoverDst >= 0 &&
        hoverDst !== this.selectedSrc &&
        this.tubes[hoverDst] &&
        EngineCore.moveInfo(this.session.state, this.selectedSrc, this.selectedJ, hoverDst) > 0
      ) {
        this.soundMgr.playHoverTick();
        this.tweens.add({
          targets: this.tubes[hoverDst].container,
          scale: 1.07,
          duration: 110,
          ease: 'Back.easeOut'
        });
      }
    }
  }

  private clearDragGhosts() {
    this.dragGhosts.forEach(g => g.destroy());
    this.dragGhosts = [];
  }

  private finishDrag(px: number, py: number, src: number, j: number) {
    this.isDragging = false;
    this.clearDragGhosts();

    if (this.tubes[src]) {
      this.tubes[src].ballSprites.forEach(s => s.setAlpha(1.0));
    }
    this.tubes.forEach(t => {
      this.tweens.killTweensOf(t.container);
      t.container.setScale(1.0);
    });

    const dst = this.findTubeAt(px, py);
    this.hoveredDstCol = -1;
    if (dst >= 0 && dst !== src) {
      const res = this.session.tryMove(src, j, dst);
      if (res.ok) {
        this.selectedSrc = -1;
        this.selectedJ = -1;
        this.liftedSprites = [];
        this.soundMgr.playLand();
        this.soundMgr.playBounce();

        // Squash & stretch bounce on destination tube + mouth sparkle burst
        const dstTube = this.tubes[dst];
        if (dstTube) {
          this.tweens.add({
            targets: dstTube.container,
            scaleX: 1.08,
            scaleY: 0.93,
            duration: 105,
            yoyo: true,
            ease: 'Quad.easeOut'
          });
          for (let k = 0; k < 6; k++) {
            const sp = this.add.sprite(dstTube.x, dstTube.y - dstTube.height / 2 + 8, 'particle_star')
              .setDepth(90)
              .setScale(0.7)
              .setTint(this.meta.getTheme().accent);
            const ang = Phaser.Math.FloatBetween(-Math.PI * 0.9, -Math.PI * 0.1);
            const spd = Phaser.Math.Between(22, 52);
            this.tweens.add({
              targets: sp,
              x: sp.x + Math.cos(ang) * spd,
              y: sp.y + Math.sin(ang) * spd,
              alpha: 0,
              scale: 0.1,
              duration: 280,
              onComplete: () => sp.destroy()
            });
          }
        }

        this.processEvents(res.events);
        return;
      } else {
        this.shakeTube(dst);
        this.soundMgr.playInvalid();
      }
    }

    this.selectedSrc = -1;
    this.selectedJ = -1;
    this.liftedSprites = [];
  }

  private findTubeAt(px: number, py: number): number {
    for (const t of this.tubes) {
      const halfW = t.width / 2 + 20;
      const halfH = t.height / 2 + 25;
      if (px >= t.x - halfW && px <= t.x + halfW && py >= t.y - halfH && py <= t.y + halfH) {
        return t.colIndex;
      }
    }
    return -1;
  }

  private updateBackground() {
    const theme = this.meta.getTheme();
    const hex = parseInt(theme.bg.replace('#', ''), 16);
    this.cameras.main.setBackgroundColor(hex);
    if (this.hudBarBg) {
      this.hudBarBg.clear();
      this.hudBarBg.fillStyle(theme.hudBg, 0.96);
      this.hudBarBg.fillRoundedRect(16, 16, 688, 84, 18);
      this.hudBarBg.lineStyle(2.5, theme.accent, 0.72);
      this.hudBarBg.strokeRoundedRect(16, 16, 688, 84, 18);
    }
    this.updateSeasonalDecor(theme.id);
  }

  private updateSeasonalDecor(themeId: string) {
    if (this.seasonalDecor) {
      this.seasonalDecor.destroy();
      this.seasonalDecor = null;
    }
    if (this.snowEmitter) {
      this.snowEmitter.destroy();
      this.snowEmitter = null;
    }

    if (themeId === 'classic_glass') {
      const decor = this.add.container(0, 0);
      decor.setDepth(-3);
      const bgG = this.add.graphics();

      // Soft misty bamboo stalks on left & right edges
      const stalks = [
        { x: 34, w: 22, a: 0.14 },
        { x: 76, w: 14, a: 0.09 },
        { x: 650, w: 16, a: 0.1 },
        { x: 686, w: 24, a: 0.15 }
      ];
      stalks.forEach(s => {
        bgG.fillStyle(0x52b788, s.a);
        bgG.fillRoundedRect(s.x - s.w / 2, 90, s.w, 1180, 6);
        bgG.lineStyle(2, 0x95d5b2, s.a * 1.1);
        for (let ny = 180; ny < 1200; ny += 150) {
          bgG.lineBetween(s.x - s.w / 2 - 2, ny, s.x + s.w / 2 + 2, ny);
        }
      });

      // Soft rolling moss hills at bottom
      bgG.fillStyle(0x1b4332, 0.45);
      bgG.fillEllipse(200, 1250, 560, 220);
      bgG.fillStyle(0x2d6a4f, 0.3);
      bgG.fillEllipse(540, 1265, 580, 200);

      // Warm firefly / sunlit dots
      [
        { x: 110, y: 220, r: 3.5 },
        { x: 615, y: 260, r: 3 },
        { x: 95, y: 980, r: 4 },
        { x: 635, y: 950, r: 3.2 }
      ].forEach(pt => {
        bgG.fillStyle(0xd8f3dc, 0.35);
        bgG.fillCircle(pt.x, pt.y, pt.r);
      });

      decor.add(bgG);
      this.seasonalDecor = decor;
      return;
    }

    if (themeId !== 'christmas') return;

    // 1. Full-screen continuous falling snow (fast-forwarded so snow covers the whole screen immediately)
    this.snowEmitter = this.add.particles(0, -20, 'snow_flake', {
      x: { min: 0, max: 720 },
      speedY: { min: 48, max: 135 },
      speedX: { min: -28, max: 22 },
      scale: { min: 0.22, max: 0.78 },
      alpha: { start: 0.9, end: 0.2 },
      lifespan: 14000,
      frequency: 85,
      quantity: 1
    });
    this.snowEmitter.setDepth(-5);
    this.snowEmitter.fastForward(10000);

    // 2. Asymmetric Storybook Christmas Composition (Rule of Thirds + Diagonal Balance)
    const decor = this.add.container(0, 0);
    decor.setDepth(-3);

    const landscape = this.add.graphics();
    // Upper-left quiet winter crescent moon + distant stars (balances upper-right tree)
    landscape.fillStyle(0xfff3b0, 0.22);
    landscape.fillCircle(56, 150, 22);
    landscape.fillStyle(0x102520, 1);
    landscape.fillCircle(65, 144, 19);
    landscape.fillStyle(0xfff3b0, 0.45);
    landscape.fillCircle(104, 134, 2.5);
    landscape.fillCircle(122, 162, 1.8);
    landscape.fillCircle(28, 184, 2.0);

    // Upper-right snow ledge for Distant Tree #3 + Chibi Snowman
    landscape.fillStyle(0xd8f3dc, 0.14);
    landscape.fillEllipse(650, 196, 130, 22);

    // Layered asymmetric rolling snow hills at the bottom (higher on left, sloping right)
    // Back ridge (cool misty pine-blue)
    landscape.fillStyle(0x1b4332, 0.55);
    landscape.fillEllipse(520, 1230, 620, 240);
    // Mid snowbank (soft icy mint)
    landscape.fillStyle(0xd8f3dc, 0.14);
    landscape.fillEllipse(170, 1215, 560, 230);
    // Foreground snowbank (crisp snow white-mint)
    landscape.fillStyle(0xf0fdf4, 0.16);
    landscape.fillEllipse(130, 1255, 480, 210);
    landscape.fillEllipse(580, 1272, 460, 175);
    decor.add(landscape);

    // Diagonal Composition (all edges tucked clear of top action buttons & 4..9 tube board area):
    // A. Upper-Right Cluster: Distant Mini Tree + Chibi Snowman
    const distantTree = this.createChibiTree(620, 160, 0.48);
    distantTree.setAlpha(0.88);
    decor.add(distantTree);

    const snowman = this.createChibiSnowman(678, 176, 0.72);
    snowman.setAngle(-4);
    decor.add(snowman);

    // B. Bottom-Left Hero Tree + Gift Box (tucked cleanly in bottom-left corner)
    const heroTree = this.createChibiTree(76, 1088, 1.04);
    heroTree.setAngle(-2);
    decor.add(heroTree);

    const gift = this.add.graphics();
    gift.fillStyle(0xe63946, 1);
    gift.fillRoundedRect(22, 1118, 24, 20, 4);
    gift.fillStyle(0xffd166, 1);
    gift.fillRect(31, 1118, 5, 20);
    gift.fillRect(22, 1126, 24, 4);
    decor.add(gift);

    // C. Bottom-Right Midground Companion Tree (lower, smaller, slight lean)
    const rightTree = this.createChibiTree(648, 1112, 0.76);
    rightTree.setAngle(3);
    decor.add(rightTree);

    this.seasonalDecor = decor;
  }

  private createChibiSnowman(x: number, y: number, scale: number): Phaser.GameObjects.Container {
    const sm = this.add.container(x, y);
    sm.setScale(scale);
    const g = this.add.graphics();

    // Body & Head
    g.fillStyle(0xf0f8ff, 1);
    g.fillCircle(0, 18, 22);
    g.fillCircle(0, -10, 17);
    // Red scarf
    g.fillStyle(0xe63946, 1);
    g.fillRoundedRect(-15, 2, 30, 8, 4);
    g.fillRoundedRect(-10, 6, 8, 16, 3);
    // Red Santa hat
    g.fillStyle(0xe63946, 1);
    g.fillTriangle(-15, -20, 15, -20, 0, -40);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(-17, -23, 34, 7, 4);
    g.fillCircle(0, -41, 5);
    // Eyes & carrot nose
    g.fillStyle(0x1b2232, 1);
    g.fillCircle(-6, -13, 2.2);
    g.fillCircle(6, -13, 2.2);
    g.fillStyle(0xff7b00, 1);
    g.fillTriangle(0, -10, 0, -6, -9, -8);

    sm.add(g);
    this.tweens.add({
      targets: sm,
      angle: 4,
      duration: 1400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    return sm;
  }

  private createChibiTree(x: number, y: number, scale: number): Phaser.GameObjects.Container {
    const tree = this.add.container(x, y);
    tree.setScale(scale);

    const g = this.add.graphics();

    // Soft ground shadow
    g.fillStyle(0x000000, 0.25);
    g.fillEllipse(0, 46, 76, 16);

    // Chibi brown trunk
    g.fillStyle(0x6f4e37, 1);
    g.fillRoundedRect(-10, 22, 20, 22, 5);

    // 3 plump Chibi foliage tiers (rounded scalloped silhouette)
    // Bottom tier
    g.fillStyle(0x14532d, 1);
    g.fillRoundedRect(-44, 6, 88, 22, 11);
    g.fillStyle(0x16803c, 1);
    g.fillTriangle(-42, 18, 42, 18, 0, -24);

    // Middle tier
    g.fillStyle(0x16803c, 1);
    g.fillRoundedRect(-35, -18, 70, 20, 10);
    g.fillStyle(0x22c55e, 1);
    g.fillTriangle(-33, -8, 33, -8, 0, -48);

    // Top tier
    g.fillStyle(0x22c55e, 1);
    g.fillRoundedRect(-25, -40, 50, 18, 9);
    g.fillStyle(0x4ade80, 1);
    g.fillTriangle(-23, -30, 23, -30, 0, -68);

    // Subtle snow frosting on tips
    g.fillStyle(0xffffff, 0.72);
    g.fillEllipse(-26, 22, 16, 6);
    g.fillEllipse(26, 22, 16, 6);
    g.fillEllipse(-18, -3, 14, 5);
    g.fillEllipse(18, -3, 14, 5);

    // Cute Chibi Face (eyes + rosy cheeks)
    g.fillStyle(0x0f172a, 1);
    g.fillCircle(-8, -28, 2.5);
    g.fillCircle(8, -28, 2.5);
    g.fillStyle(0xff8fa3, 0.85);
    g.fillCircle(-13, -24, 3);
    g.fillCircle(13, -24, 3);

    // Garland lines
    g.lineStyle(2, 0xffd166, 0.5);
    g.lineBetween(-22, -20, 22, -10);
    g.lineBetween(-32, 4, 32, 16);

    tree.add(g);

    // Glowing Golden Star Topper
    const starGlow = this.add.circle(0, -72, 14, 0xffd166, 0.28);
    const star = this.add.text(0, -72, '★', {
      fontSize: '26px',
      color: '#ffd166'
    }).setOrigin(0.5);
    tree.add([starGlow, star]);
    this.tweens.add({
      targets: [star, starGlow],
      scale: 1.24,
      alpha: 0.7,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    // Twinkling fairy lights around the tree
    const lightPositions = [
      { lx: -12, ly: -44, color: 0xff0055, delay: 0 },
      { lx: 10, ly: -36, color: 0x00e5ff, delay: 220 },
      { lx: -20, ly: -14, color: 0xffd166, delay: 440 },
      { lx: 4, ly: -10, color: 0xff70a6, delay: 140 },
      { lx: 22, ly: -4, color: 0xffffff, delay: 560 },
      { lx: -28, ly: 14, color: 0x00f5d4, delay: 320 },
      { lx: -2, ly: 18, color: 0xff0055, delay: 680 },
      { lx: 26, ly: 14, color: 0xffd166, delay: 100 }
    ];

    lightPositions.forEach(lp => {
      const glow = this.add.circle(lp.lx, lp.ly, 7, lp.color, 0.35);
      const bulb = this.add.circle(lp.lx, lp.ly, 3.5, lp.color, 1);
      tree.add([glow, bulb]);

      this.tweens.add({
        targets: [glow, bulb],
        alpha: 0.15,
        scale: 0.65,
        duration: 480,
        delay: lp.delay,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    });

    return tree;
  }

  private startLevel(levelNum: number, dailyDate: string = '', allowRestore: boolean = false) {
    this.closeModal();
    this.selectedSrc = -1;
    this.selectedJ = -1;
    this.liftedSprites = [];
    this.dragCandidate = null;
    this.isDragging = false;
    this.clearDragGhosts();
    this.isAnimating = false;
    this.autoFinishQueue = [];
    this.isAutoFinishing = false;
    this.hideAutoFinishButton();

    this.isDailyMode = dailyDate !== '';
    this.dailyDateStr = dailyDate;

    const restored = allowRestore
      ? StorageService.loadSession(levelNum, this.isDailyMode, this.dailyDateStr)
      : null;

    if (restored) {
      this.session = restored.session;
      this.levelStartTime = Date.now() - restored.elapsedMs;
    } else {
      StorageService.clearSession();
      if (this.isDailyMode) {
        let hash = 0;
        for (let i = 0; i < dailyDate.length; i++) {
          hash = (hash * 31 + dailyDate.charCodeAt(i)) >>> 0;
        }
        this.rng.seed(hash);
      } else {
        this.rng.seed(levelNum * 997 + 13);
      }

      const params = this.isDailyMode
        ? Generator.paramsForLevel(15, this.rng, 2, 'NORMAL')
        : Generator.paramsForLevel(levelNum, this.rng, this.progression.tier, this.progression.getBadge());
      let gen = Generator.generate(params, this.rng, 100);
      if (!gen) {
        params.locks = 0;
        params.mystery = 0;
        gen = Generator.generate(params, this.rng, 100);
      }
      let level: Level;

      if (gen) {
        level = new Level(gen.spec);
      } else {
        const fallbackStr = levelNum === 1
          ? "3;4:0.001;1.110;2.222;."
          : "4;4:0.0120;1.1021;2.2012;.";
        level = Level.fromString(fallbackStr)!;
      }

      this.session = new GameSession(level);
      this.levelStartTime = Date.now();
      AnalyticsService.log('level_start', { level: levelNum, isDaily: this.isDailyMode });
    }

    if (!this.isDailyMode) {
      this.progression.current_level = levelNum;
      StorageService.save(this.progression, this.meta, this.settings);
    }

    this.updateHUD();
    this.renderBoard();

    // FTUE Level 1 Cue (GDD §3b): Highlight first suggested move
    if (!this.isDailyMode && levelNum === 1 && this.session.moves === 0) {
      this.time.delayedCall(350, () => {
        if (this.session && this.session.moves === 0 && !this.activeModal) {
          this.showFtueCue();
        }
      });
    }
  }

  private showFtueCue() {
    const mv = this.session.hint();
    if (!mv) return;
    const srcT = this.tubes[mv.src];
    const dstT = this.tubes[mv.dst];
    if (!srcT || !dstT) return;

    this.tweens.add({
      targets: [srcT.container, dstT.container],
      scale: 1.06,
      duration: 300,
      yoyo: true,
      repeat: 2
    });
  }

  private renderBoard() {
    this.tubes.forEach(t => t.container.destroy());
    this.tubes = [];

    const numCols = this.session.state.cols.length;
    const isTwoRows = numCols > 4;

    const row1Cols = isTwoRows ? Math.ceil(numCols / 2) : numCols;
    const row2Cols = isTwoRows ? numCols - row1Cols : 0;

    const W = 720;
    const boardTop = 196;
    const boardBottom = 1130 + Math.max(0, this.scale.height - 1280);
    const availH = boardBottom - boardTop;

    const tubeW = Math.min(100, Math.floor((W - 80) / Math.max(row1Cols, row2Cols)));
    const cap = this.session.level.capacity;
    const rowGap = 72;
    const maxBallByHeight = isTwoRows
      ? Math.floor((availH - 88 - rowGap - 46) / (2 * cap))
      : Math.floor((availH - 44 - 46) / cap);
    const ballDiameter = Math.min(tubeW - 12, 70, maxBallByHeight);
    const tubeH = ballDiameter * cap + 44;

    const totalTwoRowH = tubeH * 2 + rowGap + 44;
    const startY2 = boardTop + Math.max(0, Math.floor((availH - totalTwoRowH) / 2));
    const yRow1 = isTwoRows ? startY2 + tubeH / 2 : boardTop + availH / 2 - 15;
    const yRow2 = isTwoRows ? yRow1 + tubeH + rowGap : 0;

    for (let c = 0; c < numCols; c++) {
      let x = 0;
      let y = 0;

      if (!isTwoRows) {
        const spacing = (W - 80) / (numCols + 1);
        x = 40 + spacing * (c + 1);
        y = yRow1;
      } else {
        if (c < row1Cols) {
          const spacing = (W - 60) / (row1Cols + 1);
          x = 30 + spacing * (c + 1);
          y = yRow1;
        } else {
          const c2 = c - row1Cols;
          const spacing = (W - 60) / (row2Cols + 1);
          x = 30 + spacing * (c2 + 1);
          y = yRow2;
        }
      }

      this.createTubeView(c, x, y, tubeW, tubeH, ballDiameter);
    }
  }

  private createTubeView(
    colIdx: number,
    x: number,
    y: number,
    w: number,
    h: number,
    ballSize: number
  ) {
    const container = this.add.container(x, y);
    const theme = this.meta.getTheme();

    const glass = this.add.graphics();
    container.add(glass);

    const ring = this.add.graphics();
    container.add(ring);

    const tubeDisplay: TubeDisplay = {
      colIndex: colIdx,
      x,
      y,
      width: w,
      height: h,
      ballSize,
      container,
      glassBg: glass,
      targetRing: ring,
      ballSprites: []
    };

    const hitZone = this.add.zone(0, 0, w + 16, h + 30).setInteractive({ useHandCursor: true });
    container.add(hitZone);
    hitZone.on('pointerdown', () => {
      this.handleTubeClick(colIdx);
    });

    this.drawTubeSkin(tubeDisplay, w, h, theme);
    this.redrawBallsInTube(tubeDisplay, ballSize);

    this.tubes.push(tubeDisplay);
  }

  private drawTubeSkin(t: TubeDisplay, w: number, h: number, theme: any) {
    const g = t.glassBg;
    g.clear();

    const targetColor = this.session.state.targets[t.colIndex];
    const lockSpec = this.session.state.locks[t.colIndex];
    const isGone = this.session.state.gone[t.colIndex];

    if (isGone) {
      t.container.setAlpha(0.18);
      if (t.lockBadge) t.lockBadge.setVisible(false);
      if (t.targetSprite) t.targetSprite.setVisible(false);
      if (t.targetSymbol) t.targetSymbol.setVisible(false);
      return;
    }
    t.container.setAlpha(1.0);

    drawTubeSkinByStyle(g, w, h, theme);

    const rg = t.targetRing;
    rg.clear();
    if (targetColor >= 0 && targetColor < theme.ballColors.length) {
      const pedY = h / 2 + 24;
      rg.fillStyle(0xffffff, 0.12);
      rg.fillCircle(0, pedY, 21);
      rg.lineStyle(2, 0xffffff, 0.45);
      rg.strokeCircle(0, pedY, 21);

      const targetKey = this.getBallTextureKey(targetColor);
      if (!t.targetSprite) {
        t.targetSprite = this.add.sprite(0, pedY, targetKey);
        t.container.add(t.targetSprite);
      } else {
        t.targetSprite.setTexture(targetKey);
        t.targetSprite.setPosition(0, pedY);
      }
      t.targetSprite.setDisplaySize(34, 34);
      t.targetSprite.setVisible(true);

      if (t.targetSymbol) {
        t.targetSymbol.setVisible(false);
      }
    } else {
      if (t.targetSprite) t.targetSprite.setVisible(false);
      if (t.targetSymbol) t.targetSymbol.setVisible(false);
    }

    if (lockSpec) {
      if (!t.lockBadge) {
        t.lockBadge = this.add.container(0, 0);
        t.container.add(t.lockBadge);
      }
      t.lockBadge.removeAll(true);
      t.lockBadge.setDepth(50);

      const tubeStyle = theme.tubeStyle || 'glass';
      const coverG = this.add.graphics();

      if (tubeStyle === 'bamboo') {
        // Solid opaque bamboo cover hiding the animals inside
        const bw = w - 8;
        const bh = h - 14;
        coverG.fillStyle(0x6ca317, 1);
        coverG.fillRoundedRect(-bw / 2, -h / 2 + 6, bw, bh, { tl: 4, tr: 4, bl: 12, br: 12 });
        coverG.fillStyle(0x528010, 0.75);
        coverG.fillRoundedRect(0, -h / 2 + 6, bw / 2, bh, { tl: 0, tr: 4, bl: 0, br: 12 });
        coverG.fillStyle(0xaacc00, 0.45);
        coverG.fillRoundedRect(-bw / 2 + 4, -h / 2 + 12, 5, bh - 18, 2.5);
        coverG.lineStyle(2.5, 0x2c4210, 0.95);
        coverG.strokeRoundedRect(-bw / 2, -h / 2 + 6, bw, bh, { tl: 4, tr: 4, bl: 12, br: 12 });
        // Bamboo node dividers across the cover
        [-h * 0.16, h * 0.17].forEach(ny => {
          coverG.fillStyle(0xd4e09b, 0.9);
          coverG.fillRoundedRect(-bw / 2 - 2, ny - 3, bw + 4, 6, 3);
          coverG.lineStyle(2, 0x2c4210, 0.9);
          coverG.strokeRoundedRect(-bw / 2 - 2, ny - 3, bw + 4, 6, 3);
        });
      } else if (tubeStyle === 'chimney') {
        // Gift-wrapped chimney cover + cross (+) ribbon & bow in the middle
        const cw = w - 10;
        const ch = h - 14;
        coverG.fillStyle(0xb83728, 1);
        coverG.fillRoundedRect(-cw / 2, -h / 2 + 6, cw, ch, { tl: 4, tr: 4, bl: 10, br: 10 });
        coverG.fillStyle(0x8f2419, 0.7);
        coverG.fillRoundedRect(0, -h / 2 + 6, cw / 2, ch, { tl: 0, tr: 4, bl: 0, br: 10 });

        // Vertical ribbon band
        coverG.fillStyle(0xe63946, 1);
        coverG.fillRect(-9, -h / 2 + 6, 18, ch);
        coverG.lineStyle(2, 0xffd166, 1);
        coverG.lineBetween(-9, -h / 2 + 6, -9, -h / 2 + 6 + ch);
        coverG.lineBetween(9, -h / 2 + 6, 9, -h / 2 + 6 + ch);

        // Horizontal ribbon band across the middle
        coverG.fillStyle(0xe63946, 1);
        coverG.fillRect(-cw / 2 - 2, -10, cw + 4, 20);
        coverG.lineStyle(2, 0xffd166, 1);
        coverG.lineBetween(-cw / 2 - 2, -10, cw / 2 + 2, -10);
        coverG.lineBetween(-cw / 2 - 2, 10, cw / 2 + 2, 10);

        // Chunky Gift Bow at the center cross
        coverG.fillStyle(0xe63946, 1);
        coverG.lineStyle(2.5, 0x6b111a, 1);
        coverG.fillEllipse(-14, -22, 22, 14);
        coverG.strokeEllipse(-14, -22, 22, 14);
        coverG.fillEllipse(14, -22, 22, 14);
        coverG.strokeEllipse(14, -22, 22, 14);
        coverG.fillStyle(0xffd166, 1);
        coverG.fillCircle(0, -20, 8);
        coverG.strokeCircle(0, -20, 8);
      }
      t.lockBadge.add(coverG);

      const badgeY = tubeStyle === 'chimney' ? 22 : 0;
      const bgRect = this.add.graphics();
      bgRect.fillStyle(0x1b202c, 0.95);
      bgRect.fillRoundedRect(-48, badgeY - 20, 96, 40, 10);
      bgRect.lineStyle(2, 0xffd166, 0.9);
      bgRect.strokeRoundedRect(-48, badgeY - 20, 96, 40, 10);
      t.lockBadge.add(bgRect);

      if (lockSpec.kind === 'type' && lockSpec.color >= 0) {
        const lockTxt = this.add.text(-36, badgeY, '🔒', { fontSize: '15px' }).setOrigin(0, 0.5);
        const iconSp = this.add.sprite(4, badgeY, this.getBallTextureKey(lockSpec.color)).setDisplaySize(24, 24);
        const cntTxt = this.add.text(22, badgeY, `x${lockSpec.count}`, {
          fontFamily: 'sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0, 0.5);
        t.lockBadge.add([lockTxt, iconSp, cntTxt]);
      } else {
        const txt = this.add.text(0, badgeY, `🔒 x${lockSpec.count}`, {
          fontFamily: 'sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0.5);
        t.lockBadge.add(txt);
      }
      t.lockBadge.setVisible(true);
    } else if (t.lockBadge) {
      t.lockBadge.setVisible(false);
    }
  }

  private redrawBallsInTube(t: TubeDisplay, ballSize: number) {
    t.ballSprites.forEach(s => s.destroy());
    t.ballSprites = [];

    // Hide balls inside conditionally locked tubes (bamboo & christmas wrapped tubes reveal on unlock)
    if (EngineCore.isLocked(this.session.state, t.colIndex)) {
      if (t.lockBadge) {
        t.container.bringToTop(t.lockBadge);
      }
      return;
    }

    const balls = this.session.state.cols[t.colIndex];
    if (!balls) return;

    const r = t.width / 2;
    const baseY = t.height / 2 - r / 2 - 8;
    const theme = this.meta.getTheme();

    balls.forEach((ballVal, idx) => {
      const cy = baseY - idx * ballSize;
      const key = this.getBallTextureKey(ballVal);

      const sprite = this.add.sprite(0, cy, key);
      sprite.setDisplaySize(ballSize, ballSize);
      sprite.setInteractive({ useHandCursor: true });

      sprite.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
        if (this.isAnimating || this.activeModal) return;

        if (this.selectedSrc < 0) {
          this.dragCandidate = {
            src: t.colIndex,
            j: idx,
            startX: pointer.x,
            startY: pointer.y
          };
        }

        this.handleBallClick(t.colIndex, idx);
      });

      t.container.add(sprite);
      t.ballSprites.push(sprite);
    });

    if (t.lockBadge) {
      t.container.bringToTop(t.lockBadge);
    }
  }

  private handleBallClick(colIdx: number, ballIdx: number) {
    if (this.isAnimating || this.isDragging) return;

    if (EngineCore.isLocked(this.session.state, colIdx) || this.session.state.gone[colIdx]) {
      this.shakeTube(colIdx);
      this.soundMgr.playInvalid();
      return;
    }

    if (this.selectedSrc < 0) {
      this.selectSegment(colIdx, ballIdx);
      return;
    }

    if (this.selectedSrc === colIdx) {
      if (this.selectedJ === ballIdx) {
        this.deselectSegment();
      } else {
        this.deselectSegment();
        this.selectSegment(colIdx, ballIdx);
      }
      return;
    }

    this.attemptMoveTo(colIdx);
  }

  private handleTubeClick(colIdx: number) {
    if (this.isAnimating || this.isDragging) return;

    if (this.selectedSrc < 0) {
      const col = this.session.state.cols[colIdx];
      if (!col || col.length === 0) return;
      if (EngineCore.isLocked(this.session.state, colIdx)) {
        this.shakeTube(colIdx);
        this.soundMgr.playInvalid();
        return;
      }
      const j = this.session.topRunStart(colIdx);
      this.selectSegment(colIdx, j);
      return;
    }

    if (this.selectedSrc === colIdx) {
      this.deselectSegment();
      return;
    }

    this.attemptMoveTo(colIdx);
  }

  private attemptMoveTo(dst: number) {
    const src = this.selectedSrc;
    const j = this.selectedJ;
    const res = this.session.tryMove(src, j, dst);
    if (!res.ok) {
      this.shakeTube(dst);
      this.soundMgr.playInvalid();
      this.deselectSegment();
      return;
    }
    this.animateMove(src, j, dst, res.events);
  }

  private selectSegment(src: number, j: number) {
    this.selectedSrc = src;
    this.selectedJ = j;
    this.soundMgr.playSelect();

    const tube = this.tubes[src];
    const sprites = tube.ballSprites.slice(j);
    this.liftedSprites = sprites;

    sprites.forEach((sp, i) => {
      this.tweens.add({
        targets: sp,
        y: sp.y - 45 - i * 4,
        duration: 140,
        ease: 'Quad.easeOut'
      });
    });

    this.highlightValidDestinations(src, j);
  }

  private deselectSegment() {
    this.tubes.forEach(t => {
      this.tweens.killTweensOf(t.container);
      t.container.setScale(1.0);
    });

    if (this.selectedSrc >= 0 && this.tubes[this.selectedSrc]) {
      const tube = this.tubes[this.selectedSrc];
      const r = tube.width / 2;
      const baseY = tube.height / 2 - r / 2 - 8;
      const ballSize = tube.ballSize;

      this.liftedSprites.forEach((sp, i) => {
        const origY = baseY - (this.selectedJ + i) * ballSize;
        this.tweens.add({
          targets: sp,
          y: origY,
          duration: 140,
          ease: 'Bounce.easeOut'
        });
      });
    }

    this.selectedSrc = -1;
    this.selectedJ = -1;
    this.liftedSprites = [];
  }

  private animateMove(src: number, j: number, dst: number, events: GameEvent[]) {
    this.isAnimating = true;
    this.dragCandidate = null;

    this.tubes.forEach(t => {
      this.tweens.killTweensOf(t.container);
      t.container.setScale(1.0);
    });

    const srcTube = this.tubes[src];
    const dstTube = this.tubes[dst];
    const movingSprites = srcTube.ballSprites.slice(j);

    const ballSize = dstTube.ballSize;
    const r = dstTube.width / 2;
    const destBaseY = dstTube.height / 2 - r / 2 - 8;
    const destStartIdx = dstTube.ballSprites.length;

    let completed = 0;
    const totalMoving = movingSprites.length;

    movingSprites.forEach((sp, i) => {
      const worldStart = srcTube.container.getWorldTransformMatrix().transformPoint(sp.x, sp.y);
      srcTube.container.remove(sp);
      this.add.existing(sp);
      sp.setPosition(worldStart.x, worldStart.y);

      const targetColIdx = destStartIdx + i;
      const worldTargetY = dstTube.y + destBaseY - targetColIdx * ballSize;
      const worldTargetX = dstTube.x;

      this.tweens.add({
        targets: sp,
        x: worldTargetX,
        y: worldTargetY,
        duration: 240,
        delay: i * 30,
        ease: 'Quad.easeInOut',
        onComplete: () => {
          sp.destroy();
          this.soundMgr.playLand();
          completed++;
          if (completed === totalMoving) {
            this.selectedSrc = -1;
            this.selectedJ = -1;
            this.liftedSprites = [];
            this.processEvents(events);
          }
        }
      });
    });
  }

  private processEvents(events: GameEvent[]) {
    this.updateHUD();

    let collectedCount = 0;
    events.forEach(ev => {
      if (ev.type === 'collected') {
        collectedCount++;
        this.soundMgr.playCollect();
        this.cameras.main.shake(180, 0.006);
        if (this.settings.hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([50, 30, 80]);
        }
        if (this.tubes[ev.col]) {
          this.shakeTube(ev.col);
          this.burstParticles(this.tubes[ev.col].x, this.tubes[ev.col].y);
        }
      } else if (ev.type === 'unlocked') {
        this.soundMgr.playUnlock();
      } else if (ev.type === 'revealed') {
        this.soundMgr.playReveal();
      }
    });
    if (collectedCount > 0 && this.quests) {
      this.quests.record('collect_tubes', collectedCount);
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
    }

    const theme = this.meta.getTheme();
    this.tubes.forEach(t => {
      this.drawTubeSkin(t, t.width, t.height, theme);
      this.redrawBallsInTube(t, t.ballSize);
    });

    this.isAnimating = false;

    if (this.session.isWon()) {
      const wasAutoFinishing = this.isAutoFinishing;
      this.autoFinishQueue = [];
      this.isAutoFinishing = false;
      this.hideAutoFinishButton();
      StorageService.clearSession();
      this.soundMgr.playWin();
      this.launchVictoryFireworks();
      if (wasAutoFinishing) {
        this.isAnimating = true;
        this.time.delayedCall(550, () => {
          this.isAnimating = false;
          this.showWinModal();
        });
      } else {
        this.showWinModal();
      }
      return;
    }

    this.persistMidGameSession();

    if (this.autoFinishQueue.length > 0) {
      if (this.autoFinishQueue.length === 1) {
        this.launchSideFireworks();
      }
      const next = this.autoFinishQueue.shift()!;
      const res = this.session.tryMove(next.src, next.j, next.dst);
      if (res.ok) {
        this.updateHUD();
        this.animateMove(next.src, next.j, next.dst, res.events);
        return;
      }
      this.autoFinishQueue = [];
      this.isAutoFinishing = false;
    }

    this.updateAutoFinishButton();

    const dead = this.session.deadReason();
    if (dead !== '') {
      this.soundMgr.playDeadlock();
      this.showDeadlockModal(dead);
    }
  }

  private shakeTube(colIdx: number) {
    const t = this.tubes[colIdx];
    if (!t) return;
    this.tweens.add({
      targets: t.container,
      x: t.x + 8,
      duration: 35,
      yoyo: true,
      repeat: 3,
      onComplete: () => t.container.setX(t.x)
    });
  }

  private burstParticles(x: number, y: number) {
    const emitter = this.add.particles(x, y, 'sparkle', {
      speed: { min: 80, max: 260 },
      angle: { min: 0, max: 360 },
      scale: { start: 0.6, end: 0 },
      blendMode: 'ADD',
      lifespan: 600,
      quantity: 24,
      stopAfter: 24
    });
    this.time.delayedCall(800, () => emitter.destroy());
  }

  private launchSideFireworks() {
    const palette = [0xffd166, 0x00f5d4, 0xff4757, 0xa78bfa, 0x4ade80];
    const left = this.add.particles(60, 880, 'particle_star', {
      speed: { min: 320, max: 560 },
      angle: { min: -78, max: -35 },
      gravityY: 320,
      scale: { start: 0.9, end: 0 },
      tint: palette,
      blendMode: 'ADD',
      lifespan: 850,
      quantity: 28,
      stopAfter: 28
    }).setDepth(950);
    const right = this.add.particles(660, 880, 'particle_star', {
      speed: { min: 320, max: 560 },
      angle: { min: -145, max: -102 },
      gravityY: 320,
      scale: { start: 0.9, end: 0 },
      tint: palette,
      blendMode: 'ADD',
      lifespan: 850,
      quantity: 28,
      stopAfter: 28
    }).setDepth(950);
    this.time.delayedCall(1000, () => {
      left.destroy();
      right.destroy();
    });
  }

  private launchVictoryFireworks() {
    const palette = [0xffd166, 0x00f5d4, 0xff4757, 0xa78bfa, 0x4ade80];
    this.launchSideFireworks();
    const spots = [
      { x: 150, y: 360, delay: 120 },
      { x: 570, y: 360, delay: 220 }
    ];
    spots.forEach(sp => {
      this.time.delayedCall(sp.delay, () => {
        const em = this.add.particles(sp.x, sp.y, 'sparkle', {
          speed: { min: 110, max: 320 },
          angle: { min: 0, max: 360 },
          gravityY: 200,
          scale: { start: 0.85, end: 0 },
          tint: palette,
          blendMode: 'ADD',
          lifespan: 750,
          quantity: 32,
          stopAfter: 32
        }).setDepth(950);
        this.time.delayedCall(900, () => em.destroy());
      });
    });
  }

  // ==========================
  // HUD & Modals
  // ==========================

  private buildHUD() {
    this.hudContainer = this.add.container(0, 0);

    const theme = this.meta.getTheme();
    this.hudBarBg = this.add.graphics();
    this.hudBarBg.fillStyle(theme.hudBg, 0.96);
    this.hudBarBg.fillRoundedRect(16, 16, 688, 84, 18);
    this.hudBarBg.lineStyle(2.5, theme.accent, 0.72);
    this.hudBarBg.strokeRoundedRect(16, 16, 688, 84, 18);
    this.hudContainer.add(this.hudBarBg);

    this.levelText = this.add.text(36, 42, 'LEVEL 1', {
      fontFamily: 'sans-serif',
      fontSize: '25px',
      fontStyle: 'bold',
      color: '#ffffff'
    });
    this.hudContainer.add(this.levelText);

    // Progress counter
    this.progressText = this.add.text(215, 43, '🎯 0/3', {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      color: '#00f5d4'
    });
    this.hudContainer.add(this.progressText);

    // Streak & Coins
    this.streakText = this.add.text(340, 43, '🔥0', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      color: '#ffaa00'
    });
    this.hudContainer.add(this.streakText);

    this.coinsText = this.add.text(405, 43, '💰0', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      color: '#ffd166'
    });
    this.hudContainer.add(this.coinsText);

    // Direct Skin Selector Button (🎨)
    const skinBtn = this.add.text(490, 42, '🎨', { fontSize: '24px' })
      .setInteractive({ useHandCursor: true });
    skinBtn.on('pointerdown', () => this.showSkinSelectorModal());
    this.hudContainer.add(skinBtn);

    const helpBtn = this.add.text(542, 42, '❓', { fontSize: '24px' })
      .setInteractive({ useHandCursor: true });
    helpBtn.on('pointerdown', () => this.showHowToPlayModal());
    this.hudContainer.add(helpBtn);

    const dbgBtn = this.add.text(596, 42, '🛠️', { fontSize: '24px' })
      .setInteractive({ useHandCursor: true });
    dbgBtn.on('pointerdown', () => this.showDebugModal());
    this.hudContainer.add(dbgBtn);

    const setBtn = this.add.text(650, 42, '⚙️', { fontSize: '24px' })
      .setInteractive({ useHandCursor: true });
    setBtn.on('pointerdown', () => this.showSettingsModal());
    this.hudContainer.add(setBtn);

    this.buildBottomBar();
  }

  private persistMidGameSession() {
    if (!this.session || this.session.isWon()) return;
    const elapsedMs = Math.max(0, Date.now() - this.levelStartTime);
    StorageService.saveSession(
      this.session,
      this.progression.current_level,
      this.isDailyMode,
      this.dailyDateStr,
      elapsedMs
    );
  }

  private hideAutoFinishButton() {
    if (this.autoFinishBtn) {
      this.autoFinishBtn.destroy();
      this.autoFinishBtn = undefined;
    }
  }

  private updateAutoFinishButton() {
    this.hideAutoFinishButton();
    if (!this.session || this.isAnimating || this.activeModal) return;
    const moves = this.session.getAutoFinishMoves(8, 350);
    if (!moves) return;

    const btn = this.add.container(360, this.scale.height - 140).setDepth(35);
    const bg = this.add.graphics();
    bg.fillStyle(0x00b894, 0.96);
    bg.fillRoundedRect(-145, -26, 290, 52, 26);
    bg.lineStyle(2, 0x55efc4, 1);
    bg.strokeRoundedRect(-145, -26, 290, 52, 26);

    const txt = this.add.text(0, 0, `⚡  AUTO-FINISH (${moves.length})`, {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);

    btn.add([bg, txt]);
    btn.setSize(290, 52).setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => this.triggerAutoFinish());
    this.tweens.add({
      targets: btn,
      scale: 1.04,
      duration: 600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    this.autoFinishBtn = btn;
  }

  private triggerAutoFinish() {
    if (this.isAnimating || this.activeModal) return;
    const moves = this.session.getAutoFinishMoves(8, 350);
    if (!moves || moves.length === 0) {
      this.hideAutoFinishButton();
      return;
    }
    this.hideAutoFinishButton();
    this.deselectSegment();
    this.autoFinishQueue = [...moves];
    this.isAutoFinishing = true;
    if (this.autoFinishQueue.length <= 2) {
      this.launchSideFireworks();
    }
    AnalyticsService.log('auto_finish', { level: this.progression.current_level, isDaily: this.isDailyMode });
    const first = this.autoFinishQueue.shift()!;
    const res = this.session.tryMove(first.src, first.j, first.dst);
    if (res.ok) {
      this.updateHUD();
      this.animateMove(first.src, first.j, first.dst, res.events);
    } else {
      this.autoFinishQueue = [];
      this.isAutoFinishing = false;
    }
  }

  private buildBottomBar() {
    // Placed right below Top Header Bar (y = 140) as compact icon buttons with top-right count badges
    const actionY = 140;
    const btnW = 96;
    const btnH = 56;
    const halfW = btnW / 2;
    const halfH = btnH / 2;

    const createActionBtn = (
      x: number,
      icon: string,
      label: string,
      fillColor: number,
      borderColor: number,
      borderAlpha: number,
      badgeBgColor: number,
      onClick: () => void
    ): { container: Phaser.GameObjects.Container; badgeText: Phaser.GameObjects.Text } => {
      const cont = this.add.container(x, actionY).setDepth(20);
      const bg = this.add.graphics();
      bg.fillStyle(fillColor, 0.94);
      bg.fillRoundedRect(-halfW, -halfH, btnW, btnH, 16);
      bg.lineStyle(2, borderColor, borderAlpha);
      bg.strokeRoundedRect(-halfW, -halfH, btnW, btnH, 16);

      const iconTxt = this.add.text(0, -6, icon, {
        fontFamily: 'sans-serif',
        fontSize: '23px'
      }).setOrigin(0.5);

      const lblTxt = this.add.text(0, 16, label, {
        fontFamily: 'sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#dbe4f0'
      }).setOrigin(0.5);

      const badgeBg = this.add.graphics();
      badgeBg.fillStyle(badgeBgColor, 1);
      badgeBg.fillCircle(halfW - 8, -halfH + 4, 13);
      badgeBg.lineStyle(2, 0x0f172a, 1);
      badgeBg.strokeCircle(halfW - 8, -halfH + 4, 13);

      const badgeText = this.add.text(halfW - 8, -halfH + 4, '0', {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffffff'
      }).setOrigin(0.5);

      cont.add([bg, iconTxt, lblTxt, badgeBg, badgeText]);
      cont.setSize(btnW, btnH).setInteractive({ useHandCursor: true });
      cont.on('pointerdown', onClick);
      return { container: cont, badgeText };
    };

    const undoBtn = createActionBtn(180, '↩', 'Undo', CORE_UI_COLORS.btnUndoBg, 0xffffff, 0.3, 0x475569, () => this.handleUndo());
    this.undoBtnText = undoBtn.badgeText;

    const hintBtn = createActionBtn(300, '💡', 'Hint', CORE_UI_COLORS.btnHintBg, CORE_UI_COLORS.btnHintBorder, 0.85, 0x0284c7, () => this.handleHint());
    this.hintBtnText = hintBtn.badgeText;

    const tubeBtn = createActionBtn(420, '🧪', 'Tube', CORE_UI_COLORS.btnExtraTubeBg, CORE_UI_COLORS.btnExtraTubeBorder, 0.85, 0x16a34a, () => this.handleExtraTube());
    this.extraTubeBtn = tubeBtn.container;
    this.extraTubeBtnText = tubeBtn.badgeText;

    const shuffleBtn = createActionBtn(540, '🔀', 'Shuffle', 0x6d28d9, 0xa78bfa, 0.85, 0x7c3aed, () => this.handleShuffle());
    this.shuffleBtnText = shuffleBtn.badgeText;
  }

  private updateHUD() {
    if (this.isDailyMode) {
      this.levelText.setText('📅 DAILY');
    } else {
      const badge = this.progression.getBadge();
      const badgeTag = badge === 'VERY_HARD' ? ' 🔥' : badge === 'HARD' ? ' ⚡' : '';
      this.levelText.setText(`LEVEL ${this.progression.current_level}${badgeTag}`);
    }

    const prog = this.session.progress();
    this.progressText.setText(`🎯 ${prog.done}/${prog.total}`);
    this.streakText.setText(`🔥${this.meta.winStreak}`);
    this.coinsText.setText(`💰${this.meta.coins}`);

    const remainingUndo = Math.max(0, 3 - this.session.undos_used);
    this.undoBtnText.setText(`${remainingUndo}`);
    if (this.hintBtnText) {
      this.hintBtnText.setText(this.meta.hints > 0 ? `${this.meta.hints}` : '+');
    }
    if (this.extraTubeBtnText) {
      this.extraTubeBtnText.setText(this.meta.extraTubes > 0 ? `${this.meta.extraTubes}` : '+');
    }
    if (this.shuffleBtnText) {
      this.shuffleBtnText.setText(this.meta.shuffles > 0 ? `${this.meta.shuffles}` : '+');
    }
  }

  private handleUndo() {
    if (this.session.undo()) {
      AnalyticsService.log('booster_used', { booster: 'undo', level: this.progression.current_level });
      this.soundMgr.playSelect();
      this.renderBoard();
      this.updateHUD();
      this.persistMidGameSession();
      this.updateAutoFinishButton();
    } else {
      this.soundMgr.playInvalid();
    }
  }

  private clearBoosterConfirm() {
    this.pendingBooster = null;
    if (this.pendingBoosterTimer) {
      this.pendingBoosterTimer.destroy();
      this.pendingBoosterTimer = undefined;
    }
    if (this.boosterToast) {
      this.boosterToast.destroy();
      this.boosterToast = undefined;
    }
  }

  private showBoosterConfirmToast(kind: 'hint' | 'tube' | 'shuffle') {
    this.clearBoosterConfirm();
    this.pendingBooster = kind;

    const toast = this.add.container(360, 1138).setDepth(120);
    const tBg = this.add.graphics();
    tBg.fillStyle(0x161f30, 0.96);
    tBg.fillRoundedRect(-215, -22, 430, 44, 14);
    tBg.lineStyle(2, 0xf6d365, 0.9);
    tBg.strokeRoundedRect(-215, -22, 430, 44, 14);
    const label =
      kind === 'hint'
        ? '💡 Tap Hint again to confirm'
        : kind === 'tube'
          ? '🧪 Tap Tube again to confirm'
          : '🔀 Tap Shuffle again to confirm';
    const tTxt = this.add.text(0, 0, label, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
    toast.add([tBg, tTxt]);
    this.boosterToast = toast;

    this.pendingBoosterTimer = this.time.delayedCall(2800, () => {
      this.clearBoosterConfirm();
    });
  }

  private showGetBoosterModal(kind: 'hint' | 'tube' | 'shuffle') {
    this.closeModal();
    const isHint = kind === 'hint';
    const isShuffle = kind === 'shuffle';
    const coinCost = isHint ? 20 : isShuffle ? 30 : 40;
    const title = isHint
      ? '💡  GET +1 HINT'
      : isShuffle
        ? '🔀  GET +1 SHUFFLE'
        : '🧪  GET +1 EXTRA TUBE';
    const adLabel = isHint ? 'HINT' : isShuffle ? 'SHUFFLE' : 'TUBE';
    const m = this.add.container(360, this.scale.height / 2).setDepth(1000);

    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-245, -215, 490, 430, 24);
    bg.lineStyle(2, 0x00f5d4, 0.8);
    bg.strokeRoundedRect(-245, -215, 490, 430, 24);
    m.add(bg);

    m.add(
      this.add.text(0, -162, title, {
        fontFamily: 'sans-serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#ffd166'
      }).setOrigin(0.5)
    );
    m.add(
      this.add.text(0, -116, 'Out of boosters! Watch an ad or buy with coins:', {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        color: '#cbd5e1'
      }).setOrigin(0.5)
    );

    const adBtn = this.add.container(0, -34);
    const adBg = this.add.graphics();
    adBg.fillStyle(0x3ba55d, 1);
    adBg.fillRoundedRect(-200, -30, 400, 60, 14);
    adBtn.add([
      adBg,
      this.add.text(0, 0, `▶  WATCH AD (+1 ${adLabel})`, {
        fontFamily: 'sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#ffffff'
      }).setOrigin(0.5)
    ]);
    adBtn.setSize(400, 60).setInteractive({ useHandCursor: true });
    adBtn.on('pointerdown', () => {
      if (isHint) this.meta.hints += 1;
      else if (isShuffle) this.meta.shuffles += 1;
      else this.meta.extraTubes += 1;
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.soundMgr.playCollect();
      this.updateHUD();
      this.closeModal();
    });
    m.add(adBtn);

    const canBuy = this.meta.coins >= coinCost;
    const buyBtn = this.add.container(0, 52);
    const buyBg = this.add.graphics();
    buyBg.fillStyle(canBuy ? 0xf6d365 : 0x4a5568, 1);
    buyBg.fillRoundedRect(-200, -30, 400, 60, 14);
    buyBtn.add([
      buyBg,
      this.add.text(0, 0, `🪙  BUY +1 (${coinCost} COINS)`, {
        fontFamily: 'sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: canBuy ? '#3b2606' : '#a0aec0'
      }).setOrigin(0.5)
    ]);
    if (canBuy) {
      buyBtn.setSize(400, 60).setInteractive({ useHandCursor: true });
      buyBtn.on('pointerdown', () => {
        this.meta.coins -= coinCost;
        if (isHint) this.meta.hints += 1;
        else if (isShuffle) this.meta.shuffles += 1;
        else this.meta.extraTubes += 1;
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playCollect();
        this.updateHUD();
        this.closeModal();
      });
    }
    m.add(buyBtn);

    const closeBtn = this.add
      .text(0, 154, '✕ CLOSE', {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#cbd5e1'
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());
    m.add(closeBtn);
    this.activeModal = m;
  }

  private handleHint() {
    if (this.meta.hints <= 0) {
      this.clearBoosterConfirm();
      this.soundMgr.playSelect();
      this.showGetBoosterModal('hint');
      return;
    }
    if (this.pendingBooster !== 'hint') {
      this.soundMgr.playSelect();
      this.showBoosterConfirmToast('hint');
      return;
    }
    this.clearBoosterConfirm();
    const hintMove = this.session.hint();
    if (!hintMove) {
      this.soundMgr.playInvalid();
      return;
    }
    this.meta.hints -= 1;
    AnalyticsService.log('booster_used', { booster: 'hint', level: this.progression.current_level });
    StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
    this.updateHUD();
    this.soundMgr.playSelect();
    this.deselectSegment();

    const srcT = this.tubes[hintMove.src];
    const dstT = this.tubes[hintMove.dst];
    if (srcT && dstT) {
      this.tweens.add({
        targets: [srcT.container, dstT.container],
        scale: 1.1,
        duration: 180,
        yoyo: true,
        repeat: 2
      });
    }
  }

  private handleExtraTube() {
    if (this.meta.extraTubes <= 0) {
      this.clearBoosterConfirm();
      this.soundMgr.playSelect();
      this.showGetBoosterModal('tube');
      return;
    }
    if (this.pendingBooster !== 'tube') {
      this.soundMgr.playSelect();
      this.showBoosterConfirmToast('tube');
      return;
    }
    this.clearBoosterConfirm();
    const col = this.session.addExtraTube();
    if (col >= 0) {
      this.meta.extraTubes -= 1;
      AnalyticsService.log('booster_used', { booster: 'tube', level: this.progression.current_level });
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      this.soundMgr.playUnlock();
      this.renderBoard();
      this.updateHUD();
      this.persistMidGameSession();
    } else {
      this.soundMgr.playInvalid();
    }
  }

  private handleShuffle(skipConfirm: boolean = false) {
    if (this.meta.shuffles <= 0) {
      this.clearBoosterConfirm();
      this.soundMgr.playSelect();
      this.showGetBoosterModal('shuffle');
      return;
    }
    if (!skipConfirm && this.pendingBooster !== 'shuffle') {
      this.soundMgr.playSelect();
      this.showBoosterConfirmToast('shuffle');
      return;
    }
    this.clearBoosterConfirm();
    const ok = this.session.shuffle(new RNG((Date.now() >>> 0) || 1));
    if (ok) {
      this.meta.shuffles -= 1;
      AnalyticsService.log('booster_used', { booster: 'shuffle', level: this.progression.current_level });
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      this.soundMgr.playUnlock();
      this.deselectSegment();
      this.renderBoard();
      this.updateHUD();
      this.persistMidGameSession();
      this.updateAutoFinishButton();
    } else {
      this.soundMgr.playInvalid();
    }
  }

  private showHowToPlayModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-300, -450, 600, 900, 24);
    bg.lineStyle(3, 0x00bbf9, 0.8);
    bg.strokeRoundedRect(-300, -450, 600, 900, 24);
    m.add(bg);

    const title = this.add.text(0, -390, '📖 HOW TO PLAY', {
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    m.add(title);

    const cards = [
      {
        h: '1. Multi-Color Segment Move',
        b: 'Tap or drag from ANY ball in a tube to lift it together with all balls above it. The bottom ball of the group must match the top ball of the target tube (or drop into an empty tube).'
      },
      {
        h: '2. Fill Target Tubes & Replace',
        b: 'Each tube has a target color at its base. When a tube is filled with balls matching its target color, it is collected and a new tube slides in from the queue.'
      },
      {
        h: '3. Mystery Balls (?) & Locked Tubes (🔒)',
        b: 'Mystery (?) balls cannot be placed onto non-empty tubes and reveal their color when reaching the top. Locked tubes (🔒 xN or 🔒 color) unlock once you collect enough targets.'
      },
      {
        h: '4. Boosters (Undo, Hint, +Tube)',
        b: 'Use Undo to step back (up to 3 times), Hint to preview the best move, or +Tube to add 1 extra empty tube when stuck.'
      }
    ];

    cards.forEach((c, idx) => {
      const cy = -260 + idx * 165;
      const cardBg = this.add.graphics();
      cardBg.fillStyle(0x222938, 1);
      cardBg.fillRoundedRect(-270, cy - 65, 540, 145, 14);
      m.add(cardBg);

      const hTxt = this.add.text(-250, cy - 50, c.h, {
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#ffd166'
      });
      const bTxt = this.add.text(-250, cy - 20, c.b, {
        fontSize: '16px',
        color: '#dbe4f0',
        wordWrap: { width: 500 }
      });
      m.add([hTxt, bTxt]);
    });

    const closeBtn = this.add.container(0, 380);
    const cbg = this.add.graphics();
    cbg.fillStyle(0x00bbf9, 1);
    cbg.fillRoundedRect(-120, -28, 240, 56, 14);
    const ctxt = this.add.text(0, 0, 'GOT IT!', {
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    closeBtn.add([cbg, ctxt]);
    closeBtn.setSize(240, 56).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());
    m.add(closeBtn);

    this.activeModal = m;
  }

  private showLevelSelectModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-290, -400, 580, 800, 24);
    bg.lineStyle(2, 0x00f5d4, 0.7);
    bg.strokeRoundedRect(-290, -400, 580, 800, 24);
    m.add(bg);

    const title = this.add.text(0, -345, 'SELECT LEVEL', {
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    m.add(title);

    const today = new Date().toISOString().slice(0, 10);
    const dailyDone = this.meta.isDailyCompleted(today);
    const dailyBtn = this.add.text(0, -285, dailyDone ? `📅 Daily (${today}) ✅` : `📅 Play Daily Challenge (${today})`, {
      fontSize: '20px',
      fontStyle: 'bold',
      color: dailyDone ? '#00f5d4' : '#ffd166'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    dailyBtn.on('pointerdown', () => this.startLevel(15, today));
    m.add(dailyBtn);

    const maxShow = Math.max(20, this.progression.max_unlocked_level + 4);
    const cols = 4;
    for (let i = 0; i < Math.min(20, maxShow); i++) {
      const lvNum = i + 1;
      const unlocked = lvNum <= this.progression.max_unlocked_level;
      const gx = -195 + (i % cols) * 130;
      const gy = -200 + Math.floor(i / cols) * 100;

      const cell = this.add.container(gx, gy);
      const cellBg = this.add.graphics();
      cellBg.fillStyle(unlocked ? 0x264653 : 0x1b1f29, 1);
      cellBg.fillRoundedRect(-50, -35, 100, 70, 12);
      if (lvNum === this.progression.current_level) {
        cellBg.lineStyle(3, 0x00f5d4, 1);
        cellBg.strokeRoundedRect(-50, -35, 100, 70, 12);
      }

      const txt = this.add.text(0, 0, unlocked ? `${lvNum}` : `🔒`, {
        fontSize: '22px',
        fontStyle: 'bold',
        color: unlocked ? '#ffffff' : '#666666'
      }).setOrigin(0.5);

      cell.add([cellBg, txt]);
      if (unlocked) {
        cell.setSize(100, 70).setInteractive({ useHandCursor: true });
        cell.on('pointerdown', () => this.startLevel(lvNum));
      }
      m.add(cell);
    }

    const closeBtn = this.add.text(0, 340, '✕ CLOSE', {
      fontSize: '22px',
      color: '#cccccc'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());
    m.add(closeBtn);

    this.activeModal = m;
  }

  private showWinModal() {
    this.closeModal();
    const clearedLevel = this.progression.current_level;
    const elapsedSec = Math.max(1, Math.floor((Date.now() - this.levelStartTime) / 1000));
    const isPerfect = this.session.undos_used === 0 && !this.session.state.extra_used;
    const reward = this.meta.rewardWin(isPerfect);
    const earnedCoins = reward.coins * 5; // richer Victory coin reward
    this.meta.coins += earnedCoins - reward.coins;

    const isWinterEvent = this.meta.getTheme().id === 'christmas';
    const tokenRes = this.meta.rewardEventToken(isWinterEvent, isPerfect);
    const tokenIcon = tokenRes.tokenType === 'snowflake' ? '❄️' : '🍊';
    const currentTokens = isWinterEvent ? this.meta.snowflakes : this.meta.yuzu;

    if (this.isDailyMode) {
      this.meta.markDailyCompleted(this.dailyDateStr);
    } else {
      this.progression.onWin();
    }
    this.energy.resetStrikes();
    if (this.quests) {
      this.quests.record('win_levels', 1);
      if (isPerfect) this.quests.record('perfect_win', 1);
    }
    AnalyticsService.log('level_win', {
      level: clearedLevel,
      isDaily: this.isDailyMode,
      moves: this.session.moves,
      elapsedSec
    });
    StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
    this.updateHUD();

    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(1000);

    // Backdrop
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);

    // Main Card Panel
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-265, -340, 530, 690, 28);
    bg.lineStyle(2, 0x323e57, 0.9);
    bg.strokeRoundedRect(-265, -340, 530, 690, 28);
    m.add(bg);

    // 1. Overlapping Gold VICTORY! Banner
    const banner = this.add.container(0, -340);
    const bGraphics = this.add.graphics();
    bGraphics.fillStyle(0xc59225, 1);
    bGraphics.fillRoundedRect(-190, -34, 380, 72, 36);
    bGraphics.fillStyle(0xf2c94c, 1);
    bGraphics.fillRoundedRect(-190, -38, 380, 68, 34);
    bGraphics.lineStyle(2, 0xfff0a5, 0.8);
    bGraphics.strokeRoundedRect(-190, -38, 380, 68, 34);
    const bTxt = this.add.text(0, -4, '🏆  VICTORY!  🏅', {
      fontFamily: 'sans-serif',
      fontSize: '32px',
      fontStyle: 'bold',
      color: '#3b2606'
    }).setOrigin(0.5);
    banner.add([bGraphics, bTxt]);
    m.add(banner);

    // 2. Subtitle Pill: ● LEVEL N · PERFECT
    const subBg = this.add.graphics();
    subBg.fillStyle(0x111722, 0.95);
    subBg.fillRoundedRect(-145, -290, 290, 30, 15);
    m.add(subBg);

    const subLabel = this.isDailyMode
      ? `● DAILY CHALLENGE · ${isPerfect ? 'PERFECT' : 'CLEARED'}`
      : `● LEVEL ${clearedLevel} · ${isPerfect ? 'PERFECT' : 'CLEARED'}`;
    const subTxt = this.add.text(0, -275, subLabel, {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#00f5d4'
    }).setOrigin(0.5);
    m.add(subTxt);

    // 3. Three Tilted Star Cards
    const starConfigs = [
      { x: -108, y: -186, size: 78, angle: -10, delay: 120, active: reward.stars >= 1 },
      { x: 0, y: -200, size: 96, angle: 0, delay: 240, active: reward.stars >= 2 },
      { x: 108, y: -186, size: 78, angle: 10, delay: 360, active: reward.stars >= 3 }
    ];
    starConfigs.forEach((sc, idx) => {
      const sCard = this.add.container(sc.x, sc.y);
      sCard.setAngle(sc.angle);
      const sg = this.add.graphics();
      const half = sc.size / 2;
      if (idx === 1 && sc.active) {
        sg.fillStyle(0xffd166, 0.14);
        sg.fillRoundedRect(-half - 8, -half - 8, sc.size + 16, sc.size + 16, 22);
      }
      sg.fillStyle(0x131926, 1);
      sg.fillRoundedRect(-half, -half, sc.size, sc.size, 18);
      sg.lineStyle(2, sc.active ? 0x3b4863 : 0x222938, 1);
      sg.strokeRoundedRect(-half, -half, sc.size, sc.size, 18);

      const starChar = this.add.text(0, 0, sc.active ? '★' : '☆', {
        fontSize: idx === 1 ? '54px' : '42px',
        color: sc.active ? '#f6d365' : '#3a455d'
      }).setOrigin(0.5);
      sCard.add([sg, starChar]);

      sCard.setScale(0);
      this.tweens.add({
        targets: sCard,
        scale: 1,
        duration: 280,
        delay: sc.delay,
        ease: 'Back.easeOut'
      });
      m.add(sCard);
    });

    // 4. Capybara Mascot (Happy / Cheering)
    const capyGlow = this.add.graphics();
    capyGlow.fillStyle(0xf6d365, 0.12);
    capyGlow.fillCircle(0, -35, 92);
    m.add(capyGlow);
    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    this.modalMascot = new CapybaraMascot(this, 360, 692, 172, 1005, outfit);
    this.modalMascot.react('cheer', true);

    // 5. Compact 2-Pill Reward Summary (Total + Gained)
    const rewardPills = [
      { x: -118, icon: '🪙', total: this.meta.coins, gained: earnedCoins, gainColor: '#4ade80' },
      { x: 118, icon: tokenIcon, total: currentTokens, gained: tokenRes.amount, gainColor: '#ffd166' }
    ];
    rewardPills.forEach(rp => {
      const pBg = this.add.graphics();
      pBg.fillStyle(0x121824, 1);
      pBg.fillRoundedRect(rp.x - 108, 72, 216, 54, 14);
      pBg.lineStyle(1.5, 0x2a344a, 1);
      pBg.strokeRoundedRect(rp.x - 108, 72, 216, 54, 14);
      m.add(pBg);

      m.add(
        this.add.text(rp.x - 86, 99, `${rp.icon} ${rp.total.toLocaleString('en-US')}`, {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0, 0.5)
      );
      m.add(
        this.add.text(rp.x + 88, 99, `+${rp.gained}`, {
          fontFamily: 'sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: rp.gainColor
        }).setOrigin(1, 0.5)
      );
    });

    // 6. NEXT LEVEL Green Primary Button
    const nextBtn = this.add.container(0, 174);
    const nextBg = this.add.graphics();
    nextBg.fillStyle(0x3ba55d, 1);
    nextBg.fillRoundedRect(-230, -32, 460, 64, 16);
    const nextTxt = this.add.text(0, 0, 'NEXT LEVEL  ➔', {
      fontFamily: 'sans-serif',
      fontSize: '21px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    nextBtn.add([nextBg, nextTxt]);
    nextBtn.setSize(460, 64).setInteractive({ useHandCursor: true });
    nextBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.startLevel(this.progression.current_level);
    });
    m.add(nextBtn);

    // 7. Bottom Utility Icon Buttons (Replay, Home)
    const utilBtns = [
      { x: -52, icon: '↺', action: () => this.startLevel(clearedLevel, this.dailyDateStr) },
      { x: 52, icon: '🏠', action: () => this.scene.start('HomeScene') }
    ];
    utilBtns.forEach(ub => {
      const uCont = this.add.container(ub.x, 268);
      const uBg = this.add.graphics();
      uBg.fillStyle(0x232d42, 1);
      uBg.fillRoundedRect(-34, -34, 68, 68, 16);
      uBg.lineStyle(1.5, 0x364463, 1);
      uBg.strokeRoundedRect(-34, -34, 68, 68, 16);
      const uTxt = this.add.text(0, 0, ub.icon, {
        fontSize: '26px',
        color: '#dbe4f0'
      }).setOrigin(0.5);
      uCont.add([uBg, uTxt]);
      uCont.setSize(68, 68).setInteractive({ useHandCursor: true });
      uCont.on('pointerdown', ub.action);
      m.add(uCont);
    });

    this.activeModal = m;
  }

  private showDeadlockModal(reason: string) {
    this.closeModal();
    const failedLevel = this.progression.current_level;
    const elapsedSec = Math.max(1, Math.floor((Date.now() - this.levelStartTime) / 1000));
    const mins = Math.floor(elapsedSec / 60).toString().padStart(2, '0');
    const secs = (elapsedSec % 60).toString().padStart(2, '0');
    const timeStr = `${mins}:${secs}`;

    const prog = this.session.progress();
    const pct = prog.total > 0 ? Math.min(99, Math.round((prog.done / prog.total) * 100)) : 0;
    const parMoves = Math.max(5, this.session.level.total_targets * 3);

    this.progression.onFail();
    this.meta.winStreak = 0;
    const lostLife = this.energy.recordDeadlock();
    AnalyticsService.log('level_deadlock', {
      level: failedLevel,
      isDaily: this.isDailyMode,
      reason,
      moves: this.session.moves
    });
    StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
    this.updateHUD();

    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(1000);

    // Backdrop & Main Card
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-265, -345, 530, 695, 28);
    bg.lineStyle(2, 0x323e57, 0.9);
    bg.strokeRoundedRect(-265, -345, 530, 695, 28);
    m.add(bg);

    // 1. Overlapping Banner (Orange Warning for Strike 1-2, Red LEVEL FAILED for Strike 3)
    const banner = this.add.container(0, -345);
    const bGraphics = this.add.graphics();
    const bannerDark = lostLife ? 0xa81d2b : 0xb45309;
    const bannerMain = lostLife ? 0xe63946 : 0xf59e0b;
    const bannerStroke = lostLife ? 0xff758f : 0xfde68a;
    bGraphics.fillStyle(bannerDark, 1);
    bGraphics.fillRoundedRect(-200, -34, 400, 72, 36);
    bGraphics.fillStyle(bannerMain, 1);
    bGraphics.fillRoundedRect(-200, -38, 400, 68, 34);
    bGraphics.lineStyle(2, bannerStroke, 0.7);
    bGraphics.strokeRoundedRect(-200, -38, 400, 68, 34);
    const bannerText = lostLife
      ? '💔  LEVEL FAILED! (-1 ⚡)'
      : `⚠️  DEADLOCK (${this.energy.deadlockStrikes}/3)  ⚠️`;
    const bTxt = this.add.text(0, -4, bannerText, {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: lostLife ? '#ffffff' : '#2b1900'
    }).setOrigin(0.5);
    banner.add([bGraphics, bTxt]);
    m.add(banner);

    // Top-right Red X Close Button
    const xBtn = this.add.container(245, -335);
    const xBg = this.add.graphics();
    xBg.fillStyle(0xe63946, 1);
    xBg.fillCircle(0, 0, 22);
    xBg.lineStyle(2, 0xff8fa3, 0.8);
    xBg.strokeCircle(0, 0, 22);
    const xTxt = this.add.text(0, -1, '✕', {
      fontSize: '19px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    xBtn.add([xBg, xTxt]);
    xBtn.setSize(44, 44).setInteractive({ useHandCursor: true });
    xBtn.on('pointerdown', () => this.closeModal());
    m.add(xBtn);

    // 2. Subtitle Pill: ● LEVEL N · OUT OF MOVES
    const reasonLabel = reason === 'doomed' ? 'DOOMED BOARD' : reason === 'closed_cycle' ? 'CLOSED LOOP' : 'OUT OF MOVES';
    const subBg = this.add.graphics();
    subBg.fillStyle(0x111722, 0.95);
    subBg.fillRoundedRect(-155, -295, 310, 30, 15);
    const subTxt = this.add.text(0, -280, `● LEVEL ${failedLevel} · ${reasonLabel}`, {
      fontFamily: 'sans-serif',
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
    m.add([subBg, subTxt]);

    // 3. Capybara Mascot (Sad / Crying)
    const sadGlow = this.add.graphics();
    sadGlow.fillStyle(0xff5400, 0.12);
    sadGlow.fillCircle(0, -162, 86);
    m.add(sadGlow);
    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    this.modalMascot = new CapybaraMascot(this, 360, 565, 165, 1005, outfit);
    this.modalMascot.react('sad', true);

    // 4. Compact Progress Panel
    const progPanel = this.add.graphics();
    progPanel.fillStyle(0x121824, 1);
    progPanel.fillRoundedRect(-230, -52, 460, 96, 16);
    progPanel.lineStyle(1.5, 0x2a344a, 1);
    progPanel.strokeRoundedRect(-230, -52, 460, 96, 16);
    m.add(progPanel);

    const progLbl = this.add.text(-208, -36, `PROGRESS • ${pct}%`, {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffd166'
    });
    const statLine = this.add.text(208, -36, `Moves: ${this.session.moves}/${parMoves}  •  ⏱️ ${timeStr}`, {
      fontFamily: 'sans-serif',
      fontSize: '13px',
      fontStyle: 'bold',
      color: '#dce4f0'
    }).setOrigin(1, 0);
    m.add([progLbl, statLine]);

    const barW = 416;
    const fillW = Math.max(24, Math.round((barW * pct) / 100));
    const barG = this.add.graphics();
    barG.fillStyle(0x0b0f17, 1);
    barG.fillRoundedRect(-208, 4, barW, 14, 7);
    barG.fillStyle(0xff7b00, 1);
    barG.fillRoundedRect(-208, 4, fillW, 14, 7);
    m.add(barG);

    // 5. Compact Rescue Row (Undo + Extra Tube + Shuffle)
    const undoBtn = this.add.container(-156, 96);
    const uBg = this.add.graphics();
    uBg.fillStyle(0x3ba55d, 1);
    uBg.fillRoundedRect(-72, -28, 144, 56, 14);
    const uTxt = this.add.text(0, 0, '↩ UNDO', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    undoBtn.add([uBg, uTxt]);
    undoBtn.setSize(144, 56).setInteractive({ useHandCursor: true });
    undoBtn.on('pointerdown', () => {
      this.closeModal();
      this.handleUndo();
    });
    m.add(undoBtn);

    const canExtra = !this.session.state.extra_used;
    const extraBtn = this.add.container(0, 96);
    const eBg = this.add.graphics();
    eBg.fillStyle(canExtra ? 0xf6d365 : 0x4a5568, 1);
    eBg.fillRoundedRect(-72, -28, 144, 56, 14);
    const eTxt = this.add.text(0, 0, canExtra ? '🧪 +TUBE' : '🧪 USED', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: canExtra ? '#3b2606' : '#a0aec0'
    }).setOrigin(0.5);
    extraBtn.add([eBg, eTxt]);
    if (canExtra) {
      extraBtn.setSize(144, 56).setInteractive({ useHandCursor: true });
      extraBtn.on('pointerdown', () => {
        this.closeModal();
        this.handleExtraTube();
      });
    }
    m.add(extraBtn);

    const shuffleRescueBtn = this.add.container(156, 96);
    const sBg = this.add.graphics();
    sBg.fillStyle(0x6d28d9, 1);
    sBg.fillRoundedRect(-72, -28, 144, 56, 14);
    const sTxt = this.add.text(0, 0, '🔀 SHUFFLE', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    shuffleRescueBtn.add([sBg, sTxt]);
    shuffleRescueBtn.setSize(144, 56).setInteractive({ useHandCursor: true });
    shuffleRescueBtn.on('pointerdown', () => {
      this.closeModal();
      this.handleShuffle(true);
    });
    m.add(shuffleRescueBtn);

    // 6. Primary Red Button: TRY AGAIN
    const retryBtn = this.add.container(0, 174);
    const rBg = this.add.graphics();
    rBg.fillStyle(0xe63946, 1);
    rBg.fillRoundedRect(-230, -32, 460, 64, 16);
    const rTxt = this.add.text(0, 0, '↺  TRY AGAIN', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    retryBtn.add([rBg, rTxt]);
    retryBtn.setSize(460, 64).setInteractive({ useHandCursor: true });
    retryBtn.on('pointerdown', () => {
      if (!this.energy.hasLife()) {
        this.showOutOfLivesModal();
      } else {
        this.startLevel(failedLevel, this.dailyDateStr);
      }
    });
    m.add(retryBtn);

    // 7. Bottom 2 Utility Buttons (Home & Settings)
    const botBtns = [
      { x: -52, icon: '🏠', action: () => this.scene.start('HomeScene') },
      { x: 52, icon: '⚙️', action: () => this.showSettingsModal() }
    ];
    botBtns.forEach(bb => {
      const bCont = this.add.container(bb.x, 268);
      const bBg = this.add.graphics();
      bBg.fillStyle(0x232d42, 1);
      bBg.fillRoundedRect(-34, -34, 68, 68, 16);
      bBg.lineStyle(1.5, 0x364463, 1);
      bBg.strokeRoundedRect(-34, -34, 68, 68, 16);
      const bTxt = this.add.text(0, 0, bb.icon, {
        fontSize: '26px',
        color: '#dbe4f0'
      }).setOrigin(0.5);
      bCont.add([bBg, bTxt]);
      bCont.setSize(68, 68).setInteractive({ useHandCursor: true });
      bCont.on('pointerdown', bb.action);
      m.add(bCont);
    });

    this.activeModal = m;
  }

  private showSkinSelectorModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-290, -390, 580, 780, 24);
    bg.lineStyle(3, 0xffd166, 0.8);
    bg.strokeRoundedRect(-290, -390, 580, 780, 24);
    m.add(bg);

    const title = this.add.text(0, -335, '🎨 SELECT SKIN', {
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
    m.add(title);

    const availableThemes = getAvailableThemes();
    availableThemes.forEach((t, idx) => {
      const cy = -215 + idx * 145;
      const isActive = this.meta.activeTheme === t.id;

      const card = this.add.container(0, cy);
      const cardBg = this.add.graphics();
      cardBg.fillStyle(isActive ? 0x1d3557 : 0x222938, 1);
      cardBg.fillRoundedRect(-250, -58, 500, 116, 16);
      cardBg.lineStyle(isActive ? 3 : 1, isActive ? 0x00f5d4 : 0xffffff, isActive ? 1 : 0.25);
      cardBg.strokeRoundedRect(-250, -58, 500, 116, 16);
      card.add(cardBg);

      const labelName = t.id === 'classic_glass' ? 'Classic Casual (Color Balls)' : t.name;
      const nameTxt = this.add.text(-225, -36, labelName, {
        fontSize: '21px',
        fontStyle: 'bold',
        color: '#ffffff'
      });
      card.add(nameTxt);

      const statusTxt = this.add.text(225, -34, isActive ? '✅ ACTIVE' : 'SELECT ➔', {
        fontSize: '16px',
        fontStyle: 'bold',
        color: isActive ? '#00f5d4' : '#ffd166'
      }).setOrigin(1, 0);
      card.add(statusTxt);

      // Preview 5 sample items from this skin
      for (let p = 0; p < 5; p++) {
        const key = t.useImageSkin ? `ball_${t.id}_${p}` : `ball_${t.id}_${p}`;
        const px = -195 + p * 60;
        const sp = this.add.sprite(px, 20, key);
        sp.setDisplaySize(46, 46);
        card.add(sp);
      }

      card.setSize(500, 116).setInteractive({ useHandCursor: true });
      card.on('pointerdown', () => {
        this.meta.activeTheme = t.id;
        this.soundMgr.playSelect();
        this.updateBackground();
        this.renderBoard();
        StorageService.save(this.progression, this.meta, this.settings);
        this.closeModal();
      });

      m.add(card);
    });

    const closeBtn = this.add.text(0, 340, '✕ CLOSE', {
      fontSize: '22px',
      color: '#cccccc'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());
    m.add(closeBtn);

    this.activeModal = m;
  }

  private showSettingsModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(1000);

    // Backdrop & Compact Main Card
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-255, -345, 510, 690, 26);
    bg.lineStyle(2, 0x323e57, 0.9);
    bg.strokeRoundedRect(-255, -345, 510, 690, 26);
    m.add(bg);

    // 1. Overlapping Crimson SETTINGS Banner
    const banner = this.add.container(0, -345);
    const bGraphics = this.add.graphics();
    bGraphics.fillStyle(0x8c0c19, 1);
    bGraphics.fillRoundedRect(-160, -30, 320, 64, 32);
    bGraphics.fillStyle(0xb81424, 1);
    bGraphics.fillRoundedRect(-160, -34, 320, 60, 30);
    bGraphics.lineStyle(2, 0xff758f, 0.5);
    bGraphics.strokeRoundedRect(-160, -34, 320, 60, 30);
    const bTxt = this.add.text(0, -4, '★  SETTINGS  ★', {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    banner.add([bGraphics, bTxt]);
    m.add(banner);

    // Top-right Coral X Close Button
    const xBtn = this.add.container(238, -335);
    const xBg = this.add.graphics();
    xBg.fillStyle(0xff758f, 1);
    xBg.fillCircle(0, 0, 22);
    const xTxt = this.add.text(0, -1, '✕', {
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    xBtn.add([xBg, xTxt]);
    xBtn.setSize(44, 44).setInteractive({ useHandCursor: true });
    xBtn.on('pointerdown', () => this.closeModal());
    m.add(xBtn);

    // 2. Compact Status Row (Coins & Lives)
    const statusPills = this.add.graphics();
    statusPills.fillStyle(0x111722, 1);
    statusPills.fillRoundedRect(-220, -288, 212, 36, 18);
    statusPills.fillRoundedRect(8, -288, 212, 36, 18);
    m.add(statusPills);

    m.add(this.add.text(-114, -270, `🪙  ${this.meta.coins.toLocaleString('en-US')}`, {
      fontFamily: 'sans-serif',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5));
    m.add(this.add.text(114, -270, `⚡ ${this.energy.lives} Lives`, {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#00f5d4'
    }).setOrigin(0.5));

    // 3. Essential 3 Toggles (Sound, Haptics, Ball Symbols)
    const drawToggleSwitch = (g: Phaser.GameObjects.Graphics, on: boolean) => {
      g.clear();
      g.fillStyle(on ? 0x00e5be : 0x2c364a, 1);
      g.fillRoundedRect(-34, -17, 68, 34, 17);
      g.fillStyle(on ? 0xffffff : 0x7b889e, 1);
      g.fillCircle(on ? 17 : -17, 0, 13);
    };

    const toggleItems = [
      {
        y: -202,
        icon: '🔊',
        iconBg: 0x00bbf9,
        title: 'Sound',
        get: () => this.settings.soundEnabled,
        toggle: () => {
          this.settings.soundEnabled = !this.settings.soundEnabled;
          this.soundMgr.enabled = this.settings.soundEnabled;
        }
      },
      {
        y: -126,
        icon: '📳',
        iconBg: 0x3b4459,
        title: 'Haptics',
        get: () => this.settings.hapticsEnabled,
        toggle: () => {
          this.settings.hapticsEnabled = !this.settings.hapticsEnabled;
        }
      },
      {
        y: -50,
        icon: '🔣',
        iconBg: 0xf6d365,
        title: 'Ball Symbols',
        get: () => this.settings.colorBlindSymbols,
        toggle: () => {
          this.settings.colorBlindSymbols = !this.settings.colorBlindSymbols;
          this.settings.userToggledSymbols = true;
          this.renderBoard();
        }
      }
    ];

    toggleItems.forEach(item => {
      const row = this.add.container(0, item.y);
      const rBg = this.add.graphics();
      rBg.fillStyle(0x131926, 1);
      rBg.fillRoundedRect(-220, -32, 440, 64, 14);
      rBg.lineStyle(1, 0x263147, 1);
      rBg.strokeRoundedRect(-220, -32, 440, 64, 14);
      rBg.fillStyle(item.iconBg, 0.9);
      rBg.fillRoundedRect(-204, -20, 40, 40, 10);
      row.add(rBg);

      const ic = this.add.text(-184, 0, item.icon, { fontSize: '19px' }).setOrigin(0.5);
      const tLbl = this.add.text(-148, 0, item.title, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff'
      }).setOrigin(0, 0.5);

      const swG = this.add.graphics();
      swG.setPosition(168, 0);
      drawToggleSwitch(swG, item.get());

      row.add([ic, tLbl, swG]);
      row.setSize(440, 64).setInteractive({ useHandCursor: true });
      row.on('pointerdown', () => {
        item.toggle();
        drawToggleSwitch(swG, item.get());
        this.soundMgr.playSelect();
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
      });
      m.add(row);
    });

    // 3b. Style Switcher Row (Classic vs Event/Seasonal)
    const styleRow = this.add.container(0, 32);
    const stBg = this.add.graphics();
    stBg.fillStyle(0x131926, 1);
    stBg.fillRoundedRect(-220, -36, 440, 72, 14);
    stBg.lineStyle(1, 0x263147, 1);
    stBg.strokeRoundedRect(-220, -36, 440, 72, 14);
    stBg.fillStyle(0xe63946, 0.9);
    stBg.fillRoundedRect(-204, -20, 40, 40, 10);
    styleRow.add(stBg);
    styleRow.add(this.add.text(-184, 0, '🎨', { fontSize: '19px' }).setOrigin(0.5));
    styleRow.add(this.add.text(-148, 0, 'Theme', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0, 0.5));

    const classicPill = this.add.container(52, 0);
    const cpBg = this.add.graphics();
    const cpTxt = this.add.text(0, 0, '🐾 Classic', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    classicPill.add([cpBg, cpTxt]);
    classicPill.setSize(114, 40).setInteractive({ useHandCursor: true });

    const eventPill = this.add.container(166, 0);
    const epBg = this.add.graphics();
    const epTxt = this.add.text(0, 0, '🎄 Event', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    eventPill.add([epBg, epTxt]);
    eventPill.setSize(102, 40).setInteractive({ useHandCursor: true });

    const refreshStylePills = () => {
      const isEvent = this.meta.getTheme().id === 'christmas';
      cpBg.clear();
      cpBg.fillStyle(!isEvent ? 0x00e5be : 0x243047, 1);
      cpBg.fillRoundedRect(-57, -20, 114, 40, 12);
      cpTxt.setColor(!isEvent ? '#062620' : '#a3b3c9');

      epBg.clear();
      epBg.fillStyle(isEvent ? 0xf6d365 : 0x243047, 1);
      epBg.fillRoundedRect(-51, -20, 102, 40, 12);
      epTxt.setColor(isEvent ? '#3b2606' : '#a3b3c9');
    };
    refreshStylePills();

    const applyThemeChoice = (themeId: 'classic_glass' | 'christmas') => {
      if (!this.meta.unlockedThemes.includes(themeId)) {
        this.meta.unlockedThemes.push(themeId);
      }
      this.meta.activeTheme = themeId;
      this.soundMgr.playSelect();
      this.updateBackground();
      this.renderBoard();
      refreshStylePills();
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
    };

    classicPill.on('pointerdown', () => applyThemeChoice('classic_glass'));
    eventPill.on('pointerdown', () => applyThemeChoice('christmas'));
    styleRow.add([classicPill, eventPill]);
    m.add(styleRow);

    // 4. Two Clean Navigation Buttons (Home & Level Map)
    const navBtns = [
      { x: -112, icon: '🏠  Home', color: 0x0077b6, action: () => this.scene.start('HomeScene') },
      { x: 112, icon: '🗺️  Level Map', color: 0x264653, action: () => this.scene.start('MapScene') }
    ];
    navBtns.forEach(nb => {
      const nCont = this.add.container(nb.x, 120);
      const nBg = this.add.graphics();
      nBg.fillStyle(nb.color, 1);
      nBg.fillRoundedRect(-104, -28, 208, 56, 14);
      nBg.lineStyle(1.5, 0x3b4d6e, 1);
      nBg.strokeRoundedRect(-104, -28, 208, 56, 14);
      const nTxt = this.add.text(0, 0, nb.icon, {
        fontFamily: 'sans-serif',
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#ffffff'
      }).setOrigin(0.5);
      nCont.add([nBg, nTxt]);
      nCont.setSize(208, 56).setInteractive({ useHandCursor: true });
      nCont.on('pointerdown', () => {
        this.soundMgr.playSelect();
        nb.action();
      });
      m.add(nCont);
    });

    // 5. Green SAVE & CONTINUE Button
    const saveBtn = this.add.container(0, 208);
    const saveBg = this.add.graphics();
    saveBg.fillStyle(0x3ba55d, 1);
    saveBg.fillRoundedRect(-220, -30, 440, 60, 16);
    const saveTxt = this.add.text(0, 0, '✓  SAVE & CONTINUE', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    saveBtn.add([saveBg, saveTxt]);
    saveBtn.setSize(440, 60).setInteractive({ useHandCursor: true });
    saveBtn.on('pointerdown', () => {
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.soundMgr.playSelect();
      this.closeModal();
    });
    m.add(saveBtn);

    // 6. Subtle Reset Link at bottom
    const resetTxt = this.add.text(0, 250, '⚠️ Reset all save data', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      color: '#e63946'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    resetTxt.on('pointerdown', () => {
      StorageService.reset();
      this.progression = new ProgressionState(1, 1);
      this.meta = new MetaState();
      this.energy = new EnergyState(MAX_LIVES, Date.now());
      this.startLevel(1);
    });
    m.add(resetTxt);

    this.activeModal = m;
  }

  private showDebugModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2).setDepth(1000);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.85);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x111620, 0.98);
    bg.fillRoundedRect(-280, -390, 560, 780, 24);
    bg.lineStyle(2, 0x00bbf9, 0.8);
    bg.strokeRoundedRect(-280, -390, 560, 780, 24);
    m.add(bg);

    const title = this.add.text(0, -340, '🛠️ ADMIN & DEBUG TOOLS', {
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#00bbf9'
    }).setOrigin(0.5);
    m.add(title);

    // Prominent Admin Level Checker button
    const adminBtn = this.add.container(0, -275);
    const adminBg = this.add.graphics();
    adminBg.fillStyle(0x0d9488, 1);
    adminBg.fillRoundedRect(-230, -28, 460, 56, 14);
    adminBg.lineStyle(2, 0x2dd4bf, 0.9);
    adminBg.strokeRoundedRect(-230, -28, 460, 56, 14);
    const adminTxt = this.add.text(0, 0, '🔍  ADMIN: KIỂM TRA MÀN LỖI & QUÉT LEVEL', {
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    adminBtn.add([adminBg, adminTxt]);
    adminBtn.setSize(460, 56).setInteractive({ useHandCursor: true });
    adminBtn.on('pointerdown', () => this.showAdminLevelCheckerModal());
    m.add(adminBtn);

    // Quick Level Jump Bar (-10, -1, Lv X, +1, +10, Go To)
    const curLv = this.progression.current_level;
    const jumpLabel = this.add.text(0, -210, `⚡ Nhảy nhanh Level (Hiện tại: Lv ${curLv} · Tier ${this.progression.tier})`, {
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#94a3b8'
    }).setOrigin(0.5);
    m.add(jumpLabel);

    const jumpSteps = [
      { x: -200, label: '-10', lv: Math.max(1, curLv - 10) },
      { x: -120, label: '-1', lv: Math.max(1, curLv - 1) },
      { x: -40, label: '+1', lv: curLv + 1 },
      { x: 40, label: '+10', lv: curLv + 10 }
    ];
    jumpSteps.forEach(js => {
      const btn = this.add.container(js.x, -165);
      const bBg = this.add.graphics();
      bBg.fillStyle(0x1e293b, 1);
      bBg.fillRoundedRect(-32, -20, 64, 40, 10);
      bBg.lineStyle(1.5, 0x475569, 1);
      bBg.strokeRoundedRect(-32, -20, 64, 40, 10);
      const bTxt = this.add.text(0, 0, js.label, {
        fontSize: '17px',
        fontStyle: 'bold',
        color: '#e2e8f0'
      }).setOrigin(0.5);
      btn.add([bBg, bTxt]);
      btn.setSize(64, 40).setInteractive({ useHandCursor: true });
      btn.on('pointerdown', () => this.startLevel(js.lv));
      m.add(btn);
    });

    const gotoBtn = this.add.container(155, -165);
    const gotoBg = this.add.graphics();
    gotoBg.fillStyle(0x0284c7, 1);
    gotoBg.fillRoundedRect(-72, -20, 144, 40, 10);
    const gotoTxt = this.add.text(0, 0, '🔢 Nhập Lv...', {
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    gotoBtn.add([gotoBg, gotoTxt]);
    gotoBtn.setSize(144, 40).setInteractive({ useHandCursor: true });
    gotoBtn.on('pointerdown', () => {
      const raw = typeof window !== 'undefined'
        ? window.prompt('Nhập số Level muốn kiểm tra (vd: 179, 282, 476):', String(curLv))
        : null;
      if (!raw) return;
      const parsed = parseInt(raw.trim(), 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        this.startLevel(parsed);
      }
    });
    m.add(gotoBtn);

    // Tier cycle button
    const tierBtn = this.add.text(0, -110, `🎚️ Đổi Tier hiện tại: Tier ${this.progression.tier} (Bấm để đổi 1..5)`, {
      fontSize: '17px',
      color: '#38bdf8'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    tierBtn.on('pointerdown', () => {
      this.progression.tier = (this.progression.tier % 5) + 1;
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.startLevel(this.progression.current_level);
    });
    m.add(tierBtn);

    const winNowBtn = this.add.text(0, -55, '⚡ WIN NOW (PREVIEW VICTORY)', {
      fontSize: '19px',
      color: '#00f5d4'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    winNowBtn.on('pointerdown', () => {
      this.closeModal();
      this.showWinModal();
    });

    const failNowBtn = this.add.text(0, -10, '💔 FAIL NOW (PREVIEW LEVEL FAILED)', {
      fontSize: '19px',
      color: '#ff5400'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    failNowBtn.on('pointerdown', () => {
      this.closeModal();
      this.showDeadlockModal('no_moves');
    });

    const outOfLivesBtn = this.add.text(0, 35, '⚡ TEST 0 LIVES (COUNTDOWN)', {
      fontSize: '18px',
      color: '#ffd166'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    outOfLivesBtn.on('pointerdown', () => {
      this.energy.lives = 0;
      this.energy.lastRegenAt = Date.now();
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.closeModal();
      this.showOutOfLivesModal();
    });

    const l1Btn = this.add.text(0, 90, 'Level 1 (Basic Tutorial)', { fontSize: '18px', color: '#ffffff' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    l1Btn.on('pointerdown', () => this.startLevel(1));

    const l6Btn = this.add.text(0, 135, 'Level 6 (Unlock Mystery Ball ?)', { fontSize: '18px', color: '#ffea00' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    l6Btn.on('pointerdown', () => this.startLevel(6));

    const l11Btn = this.add.text(0, 180, 'Level 11 (Unlock Locked Tube 🔒)', { fontSize: '18px', color: '#ff9e00' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    l11Btn.on('pointerdown', () => this.startLevel(11));

    const l15Btn = this.add.text(0, 225, 'Level 15 (HARD Milestone)', { fontSize: '18px', color: '#ff0055' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    l15Btn.on('pointerdown', () => this.startLevel(15));

    const closeBtn = this.add.text(0, 325, '✕ CLOSE', { fontSize: '22px', color: '#94a3b8' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());

    m.add([winNowBtn, failNowBtn, outOfLivesBtn, l1Btn, l6Btn, l11Btn, l15Btn, closeBtn]);
    this.activeModal = m;
  }

  private showAdminLevelCheckerModal(scanSummary?: LevelAuditSummary) {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2).setDepth(1000);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.88);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x0f172a, 0.98);
    bg.fillRoundedRect(-310, -470, 620, 940, 24);
    bg.lineStyle(2, 0x2dd4bf, 0.85);
    bg.strokeRoundedRect(-310, -470, 620, 940, 24);
    m.add(bg);

    m.add(this.add.text(0, -425, '🔍 ADMIN: KIỂM TRA MÀN LỖI', {
      fontSize: '25px',
      fontStyle: 'bold',
      color: '#2dd4bf'
    }).setOrigin(0.5));

    // 1. Current Level Diagnostics
    const lv = this.session.level;
    const curLvNum = this.progression.current_level;
    const valErrs = lv.validate();
    const invErr = lv.checkInvariant();
    const sol = Solver.solveState(this.session.state, lv, 12000);
    const lockCount = lv.initial_locks.filter(l => l !== null).length;
    const mysteryCount = lv.initial_balls.reduce((acc, col) => acc + col.filter(b => isHidden(b)).length, 0);

    const diagBox = this.add.graphics();
    diagBox.fillStyle(0x1e293b, 0.95);
    diagBox.fillRoundedRect(-275, -380, 550, 180, 16);
    diagBox.lineStyle(1.5, valErrs.length === 0 && invErr === '' ? 0x10b981 : 0xef4444, 0.8);
    diagBox.strokeRoundedRect(-275, -380, 550, 180, 16);
    m.add(diagBox);

    const statusLine = valErrs.length > 0
      ? `❌ Lỗi validate: ${valErrs.join(', ')}`
      : invErr !== ''
        ? `❌ Lỗi invariant: ${invErr}`
        : sol.solved
          ? `✅ HỢP LỆ & CÓ ĐÁP ÁN (${sol.moves.length} bước, ${sol.nodes} nodes)`
          : `⚠️ Hợp lệ nhưng DFS chưa tìm thấy trong ${sol.nodes} nodes`;

    const diagText = [
      `Màn hiện tại: Lv ${curLvNum} (${this.isDailyMode ? 'DAILY' : this.progression.getBadge()}) · Tier ${this.progression.tier}`,
      `Ống: ${lv.board_count} | Sức chứa: ${lv.capacity} | Mục tiêu: ${lv.total_targets} | Khóa: ${lockCount} | Ẩn (?): ${mysteryCount}`,
      statusLine
    ].join('\n');

    m.add(this.add.text(-255, -365, diagText, {
      fontSize: '15px',
      color: '#e2e8f0',
      lineSpacing: 8,
      wordWrap: { width: 510 }
    }));

    // Copy Spec & Auto-Solve buttons inside diagBox
    const copyBtn = this.add.container(-135, -230);
    const copyBg = this.add.graphics();
    copyBg.fillStyle(0x334155, 1);
    copyBg.fillRoundedRect(-115, -18, 230, 36, 10);
    const copyTxt = this.add.text(0, 0, '📋 Copy Level Spec', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#f8fafc'
    }).setOrigin(0.5);
    copyBtn.add([copyBg, copyTxt]);
    copyBtn.setSize(230, 36).setInteractive({ useHandCursor: true });
    copyBtn.on('pointerdown', () => {
      const specStr = lv.toStringSpec();
      console.log(`[Admin Spec Lv ${curLvNum}]:`, specStr);
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(specStr).catch(() => {});
      }
      copyTxt.setText('✅ Đã copy (xem Console)');
    });
    m.add(copyBtn);

    const autoBtn = this.add.container(135, -230);
    const autoBg = this.add.graphics();
    autoBg.fillStyle(sol.solved && sol.moves.length > 0 ? 0x059669 : 0x475569, 1);
    autoBg.fillRoundedRect(-115, -18, 230, 36, 10);
    const autoTxt = this.add.text(0, 0, sol.solved ? `🤖 Tự giải (${sol.moves.length} bước)` : '🤖 Không tự giải được', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    autoBtn.add([autoBg, autoTxt]);
    if (sol.solved && sol.moves.length > 0) {
      autoBtn.setSize(230, 36).setInteractive({ useHandCursor: true });
      autoBtn.on('pointerdown', () => {
        this.closeModal();
        this.deselectSegment();
        this.autoFinishQueue = [...sol.moves];
        this.isAutoFinishing = true;
        const first = this.autoFinishQueue.shift()!;
        const res = this.session.tryMove(first.src, first.j, first.dst);
        if (res.ok) {
          this.updateHUD();
          this.animateMove(first.src, first.j, first.dst, res.events);
        } else {
          this.autoFinishQueue = [];
          this.isAutoFinishing = false;
        }
      });
    }
    m.add(autoBtn);

    // 2. Batch Level Scanner
    m.add(this.add.text(0, -165, '🧪 QUÉT HÀNG LOẠT TÌM MÀN LỖI (Qua 5 Tier)', {
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#38bdf8'
    }).setOrigin(0.5));

    const scanPresets = [
      { x: -195, label: 'Quét 1..100', from: 1, to: 100 },
      { x: -65, label: 'Quét 101..300', from: 101, to: 300 },
      { x: 65, label: 'Quét 1..500', from: 1, to: 500 },
      { x: 195, label: 'Tùy chọn...', from: 0, to: 0 }
    ];
    scanPresets.forEach(sp => {
      const sBtn = this.add.container(sp.x, -120);
      const sBg = this.add.graphics();
      sBg.fillStyle(0x1d4ed8, 1);
      sBg.fillRoundedRect(-60, -20, 120, 40, 10);
      const sTxt = this.add.text(0, 0, sp.label, {
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffffff'
      }).setOrigin(0.5);
      sBtn.add([sBg, sTxt]);
      sBtn.setSize(120, 40).setInteractive({ useHandCursor: true });
      sBtn.on('pointerdown', () => {
        let fromLv = sp.from;
        let toLv = sp.to;
        if (fromLv === 0) {
          const raw = typeof window !== 'undefined'
            ? window.prompt('Nhập khoảng level (vd: 1-200 hoặc 179):', '1-200')
            : null;
          if (!raw) return;
          const parts = raw.split('-').map(v => parseInt(v.trim(), 10));
          fromLv = parts[0] || 1;
          toLv = parts[1] || fromLv;
        }
        const summary = auditLevelRange(fromLv, toLv, [1, 2, 3, 4, 5], 100);
        this.showAdminLevelCheckerModal(summary);
      });
      m.add(sBtn);
    });

    // 3. Scan Results Box
    const resBox = this.add.graphics();
    resBox.fillStyle(0x1e293b, 0.9);
    resBox.fillRoundedRect(-275, -75, 550, 430, 16);
    resBox.lineStyle(1.5, 0x334155, 1);
    resBox.strokeRoundedRect(-275, -75, 550, 430, 16);
    m.add(resBox);

    if (!scanSummary) {
      m.add(this.add.text(0, 120, 'Chọn khoảng Level ở trên để quét.\nHệ thống sẽ kiểm tra generator, validate(),\ninvariant và verifyWitness() qua các tier.', {
        fontSize: '17px',
        color: '#94a3b8',
        align: 'center',
        lineSpacing: 8
      }).setOrigin(0.5));
    } else {
      const errCount = scanSummary.failures.length;
      const summaryHeader = errCount === 0
        ? `✅ Lv ${scanSummary.fromLevel}..${scanSummary.toLevel}: Đã quét ${scanSummary.totalChecked} tổ hợp — 0 LỖI!`
        : `❌ Lv ${scanSummary.fromLevel}..${scanSummary.toLevel}: Phát hiện ${errCount}/${scanSummary.totalChecked} tổ hợp lỗi!`;
      m.add(this.add.text(0, -45, summaryHeader, {
        fontSize: '16px',
        fontStyle: 'bold',
        color: errCount === 0 ? '#10b981' : '#f87171',
        wordWrap: { width: 510 },
        align: 'center'
      }).setOrigin(0.5));

      if (errCount === 0) {
        m.add(this.add.text(0, 120, 'Tất cả các màn trong khoảng đã quét\nđều sinh hợp lệ và có đáp án giải được.', {
          fontSize: '17px',
          color: '#cbd5e1',
          align: 'center',
          lineSpacing: 8
        }).setOrigin(0.5));
      } else {
        const shown = scanSummary.failures.slice(0, 7);
        shown.forEach((fail, idx) => {
          const yPos = 10 + idx * 46;
          m.add(this.add.text(-250, yPos, `Lv ${fail.levelNum} (T${fail.tier}): ${fail.error}`, {
            fontSize: '14px',
            color: '#fca5a5'
          }).setOrigin(0, 0.5));

          const jumpFailBtn = this.add.container(205, yPos);
          const jfBg = this.add.graphics();
          jfBg.fillStyle(0xdc2626, 1);
          jfBg.fillRoundedRect(-48, -16, 96, 32, 8);
          const jfTxt = this.add.text(0, 0, 'Test ngay', {
            fontSize: '13px',
            fontStyle: 'bold',
            color: '#ffffff'
          }).setOrigin(0.5);
          jumpFailBtn.add([jfBg, jfTxt]);
          jumpFailBtn.setSize(96, 32).setInteractive({ useHandCursor: true });
          jumpFailBtn.on('pointerdown', () => {
            this.progression.tier = fail.tier;
            this.startLevel(fail.levelNum);
          });
          m.add(jumpFailBtn);
        });
        if (errCount > shown.length) {
          m.add(this.add.text(0, 335, `... và ${errCount - shown.length} lỗi khác (xem Console)`, {
            fontSize: '13px',
            color: '#94a3b8'
          }).setOrigin(0.5));
          console.warn('[Admin Level Scan Failures]', scanSummary.failures);
        }
      }
    }

    const backBtn = this.add.text(-100, 415, '⬅ Quay lại Debug', {
      fontSize: '20px',
      color: '#38bdf8'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    backBtn.on('pointerdown', () => this.showDebugModal());

    const closeBtn = this.add.text(110, 415, '✕ ĐÓNG', {
      fontSize: '20px',
      color: '#94a3b8'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => this.closeModal());

    m.add([backBtn, closeBtn]);
    this.activeModal = m;
  }

  private showOutOfLivesModal() {
    this.closeModal();
    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(1000);

    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.85);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-260, -300, 520, 600, 26);
    bg.lineStyle(2.5, 0xff5400, 0.9);
    bg.strokeRoundedRect(-260, -300, 520, 600, 26);
    m.add(bg);

    m.add(this.add.text(0, -240, '⚡ OUT OF LIVES!', {
      fontFamily: 'sans-serif',
      fontSize: '32px',
      fontStyle: 'bold',
      color: '#ff5400'
    }).setOrigin(0.5));

    m.add(this.add.text(0, -175, `Max ${MAX_LIVES} lives · +1 life every ${REGEN_MINUTES} min`, {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      color: '#a8dadc'
    }).setOrigin(0.5));

    const timerTxt = this.add.text(0, -110, `⏱️ Next life in: ${this.energy.formatCountdown()}`, {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
    m.add(timerTxt);

    this.livesCountdownTimer = this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        if (this.energy.hasLife()) {
          this.closeModal();
          this.startLevel(this.progression.current_level, this.dailyDateStr);
          return;
        }
        timerTxt.setText(`⏱️ Next life in: ${this.energy.formatCountdown()}`);
      }
    });

    // Watch Ad (+1 Life)
    const adBtn = this.add.container(0, -10);
    const adBg = this.add.graphics();
    adBg.fillStyle(0x3ba55d, 1);
    adBg.fillRoundedRect(-210, -32, 420, 64, 16);
    adBtn.add([adBg, this.add.text(0, 0, '▶  WATCH AD (+1 LIFE)', {
      fontFamily: 'sans-serif',
      fontSize: '19px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5)]);
    adBtn.setSize(420, 64).setInteractive({ useHandCursor: true });
    adBtn.on('pointerdown', () => {
      this.energy.addLives(1);
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.soundMgr.playCollect();
      this.closeModal();
      this.startLevel(this.progression.current_level, this.dailyDateStr);
    });
    m.add(adBtn);

    // Refill 5 Lives (100 Coins)
    const canBuy = this.meta.coins >= 100;
    const coinBtn = this.add.container(0, 74);
    const cBg = this.add.graphics();
    cBg.fillStyle(canBuy ? 0xf6d365 : 0x4a5568, 1);
    cBg.fillRoundedRect(-210, -32, 420, 64, 16);
    coinBtn.add([cBg, this.add.text(0, 0, '🪙  REFILL 5 LIVES (100 COINS)', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: canBuy ? '#3b2606' : '#a0aec0'
    }).setOrigin(0.5)]);
    if (canBuy) {
      coinBtn.setSize(420, 64).setInteractive({ useHandCursor: true });
      coinBtn.on('pointerdown', () => {
        this.meta.coins -= 100;
        this.energy.addLives(MAX_LIVES);
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playCollect();
        this.closeModal();
        this.startLevel(this.progression.current_level, this.dailyDateStr);
      });
    }
    m.add(coinBtn);

    // Home Button
    const homeBtn = this.add.text(0, 190, '🏠 BACK TO HOME', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#dbe4f0'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    homeBtn.on('pointerdown', () => this.scene.start('HomeScene'));
    m.add(homeBtn);

    this.activeModal = m;
  }

  private closeModal() {
    if (this.livesCountdownTimer) {
      this.livesCountdownTimer.destroy();
      this.livesCountdownTimer = undefined;
    }
    if (this.modalMascot) {
      this.modalMascot.destroy();
      this.modalMascot = undefined;
    }
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
  }
}
