import Phaser from 'phaser';
import { Level, EngineCore, GameEvent, MoveStep, isHidden, trueColor } from '../core/engine';
import { GameSession } from '../core/session';
import { Generator } from '../core/generator';
import { Solver } from '../core/solver';
import { LevelAuditSummary } from '../core/level_auditor';
import { RNG } from '../core/rng';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState } from '../core/meta';
import { SoundManager } from '../audio/sound';
import { COZY_PALETTE, isLightHex } from '../config/ui_colors';
import { EnergyState, MAX_LIVES } from '../core/energy';
import { DailyQuestState } from '../core/quests';
import { AnalyticsService } from '../core/analytics';
import { MoveTraceLogger } from '../core/research';
import { isDebugEnabled, isDebugUrl, setDebugEnabled } from '../core/debug';
import { openGlobalDebugModal, refreshGlobalDebugFab } from '../core/debug_hub';
import { drawTubeSkinByStyle } from './tube_skins';
import { CapybaraMascot } from '../rigby/capybara_mascot';
import { getScreenLayout } from './layout';
import { didLevelUpStreakFlame, getStreakRescueCost } from '../core/streak';
import { addCozyIcon, createCozyButton, drawVectorStar } from '../ui/cozy_kit';
import {
  openCozyConfirmModal,
  openCozyHowToPlayModal,
  openCozyOutOfLivesModal,
  openCozySettingsModal
} from '../ui/modals_shared';
import {
  openAdminLevelCheckerModal,
  openDeadlockModal,
  openGetBoosterModal,
  openInSceneDebugModal,
  openVictoryModal
} from '../ui/game_modals';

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
  lockBadge?: Phaser.GameObjects.Container;
  ballSprites: Phaser.GameObjects.Sprite[];
}

interface BoosterButtonRef {
  kind: 'undo' | 'hint' | 'tube' | 'shuffle';
  container: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Graphics;
  badgeText: Phaser.GameObjects.Text;
  redraw: (armed: boolean) => void;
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
  private diffBadgeBg!: Phaser.GameObjects.Graphics;
  private diffBadgeTxt!: Phaser.GameObjects.Text;
  private progressBarFill!: Phaser.GameObjects.Graphics;
  private progressText!: Phaser.GameObjects.Text;
  private undoBtnText!: Phaser.GameObjects.Text;
  private hintBtnText!: Phaser.GameObjects.Text;
  private extraTubeBtnText!: Phaser.GameObjects.Text;
  private shuffleBtnText!: Phaser.GameObjects.Text;
  private boosterRefs: BoosterButtonRef[] = [];

  private pendingBooster: 'hint' | 'tube' | 'shuffle' | 'retry' | null = null;
  private pendingBoosterTimer?: Phaser.Time.TimerEvent;
  private boosterToast?: Phaser.GameObjects.Container;
  private hintVisual?: Phaser.GameObjects.Container;
  private hintVisualTimer?: Phaser.Time.TimerEvent;
  private fpsOverlayEnabled: boolean = false;
  private fpsOverlayContainer?: Phaser.GameObjects.Container;
  private fpsOverlayText?: Phaser.GameObjects.Text;
  private fpsSamples: number[] = [];
  private deltaSamples: number[] = [];
  private fpsLastUpdateAt: number = 0;
  private debugHudBtn?: Phaser.GameObjects.Container;
  private debugTapCount: number = 0;
  private debugTapResetAt: number = 0;
  private autoFinishBtn?: Phaser.GameObjects.Container;
  private autoFinishQueue: MoveStep[] = [];
  private isAutoFinishing: boolean = false;
  private modalMascot?: CapybaraMascot;

  private activeModal: Phaser.GameObjects.Container | null = null;
  private isAnimating: boolean = false;

  // Seasonal Decor
  private seasonalDecor: Phaser.GameObjects.Container | null = null;
  private snowEmitter: Phaser.GameObjects.Particles.ParticleEmitter | null = null;

  constructor() {
    super('GameScene');
  }

  create(launchData?: { level?: number; dailyDate?: string; openDebug?: boolean }) {
    if (isDebugUrl()) {
      setDebugEnabled(true);
    }
    const data = StorageService.load();
    this.progression = data.progression;
    this.meta = data.meta;
    this.settings = data.settings;
    this.energy = data.energy;
    this.quests = data.quests;
    this.soundMgr = new SoundManager(this.settings.soundEnabled, this.settings.musicEnabled !== false);
    this.soundMgr.startBGM(this.meta.getTheme().id === 'christmas' ? 'winter' : 'play');
    this.input.once('pointerdown', () => this.soundMgr.unlock());

    this.events.once('shutdown', () => {
      this.soundMgr.stopBGM();
      this.closeModal();
      this.clearBoosterConfirm();
      this.clearHintVisual();
      this.destroyFpsOverlay();
    });

    this.updateBackground();
    this.buildHUD();
    this.setupDragListeners();

    const startLv = launchData?.level ?? this.progression.current_level;
    const dailyDate = launchData?.dailyDate ?? '';
    this.startLevel(startLv, dailyDate, true);
    if (launchData?.openDebug && isDebugEnabled()) {
      this.showDebugModal('level');
    }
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
    if (isHidden(ballVal)) {
      const customMyst = `ball_${theme.id}_mystery`;
      return this.textures.exists(customMyst) ? customMyst : 'ball_mystery';
    }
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

    const tube = this.tubes[src];
    const cols = this.session.state.cols[src];
    const stackLen = Math.max(1, cols.length - j);
    this.soundMgr.playSelect(stackLen);
    this.soundMgr.playWhoosh();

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

    const now = performance.now();
    if (now - this.lastTrailAt > 42 && this.dragGhosts.length > 0) {
      this.lastTrailAt = now;
      const dot = this.add
        .sprite(px + Phaser.Math.Between(-8, 8), py + Phaser.Math.Between(-8, 8), 'particle_star')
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
      const legalBefore = this.session.legalMoves().length;
      const moveCount = Math.max(1, this.session.state.cols[src].length - j);
      const res = this.session.tryMove(src, j, dst);
      if (res.ok) {
        MoveTraceLogger.recordMove(src, dst, moveCount, legalBefore);
        this.selectedSrc = -1;
        this.selectedJ = -1;
        this.liftedSprites = [];
        this.soundMgr.playLand(moveCount);
        this.soundMgr.playBounce();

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
            const sp = this.add
              .sprite(dstTube.x, dstTube.y - dstTube.height / 2 + 8, 'particle_star')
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
    this.soundMgr.setBGMMode(theme.id === 'christmas' ? 'winter' : 'play');

    if (this.hudBarBg) {
      const { safeTop } = getScreenLayout(this);
      const isLight = isLightHex(theme.bg);
      this.hudBarBg.clear();
      if (isLight) {
        this.hudBarBg.fillStyle(COZY_PALETTE.shadow, 0.14);
        this.hudBarBg.fillRoundedRect(14, 19 + safeTop, 692, 74, 24);
      }
      this.hudBarBg.fillStyle(theme.hudBg, isLight ? 0.98 : 0.8);
      this.hudBarBg.fillRoundedRect(14, 14 + safeTop, 692, 74, 24);
      this.hudBarBg.lineStyle(2.5, isLight ? COZY_PALETTE.outline : theme.accent, isLight ? 0.85 : 0.45);
      this.hudBarBg.strokeRoundedRect(14, 14 + safeTop, 692, 74, 24);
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
      const decor = this.add.container(0, 0).setDepth(-3);
      const bgG = this.add.graphics();
      const h = this.scale.height || 1280;

      // Soft misty bamboo stalks on left & right margins
      const stalks = [
        { x: 30, w: 20, a: 0.16 },
        { x: 68, w: 12, a: 0.1 },
        { x: 654, w: 14, a: 0.11 },
        { x: 690, w: 22, a: 0.17 }
      ];
      stalks.forEach(s => {
        bgG.fillStyle(0x74b887, s.a);
        bgG.fillRoundedRect(s.x - s.w / 2, 110, s.w, h - 100, 6);
        bgG.lineStyle(2, 0xb7e4c7, s.a * 1.2);
        for (let ny = 200; ny < h - 60; ny += 155) {
          bgG.lineBetween(s.x - s.w / 2 - 2, ny, s.x + s.w / 2 + 2, ny);
        }
      });

      // Soft warm sage-cream hills at bottom
      bgG.fillStyle(0x9ac896, 0.28);
      bgG.fillEllipse(190, h - 25, 580, 220);
      bgG.fillStyle(0xb7d9b0, 0.34);
      bgG.fillEllipse(545, h - 10, 580, 200);

      // Warm sunlit pollen specks
      [
        { x: 108, y: 230, r: 3.5 },
        { x: 616, y: 270, r: 3 },
        { x: 95, y: h - 240, r: 4 },
        { x: 635, y: h - 260, r: 3.2 }
      ].forEach(pt => {
        bgG.fillStyle(0xfffdf8, 0.55);
        bgG.fillCircle(pt.x, pt.y, pt.r);
      });

      decor.add(bgG);
      this.seasonalDecor = decor;
      return;
    }

    if (themeId !== 'christmas') return;

    const h = this.scale.height || 1280;
    this.snowEmitter = this.add.particles(0, -20, 'snow_flake', {
      x: { min: 0, max: 720 },
      speedY: { min: 48, max: 135 },
      speedX: { min: -28, max: 22 },
      scale: { min: 0.22, max: 0.78 },
      alpha: { start: 0.9, end: 0.25 },
      lifespan: 14000,
      frequency: 85,
      quantity: 1
    });
    this.snowEmitter.setDepth(-5);
    this.snowEmitter.fastForward(10000);

    const decor = this.add.container(0, 0).setDepth(-3);
    const landscape = this.add.graphics();

    // Upper-left warm golden crescent moon (cutout matches #ebe4d8 parchment sky!)
    landscape.fillStyle(0xf6c445, 0.36);
    landscape.fillCircle(58, 178, 22);
    landscape.fillStyle(0xebe4d8, 1);
    landscape.fillCircle(67, 172, 18);
    landscape.fillStyle(0xf6c445, 0.55);
    landscape.fillCircle(104, 158, 2.5);
    landscape.fillCircle(122, 186, 2.0);
    landscape.fillCircle(28, 206, 2.2);

    // Upper-right snow ledge
    landscape.fillStyle(0xffffff, 0.55);
    landscape.fillEllipse(650, 212, 130, 22);

    // Layered rolling cozy snow hills at bottom
    landscape.fillStyle(0xcbe2d4, 0.55);
    landscape.fillEllipse(520, h - 42, 620, 230);
    landscape.fillStyle(0xeaf4f4, 0.65);
    landscape.fillEllipse(170, h - 45, 560, 215);
    landscape.fillStyle(0xffffff, 0.75);
    landscape.fillEllipse(130, h - 10, 480, 190);
    landscape.fillEllipse(580, h, 460, 165);
    decor.add(landscape);

    const distantTree = this.createChibiTree(620, 178, 0.46);
    distantTree.setAlpha(0.9);
    decor.add(distantTree);

    const snowman = this.createChibiSnowman(678, 194, 0.7);
    snowman.setAngle(-4);
    decor.add(snowman);

    const heroTree = this.createChibiTree(76, h - 160, 1.0);
    heroTree.setAngle(-2);
    decor.add(heroTree);

    const gift = this.add.graphics();
    gift.fillStyle(0xe63946, 1);
    gift.fillRoundedRect(22, h - 130, 24, 20, 4);
    gift.lineStyle(2, COZY_PALETTE.outline, 0.9);
    gift.strokeRoundedRect(22, h - 130, 24, 20, 4);
    gift.fillStyle(0xffd166, 1);
    gift.fillRect(31, h - 130, 5, 20);
    gift.fillRect(22, h - 122, 24, 4);
    decor.add(gift);

    const rightTree = this.createChibiTree(648, h - 138, 0.75);
    rightTree.setAngle(3);
    decor.add(rightTree);

    this.seasonalDecor = decor;
  }

  private createChibiSnowman(x: number, y: number, scale: number): Phaser.GameObjects.Container {
    const sm = this.add.container(x, y).setScale(scale);
    const g = this.add.graphics();

    g.fillStyle(0xf8fcff, 1);
    g.fillCircle(0, 18, 22);
    g.lineStyle(2, COZY_PALETTE.outline, 0.8);
    g.strokeCircle(0, 18, 22);

    g.fillStyle(0xf8fcff, 1);
    g.fillCircle(0, -10, 17);
    g.strokeCircle(0, -10, 17);

    g.fillStyle(0xe63946, 1);
    g.fillRoundedRect(-15, 2, 30, 8, 4);
    g.fillRoundedRect(-10, 6, 8, 16, 3);

    g.fillStyle(0xe63946, 1);
    g.fillTriangle(-15, -20, 15, -20, 0, -40);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(-17, -23, 34, 7, 4);
    g.fillCircle(0, -41, 5);

    g.fillStyle(COZY_PALETTE.outline, 1);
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
    const tree = this.add.container(x, y).setScale(scale);
    const g = this.add.graphics();

    g.fillStyle(COZY_PALETTE.shadow, 0.18);
    g.fillEllipse(0, 46, 76, 16);

    g.fillStyle(0x6f4e37, 1);
    g.fillRoundedRect(-10, 22, 20, 22, 5);

    g.fillStyle(0x14532d, 1);
    g.fillRoundedRect(-44, 6, 88, 22, 11);
    g.fillStyle(0x16803c, 1);
    g.fillTriangle(-42, 18, 42, 18, 0, -24);

    g.fillStyle(0x16803c, 1);
    g.fillRoundedRect(-35, -18, 70, 20, 10);
    g.fillStyle(0x22c55e, 1);
    g.fillTriangle(-33, -8, 33, -8, 0, -48);

    g.fillStyle(0x22c55e, 1);
    g.fillRoundedRect(-25, -40, 50, 18, 9);
    g.fillStyle(0x4ade80, 1);
    g.fillTriangle(-23, -30, 23, -30, 0, -68);

    g.fillStyle(0xffffff, 0.78);
    g.fillEllipse(-26, 22, 16, 6);
    g.fillEllipse(26, 22, 16, 6);
    g.fillEllipse(-18, -3, 14, 5);
    g.fillEllipse(18, -3, 14, 5);

    g.fillStyle(COZY_PALETTE.outline, 1);
    g.fillCircle(-8, -28, 2.5);
    g.fillCircle(8, -28, 2.5);
    g.fillStyle(0xff8fa3, 0.85);
    g.fillCircle(-13, -24, 3);
    g.fillCircle(13, -24, 3);

    g.lineStyle(2, 0xffd166, 0.55);
    g.lineBetween(-22, -20, 22, -10);
    g.lineBetween(-32, 4, 32, 16);
    tree.add(g);

    const starGlow = this.add.circle(0, -72, 14, 0xffd166, 0.28);
    const starG = this.add.graphics();
    drawVectorStar(starG, 0, -72, 12, 5.5, COZY_PALETTE.goldFace, COZY_PALETTE.outline, 2);
    tree.add([starGlow, starG]);
    this.tweens.add({
      targets: starGlow,
      scale: 1.24,
      alpha: 0.5,
      duration: 650,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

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
    this.clearBoosterConfirm();
    this.clearHintVisual();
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
      StorageService.clearSession(this.isDailyMode);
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
        : Generator.paramsForLevel(levelNum, this.rng, this.progression.tier, this.progression.getBadge(levelNum));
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
          ? '3;4:0.001;1.110;2.222;.'
          : '4;4:0.0120;1.1021;2.2012;.';
        level = Level.fromString(fallbackStr)!;
      }

      this.session = new GameSession(level);
      this.levelStartTime = Date.now();
      MoveTraceLogger.startLevel(levelNum, this.progression.tier, this.levelStartTime);
      AnalyticsService.log('level_start', { level: levelNum, isDaily: this.isDailyMode });
    }

    if (!this.isDailyMode) {
      this.progression.current_level = levelNum;
      StorageService.save(this.progression, this.meta, this.settings);
    }

    this.updateHUD();
    this.renderBoard();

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
    const layout = getScreenLayout(this);
    const boardTop = 216 + layout.safeTop;
    const boardBottom = 1130 + Math.max(0, this.scale.height - 1280) - layout.safeBottom;
    const availH = boardBottom - boardTop;

    const tubeW = Math.min(100, Math.floor((W - 80) / Math.max(row1Cols, row2Cols)));
    const cap = this.session.level.capacity;
    const rowGap = 74;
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
      } else if (c < row1Cols) {
        const spacing = (W - 60) / (row1Cols + 1);
        x = 30 + spacing * (c + 1);
        y = yRow1;
      } else {
        const c2 = c - row1Cols;
        const spacing = (W - 60) / (row2Cols + 1);
        x = 30 + spacing * (c2 + 1);
        y = yRow2;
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
      return;
    }
    t.container.setAlpha(1.0);

    drawTubeSkinByStyle(g, w, h, theme);

    const isLight = isLightHex(theme.bg);
    const rg = t.targetRing;
    rg.clear();
    if (targetColor >= 0 && targetColor < theme.ballColors.length) {
      const pedY = h / 2 + 25;
      rg.fillStyle(COZY_PALETTE.shadow, 0.16);
      rg.fillCircle(0, pedY + 3, 23);
      rg.fillStyle(isLight ? COZY_PALETTE.creamCardLight : 0x162238, 0.96);
      rg.fillCircle(0, pedY, 23);
      rg.lineStyle(2.5, isLight ? COZY_PALETTE.outline : theme.accent, 0.85);
      rg.strokeCircle(0, pedY, 23);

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
    } else if (t.targetSprite) {
      t.targetSprite.setVisible(false);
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
        [-h * 0.16, h * 0.17].forEach(ny => {
          coverG.fillStyle(0xd4e09b, 0.9);
          coverG.fillRoundedRect(-bw / 2 - 2, ny - 3, bw + 4, 6, 3);
          coverG.lineStyle(2, 0x2c4210, 0.9);
          coverG.strokeRoundedRect(-bw / 2 - 2, ny - 3, bw + 4, 6, 3);
        });
      } else if (tubeStyle === 'chimney') {
        const cw = w - 10;
        const ch = h - 14;
        coverG.fillStyle(0xb83728, 1);
        coverG.fillRoundedRect(-cw / 2, -h / 2 + 6, cw, ch, { tl: 4, tr: 4, bl: 10, br: 10 });
        coverG.fillStyle(0x8f2419, 0.7);
        coverG.fillRoundedRect(0, -h / 2 + 6, cw / 2, ch, { tl: 0, tr: 4, bl: 0, br: 10 });

        coverG.fillStyle(0xe63946, 1);
        coverG.fillRect(-9, -h / 2 + 6, 18, ch);
        coverG.lineStyle(2, 0xffd166, 1);
        coverG.lineBetween(-9, -h / 2 + 6, -9, -h / 2 + 6 + ch);
        coverG.lineBetween(9, -h / 2 + 6, 9, -h / 2 + 6 + ch);

        coverG.fillStyle(0xe63946, 1);
        coverG.fillRect(-cw / 2 - 2, -10, cw + 4, 20);
        coverG.lineStyle(2, 0xffd166, 1);
        coverG.lineBetween(-cw / 2 - 2, -10, cw / 2 + 2, -10);
        coverG.lineBetween(-cw / 2 - 2, 10, cw / 2 + 2, 10);

        coverG.fillStyle(0xe63946, 1);
        coverG.lineStyle(2.5, 0x6b111a, 1);
        coverG.fillEllipse(-14, -22, 22, 14);
        coverG.strokeEllipse(-14, -22, 22, 14);
        coverG.fillEllipse(14, -22, 22, 14);
        coverG.strokeEllipse(14, -22, 22, 14);
        coverG.fillStyle(0xffd166, 1);
        coverG.fillCircle(0, -20, 8);
        coverG.strokeCircle(0, -20, 8);
      } else {
        // Frosted cozy cream parchment wrap for glass tubes
        const gw = w - 8;
        const gh = h - 14;
        coverG.fillStyle(0xe8d8c3, 0.92);
        coverG.fillRoundedRect(-gw / 2, -h / 2 + 6, gw, gh, { tl: 4, tr: 4, bl: 16, br: 16 });
        coverG.lineStyle(2.5, COZY_PALETTE.outline, 0.85);
        coverG.strokeRoundedRect(-gw / 2, -h / 2 + 6, gw, gh, { tl: 4, tr: 4, bl: 16, br: 16 });
      }
      t.lockBadge.add(coverG);

      const badgeY = tubeStyle === 'chimney' ? 22 : 0;
      const bgRect = this.add.graphics();
      bgRect.fillStyle(COZY_PALETTE.shadow, 0.22);
      bgRect.fillRoundedRect(-48, badgeY - 18, 96, 40, 13);
      bgRect.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
      bgRect.fillRoundedRect(-48, badgeY - 21, 96, 40, 13);
      bgRect.lineStyle(2.5, COZY_PALETTE.outline, 1);
      bgRect.strokeRoundedRect(-48, badgeY - 21, 96, 40, 13);
      t.lockBadge.add(bgRect);

      if (lockSpec.kind === 'type' && lockSpec.color >= 0) {
        t.lockBadge.add(addCozyIcon(this, -28, badgeY - 1, 'ui_icon_lock', 22));
        const iconSp = this.add.sprite(4, badgeY - 1, this.getBallTextureKey(lockSpec.color)).setDisplaySize(24, 24);
        const cntTxt = this.add
          .text(22, badgeY - 1, `x${lockSpec.count}`, {
            fontFamily: 'sans-serif',
            fontSize: '15px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkPrimary
          })
          .setOrigin(0, 0.5);
        t.lockBadge.add([iconSp, cntTxt]);
      } else {
        t.lockBadge.add(addCozyIcon(this, -22, badgeY - 1, 'ui_icon_lock', 24));
        const txt = this.add
          .text(12, badgeY - 1, `x${lockSpec.count}`, {
            fontFamily: 'sans-serif',
            fontSize: '17px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkPrimary
          })
          .setOrigin(0.5);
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
    const legalBefore = this.session.legalMoves().length;
    const moveCount = Math.max(1, (this.session.state.cols[src]?.length ?? 0) - j);
    const res = this.session.tryMove(src, j, dst);
    if (!res.ok) {
      this.shakeTube(dst);
      this.soundMgr.playInvalid();
      this.deselectSegment();
      return;
    }
    MoveTraceLogger.recordMove(src, dst, moveCount, legalBefore);
    this.animateMove(src, j, dst, res.events);
  }

  private selectSegment(src: number, j: number) {
    this.selectedSrc = src;
    this.selectedJ = j;

    const tube = this.tubes[src];
    const sprites = tube.ballSprites.slice(j);
    this.liftedSprites = sprites;
    this.soundMgr.playSelect(sprites.length);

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
          this.soundMgr.playLand(totalMoving);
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
        this.soundMgr.playCollect(collectedCount - 1);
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
    this.clearHintVisual();

    if (this.session.isWon()) {
      const wasAutoFinishing = this.isAutoFinishing;
      this.autoFinishQueue = [];
      this.isAutoFinishing = false;
      this.hideAutoFinishButton();
      StorageService.clearSession(this.isDailyMode);
      const isPerfect = this.session.undos_used === 0 && !this.session.state.extra_used;
      this.soundMgr.playWin(isPerfect);
      this.launchVictoryFireworks(wasAutoFinishing);
      if (wasAutoFinishing) {
        this.isAnimating = true;
        this.time.delayedCall(2200, () => {
          this.isAnimating = false;
          this.clearHintVisual();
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
    if (dead === 'no_moves') {
      this.clearHintVisual();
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
    this.soundMgr.playFireworkPop();
    const left = this.add
      .particles(60, 880, 'particle_star', {
        speed: { min: 320, max: 560 },
        angle: { min: -78, max: -35 },
        gravityY: 320,
        scale: { start: 0.9, end: 0 },
        tint: palette,
        blendMode: 'ADD',
        lifespan: 850,
        quantity: 28,
        stopAfter: 28
      })
      .setDepth(950);
    const right = this.add
      .particles(660, 880, 'particle_star', {
        speed: { min: 320, max: 560 },
        angle: { min: -145, max: -102 },
        gravityY: 320,
        scale: { start: 0.9, end: 0 },
        tint: palette,
        blendMode: 'ADD',
        lifespan: 850,
        quantity: 28,
        stopAfter: 28
      })
      .setDepth(950);
    this.time.delayedCall(1000, () => {
      left.destroy();
      right.destroy();
    });
  }

  private launchVictoryFireworks(extended: boolean = false) {
    const palette = [0xffd166, 0x00f5d4, 0xff4757, 0xa78bfa, 0x4ade80];
    this.launchSideFireworks();
    const spots = [
      { x: 150, y: 360, delay: 120 },
      { x: 570, y: 360, delay: 220 }
    ];
    if (extended) {
      spots.push(
        { x: 360, y: 280, delay: 700 },
        { x: 180, y: 480, delay: 1150 },
        { x: 540, y: 480, delay: 1550 },
        { x: 360, y: 360, delay: 1950 }
      );
      this.time.delayedCall(900, () => this.launchSideFireworks());
    }
    spots.forEach(sp => {
      this.time.delayedCall(sp.delay, () => {
        this.soundMgr.playFireworkPop();
        const em = this.add
          .particles(sp.x, sp.y, 'sparkle', {
            speed: { min: 110, max: 320 },
            angle: { min: 0, max: 360 },
            gravityY: 200,
            scale: { start: 0.85, end: 0 },
            tint: palette,
            blendMode: 'ADD',
            lifespan: 750,
            quantity: 32,
            stopAfter: 32
          })
          .setDepth(950);
        this.time.delayedCall(900, () => em.destroy());
      });
    });
  }

  // ==========================
  // HUD & Action Bar
  // ==========================

  private buildHUD() {
    this.hudContainer = this.add.container(0, 0).setDepth(20);
    const { safeTop } = getScreenLayout(this);

    const theme = this.meta.getTheme();
    const isLight = isLightHex(theme.bg);

    this.hudBarBg = this.add.graphics();
    if (isLight) {
      this.hudBarBg.fillStyle(COZY_PALETTE.shadow, 0.14);
      this.hudBarBg.fillRoundedRect(14, 19 + safeTop, 692, 74, 24);
    }
    this.hudBarBg.fillStyle(theme.hudBg, isLight ? 0.98 : 0.8);
    this.hudBarBg.fillRoundedRect(14, 14 + safeTop, 692, 74, 24);
    this.hudBarBg.lineStyle(2.5, isLight ? COZY_PALETTE.outline : theme.accent, isLight ? 0.85 : 0.45);
    this.hudBarBg.strokeRoundedRect(14, 14 + safeTop, 692, 74, 24);
    this.hudContainer.add(this.hudBarBg);

    const rowY = 51 + safeTop;

    // Left: Level Title + Difficulty Tag (5-tap secret Debug trigger preserved)
    this.levelText = this.add
      .text(32, rowY - 10, 'LEVEL 1', {
        fontFamily: 'sans-serif',
        fontSize: '22px',
        fontStyle: 'bold',
        color: isLight ? COZY_PALETTE.inkPrimary : '#ffffff'
      })
      .setOrigin(0, 0.5)
      .setInteractive({ useHandCursor: false });

    this.levelText.on('pointerdown', () => {
      const now = Date.now();
      if (now > this.debugTapResetAt) {
        this.debugTapCount = 0;
      }
      this.debugTapResetAt = now + 2000;
      this.debugTapCount++;
      if (this.debugTapCount >= 5) {
        this.debugTapCount = 0;
        const next = !isDebugEnabled();
        setDebugEnabled(next);
        refreshGlobalDebugFab();
        if (this.debugHudBtn) {
          this.debugHudBtn.setVisible(next);
        }
        this.soundMgr.playUiTap();
        if (next) {
          openGlobalDebugModal('level');
        } else {
          this.destroyFpsOverlay();
          this.fpsOverlayEnabled = false;
        }
      }
    });
    this.hudContainer.add(this.levelText);

    this.diffBadgeBg = this.add.graphics();
    this.diffBadgeTxt = this.add
      .text(39, rowY + 15, 'NORMAL', {
        fontFamily: 'sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0, 0.5);
    this.hudContainer.add([this.diffBadgeBg, this.diffBadgeTxt]);

    // Center: Target Completion Pill with Canva Target Icon + Mini Fill Bar
    const progWell = this.add.graphics();
    progWell.fillStyle(isLight ? COZY_PALETTE.creamWell : 0x162238, 1);
    progWell.fillRoundedRect(246, rowY - 22, 186, 44, 22);
    progWell.lineStyle(2, isLight ? COZY_PALETTE.creamBorder : theme.accent, 0.9);
    progWell.strokeRoundedRect(246, rowY - 22, 186, 44, 22);
    this.hudContainer.add(progWell);

    this.progressBarFill = this.add.graphics();
    this.hudContainer.add(this.progressBarFill);
    this.hudContainer.add(addCozyIcon(this, 272, rowY, 'ui_icon_target', 28));

    this.progressText = this.add
      .text(358, rowY - 4, '0 / 3', {
        fontFamily: 'sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: isLight ? COZY_PALETTE.inkPrimary : '#00f5d4'
      })
      .setOrigin(0.5);
    this.hudContainer.add(this.progressText);

    // Right HUD Icon Cluster
    const makeHudCircleBtn = (
      x: number,
      iconKey: string | null,
      textFallback: string,
      onClick: () => void
    ) => {
      const btn = this.add.container(x, rowY);
      const bg = this.add.graphics();
      bg.fillStyle(COZY_PALETTE.shadow, 0.14);
      bg.fillCircle(0, 3, 22);
      bg.fillStyle(isLight ? COZY_PALETTE.creamWell : 0x1e293b, 1);
      bg.fillCircle(0, 0, 22);
      bg.lineStyle(2, isLight ? COZY_PALETTE.outline : theme.accent, 0.85);
      bg.strokeCircle(0, 0, 22);
      btn.add(bg);

      if (iconKey && this.textures.exists(iconKey)) {
        btn.add(this.add.image(0, 0, iconKey).setDisplaySize(28, 28));
      } else {
        btn.add(
          this.add
            .text(0, 0, textFallback, {
              fontFamily: 'sans-serif',
              fontSize: textFallback.length > 2 ? '11px' : '18px',
              fontStyle: 'bold',
              color: isLight ? COZY_PALETTE.inkPrimary : '#e2e8f0'
            })
            .setOrigin(0.5)
        );
      }

      btn.setSize(48, 52).setInteractive({ useHandCursor: true });
      btn.on('pointerdown', () => {
        this.tweens.add({ targets: btn, scale: 0.9, duration: 70, yoyo: true });
        onClick();
      });
      this.hudContainer.add(btn);
      return btn;
    };

    const dbgBtn = makeHudCircleBtn(482, null, 'DBG', () => openGlobalDebugModal('level'));
    dbgBtn.setVisible(isDebugEnabled());
    this.debugHudBtn = dbgBtn;

    makeHudCircleBtn(540, 'ui_icon_guide', '?', () => {
      this.soundMgr.playUiTap();
      this.showHowToPlayModal();
    });

    makeHudCircleBtn(598, 'ui_icon_retry', 'R', () => this.handleQuickRetry());
    makeHudCircleBtn(656, 'ui_icon_settings', 'S', () => {
      this.soundMgr.playUiTap();
      this.showSettingsModal();
    });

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
    const moves = this.session.getAutoFinishMoves(4, 350);
    if (!moves) return;

    const { safeBottom } = getScreenLayout(this);
    const btnHandle = createCozyButton(this, {
      x: 360,
      y: this.scale.height - 150 - safeBottom,
      width: 360,
      height: 68,
      label: `AUTO-FINISH (${moves.length})`,
      iconKey: 'ui_icon_play',
      iconSize: 30,
      fontSize: '20px',
      radius: 34,
      tone: 'emerald',
      soundMgr: this.soundMgr,
      onClick: () => this.triggerAutoFinish()
    });
    btnHandle.container.setDepth(35);
    this.tweens.add({
      targets: btnHandle.container,
      scale: 1.04,
      duration: 620,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    this.autoFinishBtn = btnHandle.container;
  }

  private triggerAutoFinish() {
    if (this.isAnimating || this.activeModal) return;
    const moves = this.session.getAutoFinishMoves(4, 350);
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
    const { safeTop } = getScreenLayout(this);
    const actionY = 126 + safeTop;
    const btnW = 142;
    const btnH = 54;
    const halfW = btnW / 2;
    const halfH = btnH / 2;

    this.boosterRefs = [];

    const createActionBtn = (
      kind: 'undo' | 'hint' | 'tube' | 'shuffle',
      x: number,
      iconKey: string,
      label: string,
      onClick: () => void
    ): BoosterButtonRef => {
      const cont = this.add.container(x, actionY).setDepth(20);
      const bg = this.add.graphics();

      const redraw = (armed: boolean) => {
        bg.clear();
        bg.fillStyle(COZY_PALETTE.shadow, 0.16);
        bg.fillRoundedRect(-halfW, -halfH + 4, btnW, btnH, 18);
        bg.fillStyle(armed ? 0xfef3c7 : COZY_PALETTE.creamCardLight, 0.98);
        bg.fillRoundedRect(-halfW, -halfH, btnW, btnH, 18);
        bg.lineStyle(armed ? 3 : 2.5, armed ? COZY_PALETTE.goldLip : COZY_PALETTE.outline, 0.92);
        bg.strokeRoundedRect(-halfW, -halfH, btnW, btnH, 18);
      };
      redraw(false);

      const ic = addCozyIcon(this, -40, 0, iconKey, 34);
      const lblTxt = this.add
        .text(-16, 0, label, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary
        })
        .setOrigin(0, 0.5);

      const badgeBg = this.add.graphics();
      badgeBg.fillStyle(COZY_PALETTE.emeraldFace, 1);
      badgeBg.fillCircle(50, -18, 13);
      badgeBg.lineStyle(2, COZY_PALETTE.outline, 0.95);
      badgeBg.strokeCircle(50, -18, 13);

      const badgeText = this.add
        .text(50, -18, '0', {
          fontFamily: 'sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#ffffff'
        })
        .setOrigin(0.5);

      cont.add([bg, ic, lblTxt, badgeBg, badgeText]);
      cont.setSize(btnW, btnH + 6).setInteractive({ useHandCursor: true });
      cont.on('pointerdown', () => {
        this.tweens.add({ targets: cont, scale: 0.93, duration: 70, yoyo: true });
        onClick();
      });

      const ref: BoosterButtonRef = { kind, container: cont, bg, badgeText, redraw };
      this.boosterRefs.push(ref);
      return ref;
    };

    this.undoBtnText = createActionBtn('undo', 102, 'ui_icon_undo', 'Undo', () => this.handleUndo()).badgeText;
    this.hintBtnText = createActionBtn('hint', 274, 'ui_icon_hint', 'Hint', () => this.handleHint()).badgeText;
    this.extraTubeBtnText = createActionBtn('tube', 446, 'ui_icon_tube', '+Tube', () => this.handleExtraTube()).badgeText;
    this.shuffleBtnText = createActionBtn('shuffle', 618, 'ui_icon_shuffle', 'Shuffle', () => this.handleShuffle()).badgeText;
  }

  private refreshBoosterArmStates() {
    this.boosterRefs.forEach(ref => {
      ref.redraw(this.pendingBooster === ref.kind);
    });
  }

  private updateHUD() {
    const theme = this.meta.getTheme();
    const isLight = isLightHex(theme.bg);

    let diffText = 'NORMAL';
    let diffFg = isLight ? COZY_PALETTE.inkBody : '#cbd5e1';
    let diffBg = isLight ? COZY_PALETTE.creamWell : 0x1e293b;
    let diffBorder = isLight ? COZY_PALETTE.creamBorder : 0x334155;

    if (this.isDailyMode) {
      this.levelText.setText('DAILY');
      diffText = 'CHALLENGE';
      diffFg = '#b45309';
      diffBg = 0xfef3c7;
      diffBorder = COZY_PALETTE.goldLip;
    } else {
      const badge = this.progression.getBadge();
      this.levelText.setText(`LEVEL ${this.progression.current_level}`);
      if (badge === 'VERY_HARD') {
        diffText = 'VERY HARD';
        diffFg = '#ffffff';
        diffBg = COZY_PALETTE.coralFace;
        diffBorder = COZY_PALETTE.coralLip;
      } else if (badge === 'HARD') {
        diffText = 'HARD';
        diffFg = '#78350f';
        diffBg = COZY_PALETTE.goldFace;
        diffBorder = COZY_PALETTE.goldLip;
      }
    }

    this.diffBadgeTxt.setText(diffText).setColor(diffFg);
    const { safeTop: hudSafeTop } = getScreenLayout(this);
    const badgeY = 51 + hudSafeTop + 15;
    const pillW = Math.max(58, Math.ceil(this.diffBadgeTxt.width) + 14);
    this.diffBadgeBg.clear();
    this.diffBadgeBg.fillStyle(diffBg, 1);
    this.diffBadgeBg.fillRoundedRect(32, badgeY - 9, pillW, 18, 9);
    this.diffBadgeBg.lineStyle(1.5, diffBorder, 0.95);
    this.diffBadgeBg.strokeRoundedRect(32, badgeY - 9, pillW, 18, 9);

    const prog = this.session.progress();
    this.progressText.setText(`${prog.done} / ${prog.total}`);
    if (this.progressBarFill) {
      const { safeTop } = getScreenLayout(this);
      const rowY = 51 + safeTop;
      const barW = 114;
      const pct = prog.total > 0 ? Math.min(1, prog.done / prog.total) : 0;
      const fillW = pct > 0 ? Math.max(8, Math.round(barW * pct)) : 0;
      this.progressBarFill.clear();
      this.progressBarFill.fillStyle(isLight ? COZY_PALETTE.creamWellDark : 0x0f172a, 1);
      this.progressBarFill.fillRoundedRect(300, rowY + 10, barW, 6, 3);
      if (fillW > 0) {
        this.progressBarFill.fillStyle(COZY_PALETTE.emeraldFace, 1);
        this.progressBarFill.fillRoundedRect(300, rowY + 10, fillW, 6, 3);
      }
    }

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

  private handleQuickRetry() {
    if (this.isAnimating || this.activeModal) return;
    this.clearBoosterConfirm();
    this.soundMgr.playUiTap();
    this.confirmAbandonIfInProgress('restart this level', () => {
      if (!this.energy.hasLife()) {
        this.showOutOfLivesModal();
        return;
      }
      this.startLevel(this.progression.current_level, this.dailyDateStr);
    });
  }

  private handleUndo() {
    if (this.session.undo()) {
      AnalyticsService.log('booster_used', { booster: 'undo', level: this.progression.current_level });
      this.soundMgr.playBoosterUndo();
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
    this.refreshBoosterArmStates();
    if (this.pendingBoosterTimer) {
      this.pendingBoosterTimer.destroy();
      this.pendingBoosterTimer = undefined;
    }
    if (this.boosterToast) {
      this.boosterToast.destroy();
      this.boosterToast = undefined;
    }
  }

  private showBoosterConfirmToast(kind: 'hint' | 'tube' | 'shuffle' | 'retry') {
    this.clearBoosterConfirm();
    this.pendingBooster = kind;
    this.refreshBoosterArmStates();

    const { safeTop } = getScreenLayout(this);
    const toast = this.add.container(360, 180 + safeTop).setDepth(120);
    const tBg = this.add.graphics();
    tBg.fillStyle(COZY_PALETTE.shadow, 0.18);
    tBg.fillRoundedRect(-215, -19, 430, 44, 16);
    tBg.fillStyle(COZY_PALETTE.creamCardLight, 0.99);
    tBg.fillRoundedRect(-215, -22, 430, 44, 16);
    tBg.lineStyle(2.5, COZY_PALETTE.goldLip, 1);
    tBg.strokeRoundedRect(-215, -22, 430, 44, 16);

    const iconKey = kind === 'hint'
      ? 'ui_icon_hint'
      : kind === 'tube'
        ? 'ui_icon_tube'
        : kind === 'shuffle'
          ? 'ui_icon_shuffle'
          : 'ui_icon_retry';
    const label = kind === 'hint'
      ? 'Tap Hint again to confirm'
      : kind === 'tube'
        ? 'Tap +Tube again to confirm'
        : kind === 'shuffle'
          ? 'Tap Shuffle again to confirm'
          : 'Tap Retry again to restart';

    const ic = addCozyIcon(this, -162, 0, iconKey, 26);
    const tTxt = this.add
      .text(12, 0, label, {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0.5);
    toast.add([tBg, ic, tTxt]);
    this.boosterToast = toast;

    toast.setScale(0.85).setAlpha(0);
    this.tweens.add({ targets: toast, scale: 1, alpha: 1, duration: 160, ease: 'Back.easeOut' });

    this.pendingBoosterTimer = this.time.delayedCall(2800, () => {
      this.clearBoosterConfirm();
    });
  }

  private showGetBoosterModal(kind: 'hint' | 'tube' | 'shuffle') {
    this.closeModal();
    const isHint = kind === 'hint';
    const isShuffle = kind === 'shuffle';
    const coinCost = isHint ? 20 : isShuffle ? 30 : 40;

    this.activeModal = openGetBoosterModal(
      this,
      kind,
      this.meta,
      this.soundMgr,
      () => {
        if (isHint) this.meta.hints += 1;
        else if (isShuffle) this.meta.shuffles += 1;
        else this.meta.extraTubes += 1;
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playRewardClaim();
        this.activeModal = null;
        this.updateHUD();
      },
      () => {
        this.meta.coins -= coinCost;
        if (isHint) this.meta.hints += 1;
        else if (isShuffle) this.meta.shuffles += 1;
        else this.meta.extraTubes += 1;
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playRewardClaim();
        this.activeModal = null;
        this.updateHUD();
      },
      () => {
        this.activeModal = null;
      }
    );
  }

  private handleHint() {
    if (this.meta.hints <= 0) {
      this.clearBoosterConfirm();
      this.soundMgr.playUiTap();
      this.showGetBoosterModal('hint');
      return;
    }
    if (this.pendingBooster !== 'hint') {
      this.soundMgr.playUiTap();
      this.showBoosterConfirmToast('hint');
      return;
    }
    this.clearBoosterConfirm();
    const hintRes = this.session.hintDetailed(180);
    if (!hintRes) {
      this.soundMgr.playInvalid();
      return;
    }
    const hintMove = hintRes.move;
    this.meta.hints -= 1;
    AnalyticsService.log('booster_used', { booster: 'hint', level: this.progression.current_level });
    StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
    this.updateHUD();
    this.soundMgr.playBoosterHint();
    this.deselectSegment();
    this.selectSegment(hintMove.src, hintMove.j);
    this.showHintVisual(hintMove, hintRes.stepsToWin);
  }

  private clearHintVisual() {
    if (this.hintVisualTimer) {
      this.hintVisualTimer.destroy();
      this.hintVisualTimer = undefined;
    }
    if (this.hintVisual) {
      this.hintVisual.destroy();
      this.hintVisual = undefined;
    }
  }

  private showHintVisual(mv: MoveStep, stepsToWin: number | null) {
    this.clearHintVisual();
    const srcT = this.tubes[mv.src];
    const dstT = this.tubes[mv.dst];
    if (!srcT || !dstT) return;

    const { safeTop } = getScreenLayout(this);
    const c = this.add.container(0, 0).setDepth(85);
    const g = this.add.graphics();

    g.lineStyle(4, COZY_PALETTE.goldFace, 0.96);
    g.strokeRoundedRect(
      srcT.x - srcT.width / 2 - 7,
      srcT.y - srcT.height / 2 - 7,
      srcT.width + 14,
      srcT.height + 14,
      18
    );
    g.lineStyle(4.5, COZY_PALETTE.emeraldFace, 0.98);
    g.strokeRoundedRect(
      dstT.x - dstT.width / 2 - 7,
      dstT.y - dstT.height / 2 - 7,
      dstT.width + 14,
      dstT.height + 14,
      18
    );

    const sx = srcT.x;
    const sy = srcT.y - srcT.height / 2 - 22;
    const dx = dstT.x;
    const dy = dstT.y - dstT.height / 2 - 22;
    const midX = (sx + dx) / 2;
    const arcY = Math.min(sy, dy) - 46;

    const curve = new Phaser.Curves.QuadraticBezier(
      new Phaser.Math.Vector2(sx, sy),
      new Phaser.Math.Vector2(midX, arcY),
      new Phaser.Math.Vector2(dx, dy)
    );
    g.lineStyle(4.5, COZY_PALETTE.skyFace, 0.95);
    curve.draw(g, 24);

    const angle = Math.atan2(dy - arcY, dx - midX);
    const headLen = 14;
    g.fillStyle(COZY_PALETTE.skyFace, 1);
    g.fillTriangle(
      dx,
      dy,
      dx - headLen * Math.cos(angle - Math.PI / 6),
      dy - headLen * Math.sin(angle - Math.PI / 6),
      dx - headLen * Math.cos(angle + Math.PI / 6),
      dy - headLen * Math.sin(angle + Math.PI / 6)
    );

    const stepInfo = stepsToWin !== null ? `  ·  ${stepsToWin} steps to win` : '  ·  Best move';
    const label = `Tube ${mv.src + 1} -> Tube ${mv.dst + 1}${stepInfo}`;
    const pillY = 186 + safeTop;
    const pillBg = this.add.graphics();
    pillBg.fillStyle(COZY_PALETTE.shadow, 0.16);
    pillBg.fillRoundedRect(360 - 210, pillY - 17, 420, 40, 16);
    pillBg.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
    pillBg.fillRoundedRect(360 - 210, pillY - 20, 420, 40, 16);
    pillBg.lineStyle(2.5, COZY_PALETTE.skyLip, 0.95);
    pillBg.strokeRoundedRect(360 - 210, pillY - 20, 420, 40, 16);

    const ic = addCozyIcon(this, 174, pillY, 'ui_icon_hint', 26);
    const pillTxt = this.add
      .text(372, pillY, label, {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0.5);

    c.add([g, pillBg, ic, pillTxt]);
    this.hintVisual = c;

    this.tweens.add({
      targets: dstT.container,
      scale: 1.07,
      duration: 240,
      yoyo: true,
      repeat: 2
    });

    this.hintVisualTimer = this.time.delayedCall(3800, () => {
      this.clearHintVisual();
    });
  }

  private handleExtraTube() {
    if (this.meta.extraTubes <= 0) {
      this.clearBoosterConfirm();
      this.soundMgr.playUiTap();
      this.showGetBoosterModal('tube');
      return;
    }
    if (this.pendingBooster !== 'tube') {
      this.soundMgr.playUiTap();
      this.showBoosterConfirmToast('tube');
      return;
    }
    this.clearBoosterConfirm();
    const col = this.session.addExtraTube();
    if (col >= 0) {
      this.meta.extraTubes -= 1;
      AnalyticsService.log('booster_used', { booster: 'tube', level: this.progression.current_level });
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      this.soundMgr.playBoosterTube();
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
      this.soundMgr.playUiTap();
      this.showGetBoosterModal('shuffle');
      return;
    }
    if (!skipConfirm && this.pendingBooster !== 'shuffle') {
      this.soundMgr.playUiTap();
      this.showBoosterConfirmToast('shuffle');
      return;
    }
    this.clearBoosterConfirm();
    const ok = this.session.shuffle(new RNG((Date.now() >>> 0) || 1));
    if (ok) {
      this.meta.shuffles -= 1;
      AnalyticsService.log('booster_used', { booster: 'shuffle', level: this.progression.current_level });
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      this.soundMgr.playBoosterShuffle();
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
    this.activeModal = openCozyHowToPlayModal(
      this,
      this.meta.getTheme().id,
      this.soundMgr,
      () => {
        this.activeModal = null;
      }
    );
  }

  private showWinModal() {
    this.closeModal();
    const clearedLevel = this.progression.current_level;
    const elapsedSec = Math.max(1, Math.floor((Date.now() - this.levelStartTime) / 1000));
    const isPerfect = this.session.undos_used === 0 && !this.session.state.extra_used;
    const prevStreak = this.meta.winStreak;
    const reward = this.meta.rewardWin(isPerfect);
    const flameLeveledUp = didLevelUpStreakFlame(prevStreak, this.meta.winStreak);
    const earnedCoins = reward.coins * 5;
    this.meta.coins += earnedCoins - reward.coins;

    const isWinterEvent = this.meta.getTheme().id === 'christmas';
    const tokenRes = this.meta.rewardEventToken(isWinterEvent, isPerfect);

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

    const res = openVictoryModal(this, {
      clearedLevel,
      isDailyMode: this.isDailyMode,
      isPerfect,
      starsEarned: reward.stars,
      earnedCoins,
      tokenType: tokenRes.tokenType,
      tokenAmount: tokenRes.amount,
      flameLeveledUp,
      meta: this.meta,
      soundMgr: this.soundMgr,
      onNextLevel: () => {
        this.startLevel(this.progression.current_level);
      },
      onReplay: () => {
        this.startLevel(clearedLevel, this.dailyDateStr);
      },
      onHome: () => {
        this.exitToScene('HomeScene');
      }
    });
    this.modalMascot = res.mascot;
    this.activeModal = res.modal;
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

    const lostStreak = this.meta.winStreak;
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

    const res = openDeadlockModal(this, {
      failedLevel,
      reason,
      lostLife,
      deadlockStrikes: this.energy.deadlockStrikes,
      lostStreak,
      pct,
      moves: this.session.moves,
      parMoves,
      timeStr,
      canExtraTube: !this.session.state.extra_used,
      meta: this.meta,
      soundMgr: this.soundMgr,
      onUndo: () => {
        this.activeModal = null;
        this.handleUndo();
      },
      onExtraTube: () => {
        this.activeModal = null;
        this.handleExtraTube();
      },
      onShuffle: () => {
        this.activeModal = null;
        this.handleShuffle(true);
      },
      onRetry: () => {
        if (!this.energy.hasLife()) {
          this.showOutOfLivesModal();
        } else {
          this.startLevel(failedLevel, this.dailyDateStr);
        }
      },
      onSaveFlame: () => {
        const rescueCost = getStreakRescueCost(lostStreak);
        if (this.meta.coins < rescueCost) {
          return { ok: false, cost: rescueCost };
        }
        this.meta.coins -= rescueCost;
        this.meta.winStreak = lostStreak;
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.updateHUD();
        this.soundMgr.playFlameIgnite();
        this.modalMascot?.react('cheer', false);
        return { ok: true, cost: rescueCost };
      },
      onHome: () => this.exitToScene('HomeScene'),
      onSettings: () => this.showSettingsModal(),
      onClosed: () => {
        this.modalMascot?.destroy();
        this.modalMascot = undefined;
        this.activeModal = null;
      }
    });
    this.modalMascot = res.mascot;
    this.activeModal = res.modal;
  }

  private showSettingsModal() {
    this.closeModal();
    this.activeModal = openCozySettingsModal(this, {
      progression: this.progression,
      meta: this.meta,
      settings: this.settings,
      energy: this.energy,
      soundMgr: this.soundMgr,
      showGameplayNav: true,
      onSave: () => {
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      },
      onSymbolsToggled: () => {
        this.renderBoard();
      },
      onThemeApplied: themeId => {
        if (!this.meta.unlockedThemes.includes(themeId)) {
          this.meta.unlockedThemes.push(themeId);
        }
        this.meta.activeTheme = themeId;
        this.updateBackground();
        this.renderBoard();
        this.updateHUD();
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      },
      onOpenHowToPlay: () => {
        this.showHowToPlayModal();
      },
      onGoHome: () => {
        this.confirmAbandonIfInProgress('return Home', () => this.exitToScene('HomeScene'));
      },
      onRetry: () => {
        this.confirmAbandonIfInProgress('restart', () => {
          if (!this.energy.hasLife()) {
            this.showOutOfLivesModal();
            return;
          }
          this.startLevel(this.progression.current_level, this.dailyDateStr);
        });
      },
      onGoMap: () => {
        this.confirmAbandonIfInProgress('open the Map', () => this.exitToScene('MapScene'));
      },
      onResetConfirmed: () => {
        StorageService.reset();
        this.progression = new ProgressionState(1, 1);
        this.meta = new MetaState();
        this.energy = new EnergyState(MAX_LIVES, Date.now());
        this.activeModal = null;
        this.updateBackground();
        this.startLevel(1);
      },
      onClosed: () => {
        this.activeModal = null;
      }
    });
  }

  public runDebugCommand(cmd: string): void {
    switch (cmd) {
      case 'level_checker':
        this.showAdminLevelCheckerModal(undefined, true);
        break;
      case 'win_now':
        this.closeModal();
        this.showWinModal();
        break;
      case 'fail_now':
        this.closeModal();
        this.showDeadlockModal('no_moves');
        break;
      case 'zero_lives':
        this.energy.lives = 0;
        this.energy.lastRegenAt = Date.now();
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.closeModal();
        this.showOutOfLivesModal();
        break;
      case 'test_hint': {
        const hintRes = this.session.hintDetailed(180);
        if (hintRes) {
          this.deselectSegment();
          this.selectSegment(hintRes.move.src, hintRes.move.j);
          this.showHintVisual(hintRes.move, hintRes.stepsToWin);
        }
        break;
      }
      case 'auto_solve': {
        const sol = Solver.solveState(this.session.state, this.session.level, 12000);
        if (sol.solved && sol.moves.length > 0) {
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
        } else {
          window.alert(`No auto-solution found (${sol.nodes} nodes).`);
        }
        break;
      }
      case 'reveal_hidden':
        for (const col of this.session.state.cols) {
          for (let i = 0; i < col.length; i++) {
            if (isHidden(col[i])) col[i] = trueColor(col[i]);
          }
        }
        this.renderBoard();
        this.persistMidGameSession();
        break;
      case 'unlock_all':
        this.session.state.locks = this.session.state.locks.map(() => null);
        this.renderBoard();
        this.persistMidGameSession();
        break;
      case 'capy_cheer':
        this.modalMascot?.react('cheer', false);
        break;
      default:
        break;
    }
  }

  private showDebugModal(tab: 'level' | 'state' | 'meta' = 'level') {
    this.closeModal();
    this.activeModal = openInSceneDebugModal(this, {
      tab,
      progression: this.progression,
      meta: this.meta,
      energy: this.energy,
      quests: this.quests,
      session: this.session,
      isDailyMode: this.isDailyMode,
      fpsOverlayEnabled: this.fpsOverlayEnabled,
      soundMgr: this.soundMgr,
      onSwitchTab: nextTab => this.showDebugModal(nextTab),
      onOpenChecker: () => this.showAdminLevelCheckerModal(),
      onStartLevel: (lv, daily) => this.startLevel(lv, daily),
      onSave: () => {
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.updateHUD();
      },
      onBoardChanged: () => {
        this.renderBoard();
        this.persistMidGameSession();
      },
      onOpenWin: () => {
        this.closeModal();
        this.showWinModal();
      },
      onOpenFail: () => {
        this.closeModal();
        this.showDeadlockModal('no_moves');
      },
      onOpenZeroLives: () => {
        this.energy.lives = 0;
        this.energy.lastRegenAt = Date.now();
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.closeModal();
        this.showOutOfLivesModal();
      },
      onToggleFps: () => this.toggleFpsOverlay(),
      onThemeChanged: () => {
        this.updateBackground();
        this.renderBoard();
        this.updateHUD();
      },
      onResetAll: () => {
        StorageService.reset();
        const fresh = StorageService.load();
        this.progression = fresh.progression;
        this.meta = fresh.meta;
        this.settings = fresh.settings;
        this.energy = fresh.energy;
        this.quests = fresh.quests;
        this.updateBackground();
        this.startLevel(1);
      },
      onClose: () => this.closeModal()
    });
  }

  private toggleFpsOverlay() {
    this.fpsOverlayEnabled = !this.fpsOverlayEnabled;
    if (this.fpsOverlayEnabled) {
      this.createFpsOverlay();
    } else {
      this.destroyFpsOverlay();
    }
  }

  private createFpsOverlay() {
    this.destroyFpsOverlay();
    this.fpsSamples = [];
    this.deltaSamples = [];
    this.fpsLastUpdateAt = 0;

    const c = this.add.container(14, 114).setDepth(1100);
    const bg = this.add.graphics();
    bg.fillStyle(0x090d16, 0.86);
    bg.fillRoundedRect(0, 0, 290, 68, 10);
    bg.lineStyle(1.5, 0x38bdf8, 0.65);
    bg.strokeRoundedRect(0, 0, 290, 68, 10);

    const txt = this.add.text(10, 8, 'FPS: --\nFrame: -- ms\nObjs: --', {
      fontFamily: 'monospace',
      fontSize: '12px',
      fontStyle: 'bold',
      color: '#34d399',
      lineSpacing: 4
    });

    c.add([bg, txt]);
    this.fpsOverlayContainer = c;
    this.fpsOverlayText = txt;
  }

  private destroyFpsOverlay() {
    if (this.fpsOverlayContainer) {
      this.fpsOverlayContainer.destroy();
      this.fpsOverlayContainer = undefined;
    }
    this.fpsOverlayText = undefined;
    this.fpsSamples = [];
    this.deltaSamples = [];
  }

  update(time: number, delta: number) {
    if (!this.fpsOverlayEnabled || !this.fpsOverlayText) return;

    const curFps = this.game.loop.actualFps || (delta > 0 ? 1000 / delta : 0);
    this.fpsSamples.push(curFps);
    this.deltaSamples.push(delta);
    if (this.fpsSamples.length > 60) this.fpsSamples.shift();
    if (this.deltaSamples.length > 60) this.deltaSamples.shift();

    if (time - this.fpsLastUpdateAt < 250) return;
    this.fpsLastUpdateAt = time;

    const fpsCount = this.fpsSamples.length || 1;
    const avgFps = Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / fpsCount);
    const minFps = Math.round(Math.min(...this.fpsSamples));
    const curRounded = Math.round(curFps);

    const deltaCount = this.deltaSamples.length || 1;
    const avgDelta = (this.deltaSamples.reduce((a, b) => a + b, 0) / deltaCount).toFixed(1);
    const maxDelta = Math.max(...this.deltaSamples).toFixed(1);

    const objs = this.children.length;
    const tweens = this.tweens.getTweens().length;
    const perfMem = (typeof performance !== 'undefined'
      ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
      : undefined);
    const memStr = perfMem?.usedJSHeapSize
      ? ` · ${(perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1)}MB`
      : '';

    const color = curRounded >= 50 ? '#34d399' : curRounded >= 30 ? '#fbbf24' : '#f87171';
    this.fpsOverlayText.setColor(color);
    this.fpsOverlayText.setText(
      `FPS: ${curRounded} (min ${minFps} / avg ${avgFps})\n` +
      `Frame: ${avgDelta}ms (max ${maxDelta}ms)\n` +
      `Objs: ${objs} · Tweens: ${tweens}${memStr}`
    );
  }

  private showAdminLevelCheckerModal(scanSummary?: LevelAuditSummary, fromGlobalHub = false) {
    this.closeModal();
    this.activeModal = openAdminLevelCheckerModal(this, {
      session: this.session,
      progression: this.progression,
      isDailyMode: this.isDailyMode,
      scanSummary,
      fromGlobalHub,
      onScanComplete: summary => this.showAdminLevelCheckerModal(summary, fromGlobalHub),
      onAutoSolve: moves => {
        this.closeModal();
        this.deselectSegment();
        this.autoFinishQueue = [...moves];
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
      },
      onJumpFailLevel: (tier, levelNum) => {
        this.progression.tier = tier;
        this.startLevel(levelNum);
      },
      onBack: () => {
        if (fromGlobalHub) {
          this.closeModal();
          openGlobalDebugModal('level');
        } else {
          this.showDebugModal();
        }
      },
      onClose: () => this.closeModal()
    });
  }

  private showOutOfLivesModal() {
    this.closeModal();
    this.activeModal = openCozyOutOfLivesModal(this, {
      meta: this.meta,
      energy: this.energy,
      soundMgr: this.soundMgr,
      bottomBtnLabel: 'BACK TO HOME',
      onWatchAd: () => {
        this.energy.addLives(1);
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playRewardClaim();
        this.activeModal = null;
        this.startLevel(this.progression.current_level, this.dailyDateStr);
      },
      onBuyWithCoins: () => {
        this.meta.coins -= 100;
        this.energy.addLives(MAX_LIVES);
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playRewardClaim();
        this.activeModal = null;
        this.startLevel(this.progression.current_level, this.dailyDateStr);
      },
      onRestoredByTimer: () => {
        this.activeModal = null;
        this.startLevel(this.progression.current_level, this.dailyDateStr);
      },
      onBottomAction: () => this.exitToScene('HomeScene'),
      onClosed: () => {
        this.activeModal = null;
      }
    });
  }

  private exitToScene(targetScene: 'HomeScene' | 'MapScene') {
    StorageService.clearSession(this.isDailyMode);
    this.scene.start(targetScene);
  }

  private confirmAbandonIfInProgress(actionLabel: string, onConfirm: () => void) {
    if (!this.session || this.session.moves === 0 || this.session.isWon()) {
      StorageService.clearSession(this.isDailyMode);
      onConfirm();
      return;
    }
    this.showAbandonConfirmModal(actionLabel, onConfirm);
  }

  private showAbandonConfirmModal(actionLabel: string, onConfirm: () => void) {
    this.closeModal();
    const streakNote = this.meta.winStreak > 0
      ? `\nand reset your ${this.meta.winStreak}-win streak`
      : '';
    this.activeModal = openCozyConfirmModal(this, {
      title: 'ABANDON LEVEL?',
      message: `If you ${actionLabel} right now, you will lose 1 Life${streakNote}.\nAre you sure you want to continue?`,
      confirmLabel: `LOSE 1 LIFE & ${actionLabel.toUpperCase()}`,
      cancelLabel: 'KEEP PLAYING',
      iconKey: 'ui_icon_heart_cracked',
      soundMgr: this.soundMgr,
      onConfirm: () => {
        this.energy.consumeLife();
        this.meta.winStreak = 0;
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        StorageService.clearSession(this.isDailyMode);
        this.activeModal = null;
        onConfirm();
      },
      onClosed: () => {
        this.activeModal = null;
      }
    });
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
