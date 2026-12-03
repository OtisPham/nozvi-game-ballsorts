import Phaser from 'phaser';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState, getAvailableThemes, GIFT_SHOP_ITEMS, GiftShopItem, getWheelSlices } from '../core/meta';
import { RemoteConfigService, APP_VERSION } from '../core/remote_config';
import { SoundManager } from '../audio/sound';
import { CORE_UI_COLORS } from '../config/ui_colors';
import { EnergyState, MAX_LIVES, REGEN_MINUTES } from '../core/energy';
import { DailyQuestState, DAILY_QUESTS } from '../core/quests';
import { AnalyticsService } from '../core/analytics';
import { getMascotOverride } from '../core/debug';
import { CapybaraMascot, resolveAvatarTexture, openAvatarPickerModal } from '../rigby/capybara_mascot';
import { getScreenLayout } from './layout';
import { CampfireFlame } from '../ui/campfire_flame';
import { getStreakFlameTier, STREAK_FLAME_TIERS } from '../core/streak';

export class HomeScene extends Phaser.Scene {
  private progression!: ProgressionState;
  private meta!: MetaState;
  private settings!: GameSettings;
  private energy!: EnergyState;
  private quests!: DailyQuestState;
  private soundMgr!: SoundManager;
  private activeModal: Phaser.GameObjects.Container | null = null;
  private coinsText!: Phaser.GameObjects.Text;
  private energyText!: Phaser.GameObjects.Text;
  private tokenCountTxt?: Phaser.GameObjects.Text;

  constructor() {
    super('HomeScene');
  }

  create(launchData?: { openTab?: 'shop' | 'events' | 'settings' }) {
    const data = StorageService.load();
    this.progression = data.progression;
    this.meta = data.meta;
    this.settings = data.settings;
    this.energy = data.energy;
    this.quests = data.quests;
    this.soundMgr = new SoundManager(this.settings.soundEnabled);

    this.cameras.main.setBackgroundColor(0x7ec4f8);
    this.buildSkyBackdrop(this.scale.height);
    this.spawnSnowfallIfThemeActive();

    const layout = getScreenLayout(this);
    const usableExtraY = Math.max(0, (layout.height - layout.safeTop - layout.safeBottom) - 1280);
    const midShift = layout.safeTop + Math.round(usableExtraY * 0.42);

    this.buildTopBar(layout.safeTop);
    this.buildTitle(midShift);
    this.buildShowcaseCard(midShift);
    this.buildPlaySection(midShift);

    if (launchData?.openTab === 'shop') {
      this.showGiftShopModal();
    } else if (launchData?.openTab === 'events') {
      this.showEventsModal();
    } else if (launchData?.openTab === 'settings') {
      this.showSettingsModal();
    }

    this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => this.refreshEnergyLabel()
    });

    RemoteConfigService.checkForUpdates(APP_VERSION).then(res => {
      if (!this.scene.isActive()) return;
      if (res.forceUpdate) {
        this.showForceUpdateModal(res.updateMessage || 'A new version is required. Please update to continue.');
      }
    });
  }

  private showForceUpdateModal(message: string) {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2).setDepth(1500);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.88);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-260, -190, 520, 380, 24);
    bg.lineStyle(2.5, 0xff5400, 0.9);
    bg.strokeRoundedRect(-260, -190, 520, 380, 24);
    m.add(bg);

    m.add(
      this.add.text(0, -130, '🔄  UPDATE REQUIRED', {
        fontFamily: 'sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#ffd166'
      }).setOrigin(0.5)
    );
    m.add(
      this.add.text(0, -25, message, {
        fontFamily: 'sans-serif',
        fontSize: '17px',
        color: '#e2e8f0',
        align: 'center',
        wordWrap: { width: 440 }
      }).setOrigin(0.5)
    );

    const btn = this.add.container(0, 110);
    const bBg = this.add.graphics();
    bBg.fillStyle(0x00e5be, 1);
    bBg.fillRoundedRect(-160, -28, 320, 56, 14);
    btn.add([
      bBg,
      this.add.text(0, 0, 'UPDATE NOW', {
        fontFamily: 'sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#062620'
      }).setOrigin(0.5)
    ]);
    btn.setSize(320, 56).setInteractive({ useHandCursor: true });
    btn.on('pointerdown', () => {
      window.location.reload();
    });
    m.add(btn);
    this.activeModal = m;
  }

  private refreshEnergyLabel() {
    if (!this.energyText) return;
    this.energy.sync();
    const label = this.energy.lives >= MAX_LIVES
      ? `⚡ ${this.energy.lives}`
      : `⚡ ${this.energy.lives} (${this.energy.formatCountdown()})`;
    this.energyText.setText(label);
  }

  private tryLaunchGame(level: number, dailyDate: string = '') {
    if (!this.energy.hasLife()) {
      this.showOutOfLivesModal();
      return;
    }
    this.scene.start('GameScene', dailyDate ? { level, dailyDate } : { level });
  }

  private buildSkyBackdrop(height: number) {
    const g = this.add.graphics().setDepth(-5);
    const stops = [
      { y: 0, h: Math.round(height * 0.25), col: 0x529ae8 },
      { y: Math.round(height * 0.2), h: Math.round(height * 0.3), col: 0x7bc2f7 },
      { y: Math.round(height * 0.45), h: Math.round(height * 0.32), col: 0xbde2fc },
      { y: Math.round(height * 0.72), h: Math.round(height * 0.32), col: 0xf3e7d6 }
    ];
    stops.forEach(s => {
      g.fillStyle(s.col, 1);
      g.fillRect(0, s.y, 720, s.h);
    });

    // Soft blended sky bands for smooth transition
    const bands = 24;
    const cTop = Phaser.Display.Color.ValueToColor(0x4d94e6);
    const cMid = Phaser.Display.Color.ValueToColor(0xa6dafc);
    const cBot = Phaser.Display.Color.ValueToColor(0xf4e8d7);
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const colObj = t < 0.55
        ? Phaser.Display.Color.Interpolate.ColorWithColor(cTop, cMid, 100, (t / 0.55) * 100)
        : Phaser.Display.Color.Interpolate.ColorWithColor(cMid, cBot, 100, ((t - 0.55) / 0.45) * 100);
      const hex = Phaser.Display.Color.GetColor(colObj.r, colObj.g, colObj.b);
      const by = Math.floor((i * height) / bands);
      const bh = Math.ceil(height / bands) + 2;
      g.fillStyle(hex, 1);
      g.fillRect(0, by, 720, bh);
    }

    // Soft sunlit halo & fluffy pastel clouds
    g.fillStyle(0xfff9eb, 0.35);
    g.fillCircle(590, 195, 110);
    g.fillStyle(0xffffff, 0.45);
    g.fillCircle(590, 195, 62);

    const drawCloud = (cx: number, cy: number, s: number, alpha: number) => {
      g.fillStyle(0xffffff, alpha);
      g.fillCircle(cx, cy, 34 * s);
      g.fillCircle(cx - 32 * s, cy + 8 * s, 26 * s);
      g.fillCircle(cx + 34 * s, cy + 8 * s, 28 * s);
      g.fillRoundedRect(cx - 48 * s, cy + 4 * s, 96 * s, 26 * s, 13 * s);
    };
    drawCloud(130, 210, 1.05, 0.72);
    drawCloud(560, 290, 0.85, 0.65);
    drawCloud(170, 560, 0.75, 0.48);
    drawCloud(585, 650, 0.9, 0.52);

    // Subtle warm hill silhouette near bottom
    g.fillStyle(0xeadbc8, 0.65);
    g.fillEllipse(180, height - 120, 540, 220);
    g.fillStyle(0xe5d3bc, 0.72);
    g.fillEllipse(560, height - 105, 560, 230);
  }

  private buildTopBar(safeTop: number = 0) {
    const g = this.add.graphics();

    // Compact Circular Avatar Icon (left, no long name text)
    g.fillStyle(0xfffdf8, 0.98);
    g.fillCircle(56, 56 + safeTop, 32);
    g.lineStyle(2.5, 0xe5d4be, 1);
    g.strokeCircle(56, 56 + safeTop, 32);
    const avKey = resolveAvatarTexture(this, this.settings.avatarId);
    let avImg: Phaser.GameObjects.Image | null = null;
    if (avKey) {
      avImg = this.add.image(56, 54 + safeTop, avKey).setDisplaySize(48, 48);
    } else {
      this.add.text(56, 54 + safeTop, '🐧', { fontSize: '30px' }).setOrigin(0.5);
    }
    const avZone = this.add.zone(56, 56 + safeTop, 70, 70).setInteractive({ useHandCursor: true });
    avZone.on('pointerdown', () => {
      this.soundMgr.playSelect();
      if (this.activeModal) {
        this.activeModal.destroy();
        this.activeModal = null;
      }
      this.activeModal = openAvatarPickerModal(this, this.settings.avatarId, (chosenId, texKey) => {
        this.settings.avatarId = chosenId;
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        if (avImg && this.textures.exists(texKey)) {
          avImg.setTexture(texKey).setDisplaySize(48, 48);
        }
        this.soundMgr.playCollect();
        this.activeModal = null;
      });
    });

    // Lv badge tucked at bottom of avatar
    g.fillStyle(0xf59e0b, 1);
    g.fillRoundedRect(24, 76 + safeTop, 64, 24, 12);
    this.add.text(56, 88 + safeTop, `Lv.${this.progression.current_level}`, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#1e1b18'
    }).setOrigin(0.5);

    // Lives / Energy Pill
    g.fillStyle(0xfffdf8, 0.96);
    g.fillRoundedRect(108, 27 + safeTop, 174, 58, 29);
    g.lineStyle(1.5, 0xe5d4be, 1);
    g.strokeRoundedRect(108, 27 + safeTop, 174, 58, 29);
    this.energyText = this.add.text(195, 56 + safeTop, '⚡ 5', {
      fontFamily: 'sans-serif',
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#16a34a'
    }).setOrigin(0.5);
    this.refreshEnergyLabel();

    // Coins Pill
    g.fillStyle(0xfffdf8, 0.96);
    g.fillRoundedRect(298, 27 + safeTop, 224, 58, 29);
    g.lineStyle(1.5, 0xe5d4be, 1);
    g.strokeRoundedRect(298, 27 + safeTop, 224, 58, 29);
    this.add.text(330, 56 + safeTop, '🪙', { fontSize: '25px' }).setOrigin(0.5);
    this.coinsText = this.add.text(406, 56 + safeTop, this.meta.coins.toLocaleString('en-US'), {
      fontFamily: 'sans-serif',
      fontSize: '23px',
      fontStyle: 'bold',
      color: '#8b5a3c'
    }).setOrigin(0.5);
    g.fillStyle(0x22c55e, 1);
    g.fillCircle(494, 56 + safeTop, 17);
    this.add.text(494, 55 + safeTop, '+', { fontSize: '22px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5);

    // Compact Circular Settings Button (top-right, just like casual mobile games)
    const setBtn = this.add.container(660, 56 + safeTop);
    const sBg = this.add.graphics();
    sBg.fillStyle(0x8c7051, 0.14);
    sBg.fillCircle(0, 3, 29);
    sBg.fillStyle(0xfffdf8, 0.98);
    sBg.fillCircle(0, 0, 29);
    sBg.lineStyle(1.5, 0xe5d4be, 1);
    sBg.strokeCircle(0, 0, 29);
    const sIc = this.add.text(0, 0, '⚙️', { fontSize: '28px' }).setOrigin(0.5);
    setBtn.add([sBg, sIc]);
    setBtn.setSize(62, 62).setInteractive({ useHandCursor: true });
    setBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.showSettingsModal();
    });
  }

  private buildTitle(yOffset: number = 0) {
    this.add.text(360, 160 + yOffset, 'BALL SORT', {
      fontFamily: 'sans-serif',
      fontSize: '58px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#2c5d9e',
      strokeThickness: 8
    }).setOrigin(0.5);
  }

  private showDailyQuestsModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2).setDepth(1000);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.84);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161f30, 0.98);
    bg.fillRoundedRect(-295, -280, 590, 560, 24);
    bg.lineStyle(2, 0xffd166, 0.85);
    bg.strokeRoundedRect(-295, -280, 590, 560, 24);
    m.add(bg);

    m.add(
      this.add.text(0, -225, '📋  DAILY QUESTS', {
        fontFamily: 'sans-serif',
        fontSize: '28px',
        fontStyle: 'bold',
        color: '#ffd166'
      }).setOrigin(0.5)
    );

    const isWinter = this.meta.getTheme().id === 'christmas';
    const tokenIcon = isWinter ? '❄️' : '🍊';

    DAILY_QUESTS.forEach((q, idx) => {
      const y = -125 + idx * 124;
      const cur = Math.min(q.target, this.quests.progress[q.kind] || 0);
      const completed = this.quests.isCompleted(q);
      const claimed = this.quests.isClaimed(q.id);

      const card = this.add.graphics();
      card.fillStyle(0x0f1624, 1);
      card.fillRoundedRect(-260, y - 48, 520, 98, 16);
      card.lineStyle(1.5, claimed ? 0x2a3854 : completed ? 0x00f5d4 : 0x283652, 1);
      card.strokeRoundedRect(-260, y - 48, 520, 98, 16);
      m.add(card);

      m.add(
        this.add.text(-236, y - 22, q.title, {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0, 0.5)
      );

      const rewardParts = [`🪙+${q.rewardCoins}`];
      if (q.rewardHints) rewardParts.push(`💡+${q.rewardHints}`);
      if (q.rewardShuffles) rewardParts.push(`🔀+${q.rewardShuffles}`);
      if (q.rewardTokens) rewardParts.push(`${tokenIcon}+${q.rewardTokens}`);

      m.add(
        this.add.text(-236, y + 14, `Progress: ${cur}/${q.target}   ·   ${rewardParts.join('  ')}`, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          color: '#94a3b8'
        }).setOrigin(0, 0.5)
      );

      const btn = this.add.container(182, y);
      const btnBg = this.add.graphics();
      const btnColor = claimed ? 0x2a3854 : completed ? 0x00e5be : 0x1e293b;
      btnBg.fillStyle(btnColor, 1);
      btnBg.fillRoundedRect(-62, -22, 124, 44, 12);
      const btnLabel = claimed ? 'CLAIMED' : completed ? 'CLAIM' : `${cur}/${q.target}`;
      const btnTxt = this.add.text(0, 0, btnLabel, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: claimed ? '#94a3b8' : completed ? '#042a22' : '#cbd5e1'
      }).setOrigin(0.5);
      btn.add([btnBg, btnTxt]);
      if (completed && !claimed) {
        btn.setSize(124, 44).setInteractive({ useHandCursor: true });
        btn.on('pointerdown', () => {
          const res = this.quests.claim(q.id, this.meta, isWinter);
          if (res) {
            AnalyticsService.log('quest_claimed', { questId: q.id });
            StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
            this.soundMgr.playCollect();
            this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
            this.showDailyQuestsModal();
          }
        });
      }
      m.add(btn);
    });

    const closeBtn = this.add.text(0, 236, '✕ CLOSE', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#cbd5e1'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      if (this.activeModal) {
        this.activeModal.destroy();
        this.activeModal = null;
      }
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private buildShowcaseCard(yOffset: number = 0) {
    const flameTier = getStreakFlameTier(this.meta.winStreak);

    // Minimalist spotlight behind the animated Capybara & cozy Streak Campfire
    const g = this.add.graphics();
    g.fillStyle(0xfffdf8, 0.72);
    g.fillCircle(360, 358 + yOffset, 134);
    if (flameTier.tier > 0) {
      g.fillStyle(flameTier.glowInt, 0.08 + flameTier.tier * 0.025);
      g.fillCircle(360, 358 + yOffset, 130);
    }
    g.lineStyle(flameTier.tier > 0 ? 2.5 : 2, flameTier.tier > 0 ? flameTier.colorInt : 0xe5d4be, 0.85);
    g.strokeCircle(360, 358 + yOffset, 134);

    let cozyBubble: Phaser.GameObjects.Container | null = null;
    let bubbleTimer: Phaser.Time.TimerEvent | null = null;

    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    const homeMascot = new CapybaraMascot(this, 396, 466 + yOffset, 196, 5, outfit, true, () => {
      this.soundMgr.enabled = this.settings.soundEnabled;
      this.soundMgr.playJingle();
    });

    const showCozyBubble = () => {
      if (cozyBubble) {
        cozyBubble.destroy();
        cozyBubble = null;
      }
      if (bubbleTimer) {
        bubbleTimer.remove(false);
        bubbleTimer = null;
      }
      const quotes: Record<number, string> = {
        0: 'Lạnh quá... nhóm lửa nhé! 🪵',
        1: 'Ấm quá~ 🔥',
        2: 'Lửa cháy thích quá! ✨',
        3: 'Lửa lớn quá! Ấm ghê~ 🔥',
        4: 'Lửa huyền thoại rực rỡ! 💙'
      };
      const quote = quotes[flameTier.tier] ?? 'Ấm quá~ 🔥';
      const bCont = this.add.container(396, 236 + yOffset).setDepth(25);
      const bTxt = this.add.text(0, -2, quote, {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#5c3a21'
      }).setOrigin(0.5);
      const subHint = this.add.text(0, 16, 'Chạm lửa lần nữa để xem 5 cấp', {
        fontFamily: 'sans-serif',
        fontSize: '11px',
        color: '#8c6244'
      }).setOrigin(0.5);
      const bw = Math.max(bTxt.width, subHint.width) + 28;
      const bBg = this.add.graphics();
      bBg.fillStyle(0xfffdf8, 0.97);
      bBg.fillRoundedRect(-bw / 2, -24, bw, 52, 16);
      bBg.lineStyle(1.5, flameTier.tier > 0 ? flameTier.colorInt : 0xe5d4be, 0.95);
      bBg.strokeRoundedRect(-bw / 2, -24, bw, 52, 16);
      bCont.add([bBg, bTxt, subHint]);
      bCont.setScale(0.7).setAlpha(0);
      this.tweens.add({
        targets: bCont,
        scale: 1,
        alpha: 1,
        y: 228 + yOffset,
        duration: 200,
        ease: 'Back.easeOut'
      });
      cozyBubble = bCont;
      bubbleTimer = this.time.delayedCall(2400, () => {
        if (!cozyBubble) return;
        const target = cozyBubble;
        cozyBubble = null;
        bubbleTimer = null;
        this.tweens.add({
          targets: target,
          alpha: 0,
          y: target.y - 10,
          duration: 220,
          onComplete: () => target.destroy()
        });
      });
    };

    // Cozy Campfire beside Capybara (small embers at 1-2 streak -> big blazing hearth at higher streak)
    new CampfireFlame(this, 286, 444 + yOffset, this.meta.winStreak, {
      scale: 0.92,
      depth: 6,
      showBadge: true,
      interactive: true,
      onTap: () => {
        this.soundMgr.enabled = this.settings.soundEnabled;
        if (cozyBubble) {
          cozyBubble.destroy();
          cozyBubble = null;
          if (bubbleTimer) {
            bubbleTimer.remove(false);
            bubbleTimer = null;
          }
          this.soundMgr.playSelect();
          this.showStreakCampfireModal();
          return;
        }
        this.soundMgr.playFlameIgnite();
        homeMascot.react('cheer', false);
        showCozyBubble();
      }
    });

    // 4 compact circular icon buttons flanking the mascot (replaces both footer bar & 3 wide pills)
    const activeTokenStr = () =>
      this.meta.getTheme().id === 'christmas'
        ? `❄️${this.meta.snowflakes}`
        : `🍊${this.meta.yuzu}`;

    const makeCircleBtn = (
      x: number,
      y: number,
      icon: string,
      label: string,
      fill: number,
      stroke: number,
      onClick: () => void,
      hasDot: boolean = false
    ) => {
      const cont = this.add.container(x, y);
      const bg = this.add.graphics();
      bg.fillStyle(0x8c7051, 0.14);
      bg.fillCircle(0, 4, 34);
      bg.fillStyle(fill, 0.97);
      bg.fillCircle(0, 0, 34);
      bg.lineStyle(2, stroke, 1);
      bg.strokeCircle(0, 0, 34);
      cont.add(bg);

      cont.add(this.add.text(0, -1, icon, { fontSize: '30px' }).setOrigin(0.5));
      const lb = this.add.text(0, 48, label, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#6e472b'
      }).setOrigin(0.5);
      cont.add(lb);

      if (hasDot) {
        const dot = this.add.circle(24, -24, 7, 0xef4444, 1);
        cont.add(dot);
      }

      cont.setSize(76, 94).setInteractive({ useHandCursor: true });
      cont.on('pointerdown', () => {
        this.soundMgr.playSelect();
        onClick();
      });
      return lb;
    };

    makeCircleBtn(
      76,
      304 + yOffset,
      '📋',
      'Quests',
      0xfffdf8,
      0xe5d4be,
      () => this.showDailyQuestsModal(),
      Boolean(this.quests && this.quests.hasClaimable())
    );

    this.tokenCountTxt = makeCircleBtn(
      76,
      432 + yOffset,
      '🎁',
      activeTokenStr(),
      0xfffdf8,
      0xe5d4be,
      () => this.showGiftShopModal()
    );

    makeCircleBtn(644, 304 + yOffset, '🎡', 'Spin', 0xfcd34d, 0xf59e0b, () => {
      this.showDailySpinModal(() => {
        this.tokenCountTxt?.setText(activeTokenStr());
      });
    });

    makeCircleBtn(644, 432 + yOffset, '🎨', 'Skins', 0xfffdf8, 0xe5d4be, () => {
      this.showSkinSelectorModal();
    });
  }

  private showStreakCampfireModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }

    const tierInfo = getStreakFlameTier(this.meta.winStreak);
    const m = this.add.container(360, this.scale.height / 2).setDepth(1200);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-265, -310, 530, 620, 26);
    bg.lineStyle(2, tierInfo.colorInt, 0.85);
    bg.strokeRoundedRect(-265, -310, 530, 620, 26);
    m.add(bg);

    m.add(
      this.add.text(0, -264, `🔥  ${tierInfo.name.toUpperCase()}`, {
        fontFamily: 'sans-serif',
        fontSize: '23px',
        fontStyle: 'bold',
        color: tierInfo.colorHex
      }).setOrigin(0.5)
    );

    const previewFire = new CampfireFlame(this, 0, -150, this.meta.winStreak, {
      scale: 1.35,
      depth: 1201,
      showBadge: false
    });
    m.add(previewFire.container);

    const nextText = tierInfo.nextThreshold !== null
      ? `Thắng thêm ${tierInfo.nextThreshold - this.meta.winStreak} ván để lên cấp tiếp theo`
      : 'Bạn đã đạt cấp ngọn lửa tối đa!';
    m.add(
      this.add.text(0, -76, `${tierInfo.description}\nChuỗi hiện tại: ${this.meta.winStreak}  ·  Kỷ lục: ${this.meta.bestStreak}\n${nextText}`, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        color: '#cbd5e1',
        align: 'center',
        lineSpacing: 6,
        wordWrap: { width: 460 }
      }).setOrigin(0.5)
    );

    // 5-tier roadmap list
    STREAK_FLAME_TIERS.forEach((t, idx) => {
      const rowY = 6 + idx * 46;
      const isCurrent = t.tier === tierInfo.tier;
      const isUnlocked = this.meta.winStreak >= t.minStreak;
      const rangeStr = t.nextThreshold !== null
        ? (t.minStreak === 0 ? '0' : `${t.minStreak}–${t.nextThreshold - 1}`)
        : `${t.minStreak}+`;

      const rowG = this.add.graphics();
      rowG.fillStyle(isCurrent ? 0x223049 : 0x121824, 1);
      rowG.fillRoundedRect(-225, rowY - 18, 450, 38, 12);
      if (isCurrent) {
        rowG.lineStyle(1.5, t.colorInt, 0.9);
        rowG.strokeRoundedRect(-225, rowY - 18, 450, 38, 12);
      }
      m.add(rowG);

      m.add(
        this.add.text(-206, rowY, `${isUnlocked ? '🔥' : '🪵'}  Cấp ${t.tier}: ${t.name}`, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          fontStyle: isCurrent ? 'bold' : 'normal',
          color: isCurrent ? t.colorHex : isUnlocked ? '#e2e8f0' : '#64748b'
        }).setOrigin(0, 0.5)
      );
      m.add(
        this.add.text(206, rowY, `${rangeStr} ván`, {
          fontFamily: 'sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: isCurrent ? t.colorHex : '#94a3b8'
        }).setOrigin(1, 0.5)
      );
    });

    const closeBtn = this.add.text(0, 266, '✕ ĐÓNG', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#cbd5e1'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      if (this.activeModal) {
        this.activeModal.destroy();
        this.activeModal = null;
      }
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private buildPlaySection(yOffset: number = 0) {
    const layout = getScreenLayout(this);
    const badge = this.progression.getBadge();
    const diffStr = badge === 'VERY_HARD' ? 'Very Hard' : badge === 'HARD' ? 'Hard' : 'Normal';

    const playY = Math.max(660 + yOffset, layout.height - layout.safeBottom - 220);

    // 1. Primary Hero Play Button (centered, bold & clean)
    const playBtn = this.add.container(360, playY);
    const pBg = this.add.graphics();
    pBg.fillStyle(0x15803d, 1);
    pBg.fillRoundedRect(-280, -44, 560, 94, 26);
    pBg.fillStyle(0x22c55e, 1);
    pBg.fillRoundedRect(-280, -48, 560, 88, 26);
    playBtn.add(pBg);

    const playTitle = this.add.text(0, -14, `▶  PLAY LEVEL ${this.progression.current_level}`, {
      fontFamily: 'sans-serif',
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    const playSub = this.add.text(0, 18, `Difficulty: ${diffStr}`, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#dcfce7'
    }).setOrigin(0.5);

    playBtn.add([playTitle, playSub]);
    playBtn.setSize(560, 94).setInteractive({ useHandCursor: true });
    playBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.tryLaunchGame(this.progression.current_level);
    });

    // 2. Secondary compact row: Daily Challenge & Map
    const today = new Date().toISOString().slice(0, 10);
    const dailyDone = this.meta.isDailyCompleted(today);
    const rowY = playY + 96;

    const dailyBtn = this.add.container(215, rowY);
    const dBg = this.add.graphics();
    dBg.fillStyle(dailyDone ? 0xfffdf8 : 0xfcd34d, 1);
    dBg.fillRoundedRect(-135, -30, 270, 60, 20);
    dBg.lineStyle(1.5, dailyDone ? 0xe5d4be : 0xf59e0b, 1);
    dBg.strokeRoundedRect(-135, -30, 270, 60, 20);
    const dailyTxt = this.add.text(0, 0, dailyDone ? '📅 DAILY  ✅' : '📅 DAILY (+50🪙)', {
      fontFamily: 'sans-serif',
      fontSize: '17px',
      fontStyle: 'bold',
      color: dailyDone ? '#16a34a' : '#5c3a21'
    }).setOrigin(0.5);
    dailyBtn.add([dBg, dailyTxt]);
    dailyBtn.setSize(270, 60).setInteractive({ useHandCursor: true });
    dailyBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.tryLaunchGame(15, today);
    });

    const mapBtn = this.add.container(505, rowY);
    const mBg = this.add.graphics();
    mBg.fillStyle(0xfffdf8, 0.96);
    mBg.fillRoundedRect(-135, -30, 270, 60, 20);
    mBg.lineStyle(1.5, 0xe5d4be, 1);
    mBg.strokeRoundedRect(-135, -30, 270, 60, 20);
    const mapTxt = this.add.text(0, 0, `🧭 MAP (Lv.${this.progression.current_level})`, {
      fontFamily: 'sans-serif',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#6e472b'
    }).setOrigin(0.5);
    mapBtn.add([mBg, mapTxt]);
    mapBtn.setSize(270, 60).setInteractive({ useHandCursor: true });
    mapBtn.on('pointerdown', () => {
      this.soundMgr.playSelect();
      this.scene.start('MapScene');
    });
  }

  private buildSideIcons() {
    // 2 compact floating side icon buttons (Left: Gift Exchange Shop, Right: Skins)
    const sideBtns = [
      {
        x: 68,
        y: 196,
        icon: '🎁',
        label: 'Gift',
        badgeCol: 0xe63946,
        action: () =>
          this.showGiftShopModal(() => {
            const txt =
              this.meta.getTheme().id === 'christmas'
                ? `❄️ ${this.meta.snowflakes} Snowflakes`
                : `🍊 ${this.meta.yuzu} Yuzu`;
            this.tokenCountTxt?.setText(txt);
          })
      },
      { x: 652, y: 196, icon: '🎨', label: 'Skins', badgeCol: 0x00bbf9, action: () => this.showSkinSelectorModal() }
    ];

    sideBtns.forEach(sb => {
      const cont = this.add.container(sb.x, sb.y);
      const bg = this.add.graphics();
      bg.fillStyle(0x161f30, 0.96);
      bg.fillCircle(0, 0, 38);
      bg.lineStyle(2.5, sb.badgeCol, 0.88);
      bg.strokeCircle(0, 0, 38);
      cont.add(bg);

      const ic = this.add.text(0, -2, sb.icon, { fontSize: '32px' }).setOrigin(0.5);
      const lb = this.add.text(0, 48, sb.label, {
        fontFamily: 'sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#a8dadc'
      }).setOrigin(0.5);
      cont.add([ic, lb]);

      // Small notification dot
      const dot = this.add.circle(26, -26, 7, sb.badgeCol, 1);
      cont.add(dot);

      cont.setSize(88, 96).setInteractive({ useHandCursor: true });
      cont.on('pointerdown', () => {
        this.soundMgr.playSelect();
        sb.action();
      });
    });
  }

  private showGiftShopModal(onUpdate?: () => void) {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }

    const isWinter = this.meta.getTheme().id === 'christmas';
    const activeCurrency: 'snowflake' | 'yuzu' = isWinter ? 'snowflake' : 'yuzu';
    const visibleItems = GIFT_SHOP_ITEMS.filter(it => it.currency === activeCurrency);

    const m = this.add.container(360, this.scale.height / 2).setDepth(1200);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-300, -310, 600, 620, 26);
    bg.lineStyle(2.5, 0x00f5d4, 0.8);
    bg.strokeRoundedRect(-300, -310, 600, 620, 26);
    m.add(bg);

    m.add(
      this.add.text(0, -264, isWinter ? '❄️  WINTER GIFT SHOP' : '🍊  YUZU GIFT SHOP', {
        fontFamily: 'sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#ffd166'
      }).setOrigin(0.5)
    );

    const balLabel = isWinter ? `❄️ Snowflakes: ${this.meta.snowflakes}` : `🍊 Yuzu: ${this.meta.yuzu}`;
    const balTxt = this.add.text(0, -222, balLabel, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#e2e8f0'
    }).setOrigin(0.5);
    m.add(balTxt);

    visibleItems.forEach((item: GiftShopItem, idx: number) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = col === 0 ? -140 : 140;
      const cy = -95 + row * 155;
      const isOwned = !item.repeatable && this.meta.claimedGifts.includes(item.id);
      const canBuy = this.meta.canClaimGift(item);
      const curIcon = item.currency === 'snowflake' ? '❄️' : '🍊';

      const card = this.add.container(cx, cy);
      const cg = this.add.graphics();
      cg.fillStyle(isOwned ? 0x1e2b29 : 0x121824, 1);
      cg.fillRoundedRect(-128, -60, 256, 124, 16);
      cg.lineStyle(2, canBuy ? 0x00f5d4 : isOwned ? 0x3ba55d : 0x2c374f, 1);
      cg.strokeRoundedRect(-128, -60, 256, 124, 16);
      card.add(cg);

      card.add(this.add.text(-94, -18, item.icon, { fontSize: '32px' }).setOrigin(0.5));
      card.add(
        this.add.text(-58, -22, item.title, {
          fontFamily: 'sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#ffffff'
        }).setOrigin(0, 0.5)
      );

      const btnLabel = isOwned ? '✓ OWNED' : `Exchange ${item.cost} ${curIcon}`;
      const bBg = this.add.graphics();
      bBg.fillStyle(isOwned ? 0x2c3a37 : canBuy ? 0x00e5be : 0x2b364a, 1);
      bBg.fillRoundedRect(-108, 14, 216, 36, 10);
      const bTxt = this.add.text(0, 32, btnLabel, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: isOwned ? '#6ee7b7' : canBuy ? '#062620' : '#8b9ab0'
      }).setOrigin(0.5);
      card.add([bBg, bTxt]);

      if (canBuy) {
        card.setSize(256, 124).setInteractive({ useHandCursor: true });
        card.on('pointerdown', () => {
          if (!this.meta.claimGift(item)) return;
          if (item.rewardType === 'lives') {
            this.energy.addLives(Number(item.rewardValue));
          }
          StorageService.save(this.progression, this.meta, this.settings, this.energy);
          this.soundMgr.playCollect();
          this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
          this.refreshEnergyLabel();
          onUpdate?.();
          this.showGiftShopModal(onUpdate);
        });
      }
      m.add(card);
    });

    const closeBtn = this.add
      .text(0, 258, '✕ CLOSE', {
        fontFamily: 'sans-serif',
        fontSize: '20px',
        fontStyle: 'bold',
        color: '#cbd5e1'
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      m.destroy();
      this.activeModal = null;
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private showDailySpinModal(onUpdate?: () => void) {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }

    const isWinter = this.meta.getTheme().id === 'christmas';
    const slices = getWheelSlices(isWinter);
    const today = new Date().toISOString().slice(0, 10);
    if (this.meta.extraSpinsDate !== today) {
      this.meta.extraSpinsDate = today;
      this.meta.extraSpinsToday = 0;
    }

    const m = this.add.container(360, this.scale.height / 2).setDepth(1200);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.84);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-295, -395, 590, 790, 28);
    bg.lineStyle(2.5, 0xf6d365, 0.85);
    bg.strokeRoundedRect(-295, -395, 590, 790, 28);
    m.add(bg);

    m.add(
      this.add.text(0, -350, isWinter ? '🎡  WINTER DAILY SPIN' : '🎡  YUZU DAILY SPIN', {
        fontFamily: 'sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#ffd166'
      }).setOrigin(0.5)
    );

    // Wheel Container
    const wheel = this.add.container(0, -55);
    const wg = this.add.graphics();
    const radius = 195;
    const n = slices.length;
    const sliceDeg = 360 / n;

    // Outer chunky rim
    wg.fillStyle(0x0d131f, 1);
    wg.fillCircle(0, 0, radius + 12);
    wg.lineStyle(4, 0xf6d365, 0.95);
    wg.strokeCircle(0, 0, radius + 10);

    slices.forEach((sl, idx) => {
      // Center slice 0 at -90 deg (12 o'clock) when wheel.angle === 0
      const startDeg = -90 - sliceDeg / 2 + idx * sliceDeg;
      const endDeg = startDeg + sliceDeg;
      const startRad = Phaser.Math.DegToRad(startDeg);
      const endRad = Phaser.Math.DegToRad(endDeg);

      wg.fillStyle(sl.color, 1);
      wg.beginPath();
      wg.moveTo(0, 0);
      wg.arc(0, 0, radius, startRad, endRad, false);
      wg.closePath();
      wg.fillPath();

      wg.lineStyle(3, 0x161b26, 1);
      wg.beginPath();
      wg.moveTo(0, 0);
      wg.arc(0, 0, radius, startRad, endRad, false);
      wg.closePath();
      wg.strokePath();
    });
    wheel.add(wg);

    slices.forEach((sl, idx) => {
      const midDeg = -90 + idx * sliceDeg;
      const midRad = Phaser.Math.DegToRad(midDeg);
      const lx = Math.cos(midRad) * (radius * 0.62);
      const ly = Math.sin(midRad) * (radius * 0.62);
      const txt = this.add.text(lx, ly, sl.label, {
        fontFamily: 'sans-serif',
        fontSize: sl.label.length > 7 ? '13px' : '15px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#111722',
        strokeThickness: 4
      }).setOrigin(0.5);
      txt.setAngle(midDeg + 90);
      wheel.add(txt);
    });

    // Center hub
    const hub = this.add.graphics();
    hub.fillStyle(0xf6d365, 1);
    hub.fillCircle(0, 0, 34);
    hub.lineStyle(4, 0x3b2606, 1);
    hub.strokeCircle(0, 0, 34);
    wheel.add(hub);
    wheel.add(this.add.text(0, 0, isWinter ? '❄️' : '🍊', { fontSize: '24px' }).setOrigin(0.5));
    m.add(wheel);

    // Top 12-o'clock Pointer
    const ptr = this.add.graphics();
    ptr.fillStyle(0xff5400, 1);
    ptr.fillTriangle(-16, -268, 16, -268, 0, -234);
    ptr.lineStyle(3, 0xffffff, 0.9);
    ptr.strokeTriangle(-16, -268, 16, -268, 0, -234);
    m.add(ptr);

    const resultTxt = this.add.text(0, 178, 'Drag & flick the wheel left/right or tap SPIN!', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: '#a8dadc'
    }).setOrigin(0.5);
    m.add(resultTxt);

    const spinsLeftTxt = this.add.text(0, 206, '', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#94a3b8'
    }).setOrigin(0.5);
    m.add(spinsLeftTxt);

    const spinActionBtn = this.add.container(0, 260);
    const sbBg = this.add.graphics();
    const sbTxt = this.add.text(0, 0, '', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#062620'
    }).setOrigin(0.5);
    spinActionBtn.add([sbBg, sbTxt]);
    spinActionBtn.setSize(380, 62).setInteractive({ useHandCursor: true });

    let isSpinning = false;
    const refreshSpinBtn = () => {
      const remMs = this.meta.getFreeSpinRemainingMs(Date.now());
      const freeLeft = remMs === 0;
      const canExtra = !freeLeft && this.meta.extraSpinsToday < 2 && this.meta.coins >= 50;
      spinsLeftTxt.setText(`Free Spins: ${freeLeft ? 1 : 0}`);
      sbBg.clear();
      if (freeLeft) {
        sbBg.fillStyle(0x00e5be, 1);
        sbTxt.setText('🎡  FREE SPIN!').setColor('#062620');
      } else if (canExtra) {
        sbBg.fillStyle(0xf6d365, 1);
        sbTxt.setText('🎡  SPIN AGAIN (50 🪙)').setColor('#3b2606');
      } else {
        sbBg.fillStyle(0x3a455d, 1);
        sbTxt.setText('COME BACK TOMORROW').setColor('#cbd5e1');
      }
      sbBg.fillRoundedRect(-190, -31, 380, 62, 16);
    };
    refreshSpinBtn();

    const closeSpinModal = () => {
      this.input.off('pointermove', onWheelMove);
      this.input.off('pointerup', onWheelUp);
      m.destroy();
      this.activeModal = null;
    };

    const awardSpinResult = (finalAngle: number) => {
      isSpinning = false;
      const norm = ((360 - (finalAngle % 360)) % 360 + 360) % 360;
      const winIdx = Math.round(norm / sliceDeg) % n;
      const prize = slices[winIdx];
      if (prize.coins) this.meta.coins += prize.coins;
      if (prize.lives) this.energy.addLives(prize.lives);
      if (prize.hints) this.meta.hints += prize.hints;
      if (prize.extraTubes) this.meta.extraTubes += prize.extraTubes;
      if (prize.eventToken) {
        if (isWinter) this.meta.snowflakes += prize.eventToken;
        else this.meta.yuzu += prize.eventToken;
      }
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
      this.refreshEnergyLabel();
      onUpdate?.();
      this.soundMgr.playCollect();
      refreshSpinBtn();

      // Dimmed spotlight overlay emphasizing the reward; tap anywhere to close the spin wheel
      const rewardOverlay = this.add.container(0, 0);
      const dim = this.add.graphics();
      dim.fillStyle(0x000000, 0.8);
      dim.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
      rewardOverlay.add(dim);

      const card = this.add.container(0, -20);
      const cg = this.add.graphics();
      cg.fillStyle(0xf6d365, 0.18);
      cg.fillCircle(0, 0, 165);
      cg.fillStyle(0x1b2232, 0.98);
      cg.fillRoundedRect(-210, -140, 420, 280, 26);
      cg.lineStyle(3.5, 0xf6d365, 1);
      cg.strokeRoundedRect(-210, -140, 420, 280, 26);
      card.add(cg);

      card.add(
        this.add.text(0, -88, '🎉  REWARD CLAIMED!  🎉', {
          fontFamily: 'sans-serif',
          fontSize: '20px',
          fontStyle: 'bold',
          color: '#ffd166'
        }).setOrigin(0.5)
      );
      card.add(
        this.add.text(0, 4, prize.label, {
          fontFamily: 'sans-serif',
          fontSize: '40px',
          fontStyle: 'bold',
          color: '#00f5d4'
        }).setOrigin(0.5)
      );
      card.add(
        this.add.text(0, 96, 'Tap anywhere to continue', {
          fontFamily: 'sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#cbd5e1'
        }).setOrigin(0.5)
      );

      card.setScale(0.5);
      this.tweens.add({
        targets: card,
        scale: 1,
        duration: 280,
        ease: 'Back.easeOut'
      });

      rewardOverlay.add(card);
      const tapZone = this.add.zone(0, 0, 720, 1280).setInteractive({ useHandCursor: true });
      tapZone.on('pointerdown', () => {
        this.soundMgr.playSelect();
        closeSpinModal();
      });
      rewardOverlay.add(tapZone);
      m.add(rewardOverlay);
    };

    const launchWheelSpin = (velocityDegPerSec: number) => {
      const freeLeft = this.meta.getFreeSpinRemainingMs(Date.now()) === 0;
      const canExtra = !freeLeft && this.meta.extraSpinsToday < 2 && this.meta.coins >= 50;
      if (!freeLeft && !canExtra) {
        this.soundMgr.playInvalid();
        return;
      }
      if (freeLeft) {
        this.meta.lastFreeSpinAt = Date.now();
        this.meta.lastFreeSpinDate = today;
      } else {
        this.meta.coins -= 50;
        this.meta.extraSpinsToday += 1;
        this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
      }

      isSpinning = true;
      this.soundMgr.playSelect();
      resultTxt.setText('Spinning...').setColor('#ffd166');

      const dir = velocityDegPerSec >= 0 ? 1 : -1;
      const speed = Phaser.Math.Clamp(Math.abs(velocityDegPerSec), 420, 1800);
      const totalSpin = dir * (360 * 4 + speed * 0.9 + Phaser.Math.Between(0, 359));
      const finalAngle = wheel.angle + totalSpin;
      const dur = Math.round(2400 + (speed / 1800) * 1100);

      this.tweens.add({
        targets: wheel,
        angle: finalAngle,
        duration: dur,
        ease: 'Cubic.easeOut',
        onComplete: () => awardSpinResult(finalAngle)
      });
    };

    // Direct touch/mouse drag-to-spin on the wheel (left or right!)
    const wheelCenterX = 360;
    const wheelCenterY = 640 - 55;
    let isDraggingWheel = false;
    let lastDragDeg = 0;
    let lastDragTime = 0;
    let dragVelocity = 0;

    const wheelHit = this.add.circle(0, 0, radius + 14, 0x000000, 0)
      .setInteractive({ useHandCursor: true });
    wheel.add(wheelHit);

    wheelHit.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (isSpinning) return;
      const freeLeft = this.meta.getFreeSpinRemainingMs(Date.now()) === 0;
      const canExtra = !freeLeft && this.meta.extraSpinsToday < 2 && this.meta.coins >= 50;
      if (!freeLeft && !canExtra) {
        this.soundMgr.playInvalid();
        return;
      }
      isDraggingWheel = true;
      lastDragDeg = Phaser.Math.RadToDeg(Math.atan2(pointer.y - wheelCenterY, pointer.x - wheelCenterX));
      lastDragTime = performance.now();
      dragVelocity = 0;
    });

    const onWheelMove = (pointer: Phaser.Input.Pointer) => {
      if (!isDraggingWheel || isSpinning) return;
      const curDeg = Phaser.Math.RadToDeg(Math.atan2(pointer.y - wheelCenterY, pointer.x - wheelCenterX));
      const delta = ((curDeg - lastDragDeg + 540) % 360) - 180;
      const now = performance.now();
      const dt = Math.max(0.008, (now - lastDragTime) / 1000);
      wheel.angle += delta;
      dragVelocity = dragVelocity * 0.4 + (delta / dt) * 0.6;
      lastDragDeg = curDeg;
      lastDragTime = now;
    };

    const onWheelUp = () => {
      if (!isDraggingWheel) return;
      isDraggingWheel = false;
      if (Math.abs(dragVelocity) >= 180) {
        launchWheelSpin(dragVelocity);
      } else {
        resultTxt.setText('Flick harder left or right to spin!').setColor('#ffd166');
      }
    };

    this.input.on('pointermove', onWheelMove);
    this.input.on('pointerup', onWheelUp);

    spinActionBtn.on('pointerdown', () => {
      if (isSpinning) return;
      launchWheelSpin(900);
    });
    m.add(spinActionBtn);

    const closeBtn = this.add
      .text(0, 344, '✕ CLOSE', {
        fontFamily: 'sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: '#cbd5e1'
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      if (isSpinning) return;
      closeSpinModal();
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private claimDailyGift() {
    this.soundMgr.playCollect();
    this.meta.coins += 50;
    StorageService.save(this.progression, this.meta, this.settings);
    this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
  }

  private buildLeagueBanner() {
    const g = this.add.graphics();
    g.fillStyle(0x161f30, 1);
    g.fillRoundedRect(32, 876, 656, 84, 20);
    g.lineStyle(1.5, 0x283652, 1);
    g.strokeRoundedRect(32, 876, 656, 84, 20);

    this.add.text(360, 918, `🔥 Win Streak: ${this.meta.winStreak}   ·   🏆 Best: ${this.meta.bestStreak}   ·   ⭐ Stars: ${this.meta.stars}`, {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
  }



  private showEventsModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2).setDepth(500);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161f30, 0.98);
    bg.fillRoundedRect(-275, -240, 550, 480, 24);
    bg.lineStyle(2, 0xf6d365, 0.85);
    bg.strokeRoundedRect(-275, -240, 550, 480, 24);
    m.add(bg);

    m.add(this.add.text(0, -190, '🎉  EVENTS & REWARDS', {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5));

    const today = new Date().toISOString().slice(0, 10);
    const dailyDone = this.meta.isDailyCompleted(today);
    const items = [
      {
        y: -95,
        title: dailyDone ? '📅 Daily Challenge (Completed ✅)' : '📅 Daily Challenge (+50 🪙)',
        sub: 'Play today’s curated challenge level',
        fill: dailyDone ? 0x1e293b : 0xf6d365,
        txtColor: dailyDone ? '#00f5d4' : '#3b2606',
        subColor: dailyDone ? '#94a3b8' : '#5c3c09',
        onClick: () => {
          this.activeModal?.destroy();
          this.activeModal = null;
          this.tryLaunchGame(15, today);
        }
      },
      {
        y: 5,
        title: '🎡 Daily Spin Wheel',
        sub: 'Spin for Coins, Boosters & Event Tokens',
        fill: 0x1e293b,
        txtColor: '#ffffff',
        subColor: '#94a3b8',
        onClick: () => this.showDailySpinModal()
      },
      {
        y: 105,
        title: '★ Daily Quests',
        sub: 'Complete goals to claim bonus rewards',
        fill: 0x1e293b,
        txtColor: '#ffd166',
        subColor: '#94a3b8',
        onClick: () => this.showDailyQuestsModal()
      }
    ];

    items.forEach(it => {
      const btn = this.add.container(0, it.y);
      const bBg = this.add.graphics();
      bBg.fillStyle(it.fill, 1);
      bBg.fillRoundedRect(-235, -38, 470, 76, 16);
      bBg.lineStyle(1.5, 0x334155, 0.9);
      bBg.strokeRoundedRect(-235, -38, 470, 76, 16);
      const t1 = this.add.text(-210, -12, it.title, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: it.txtColor
      }).setOrigin(0, 0.5);
      const t2 = this.add.text(-210, 16, it.sub, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        color: it.subColor
      }).setOrigin(0, 0.5);
      btn.add([bBg, t1, t2]);
      btn.setSize(470, 76).setInteractive({ useHandCursor: true });
      btn.on('pointerdown', () => {
        this.soundMgr.playSelect();
        it.onClick();
      });
      m.add(btn);
    });

    const closeBtn = this.add.text(0, 195, '✕ CLOSE', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#cbd5e1'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      m.destroy();
      this.activeModal = null;
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private showSettingsModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2).setDepth(500);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161f30, 0.98);
    bg.fillRoundedRect(-260, -270, 520, 540, 24);
    bg.lineStyle(2, 0x38bdf8, 0.85);
    bg.strokeRoundedRect(-260, -270, 520, 540, 24);
    m.add(bg);

    m.add(this.add.text(0, -220, '⚙️  SETTINGS', {
      fontFamily: 'sans-serif',
      fontSize: '28px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5));

    const makeToggleRow = (y: number, label: string, getVal: () => boolean, onToggle: () => void) => {
      const row = this.add.container(0, y);
      const rBg = this.add.graphics();
      rBg.fillStyle(0x0f1624, 0.95);
      rBg.fillRoundedRect(-220, -32, 440, 64, 16);
      rBg.lineStyle(1, 0x26324d, 0.9);
      rBg.strokeRoundedRect(-220, -32, 440, 64, 16);

      const lbl = this.add.text(-196, 0, label, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#e2e8f0'
      }).setOrigin(0, 0.5);

      // Animated Toggle Switch (64x34 track + sliding knob)
      const switchCont = this.add.container(166, 0);
      const track = this.add.graphics();
      const knob = this.add.graphics();
      knob.fillStyle(0xffffff, 1);
      knob.fillCircle(0, 0, 13);
      knob.fillStyle(0x000000, 0.12);
      knob.fillCircle(0, 2, 13);
      knob.fillStyle(0xffffff, 1);
      knob.fillCircle(0, 0, 13);

      const drawTrack = (on: boolean) => {
        track.clear();
        track.fillStyle(on ? 0x00e5be : 0x334155, 1);
        track.fillRoundedRect(-32, -17, 64, 34, 17);
        track.lineStyle(1.5, on ? 0x55efc4 : 0x475569, 0.9);
        track.strokeRoundedRect(-32, -17, 64, 34, 17);
      };

      const initOn = getVal();
      drawTrack(initOn);
      knob.setX(initOn ? 15 : -15);
      switchCont.add([track, knob]);

      row.add([rBg, lbl, switchCont]);
      row.setSize(440, 64).setInteractive({ useHandCursor: true });
      row.on('pointerdown', () => {
        onToggle();
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        const nowOn = getVal();
        drawTrack(nowOn);
        this.tweens.killTweensOf(knob);
        this.tweens.add({
          targets: knob,
          x: nowOn ? 15 : -15,
          duration: 130,
          ease: 'Quad.easeOut'
        });
        this.soundMgr.playSelect();
      });
      m.add(row);
    };

    makeToggleRow(-135, '🔊 Sound Effects', () => this.settings.soundEnabled, () => {
      this.settings.soundEnabled = !this.settings.soundEnabled;
      this.soundMgr.enabled = this.settings.soundEnabled;
    });

    makeToggleRow(-60, '🎵 Background Music', () => this.settings.musicEnabled !== false, () => {
      this.settings.musicEnabled = this.settings.musicEnabled === false;
      this.soundMgr.musicEnabled = this.settings.musicEnabled;
    });

    makeToggleRow(15, '👁️ Color-Blind Symbols', () => this.settings.colorBlindSymbols, () => {
      this.settings.colorBlindSymbols = !this.settings.colorBlindSymbols;
      this.settings.userToggledSymbols = true;
    });

    const resetBtn = this.add.container(0, 105);
    const rBg = this.add.graphics();
    rBg.fillStyle(0x7f1d1d, 0.9);
    rBg.fillRoundedRect(-220, -28, 440, 56, 14);
    const rTxt = this.add.text(0, 0, '⚠️ Reset All Progress', {
      fontFamily: 'sans-serif',
      fontSize: '17px',
      fontStyle: 'bold',
      color: '#fecaca'
    }).setOrigin(0.5);
    resetBtn.add([rBg, rTxt]);
    resetBtn.setSize(440, 56).setInteractive({ useHandCursor: true });
    resetBtn.on('pointerdown', () => {
      if (typeof window !== 'undefined' && !window.confirm('Reset all game progress?')) return;
      StorageService.reset();
      m.destroy();
      this.activeModal = null;
      this.scene.restart();
    });
    m.add(resetBtn);

    const closeBtn = this.add.text(0, 210, '✕ CLOSE', {
      fontFamily: 'sans-serif',
      fontSize: '20px',
      fontStyle: 'bold',
      color: '#cbd5e1'
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      m.destroy();
      this.activeModal = null;
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private showSkinSelectorModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(500);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.82);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x161b26, 0.98);
    bg.fillRoundedRect(-290, -390, 580, 780, 24);
    bg.lineStyle(3, CORE_UI_COLORS.gold, 0.8);
    bg.strokeRoundedRect(-290, -390, 580, 780, 24);
    m.add(bg);

    m.add(this.add.text(0, -335, '🎨 SELECT SKIN', {
      fontSize: '28px',
      fontStyle: 'bold',
      color: CORE_UI_COLORS.goldHex
    }).setOrigin(0.5));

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
      card.add(this.add.text(-225, -36, labelName, { fontSize: '21px', fontStyle: 'bold', color: '#ffffff' }));
      card.add(this.add.text(225, -34, isActive ? '✅ ACTIVE' : 'SELECT ➔', {
        fontSize: '16px',
        fontStyle: 'bold',
        color: isActive ? '#00f5d4' : '#ffd166'
      }).setOrigin(1, 0));

      for (let p = 0; p < 5; p++) {
        const sp = this.add.sprite(-195 + p * 60, 20, `ball_${t.id}_${p}`).setDisplaySize(46, 46);
        card.add(sp);
      }

      card.setSize(500, 116).setInteractive({ useHandCursor: true });
      card.on('pointerdown', () => {
        this.meta.activeTheme = t.id;
        this.soundMgr.playSelect();
        StorageService.save(this.progression, this.meta, this.settings);
        m.destroy();
        this.activeModal = null;
        this.scene.restart();
      });
      m.add(card);
    });

    const closeBtn = this.add.text(0, 340, '✕ CLOSE', { fontSize: '22px', color: '#cccccc' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      m.destroy();
      this.activeModal = null;
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private showOutOfLivesModal() {
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
    const m = this.add.container(360, this.scale.height / 2);
    m.setDepth(500);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.85);
    bg.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
    bg.fillStyle(0x1b2232, 0.98);
    bg.fillRoundedRect(-260, -280, 520, 560, 26);
    bg.lineStyle(2.5, 0xff5400, 0.9);
    bg.strokeRoundedRect(-260, -280, 520, 560, 26);
    m.add(bg);

    m.add(this.add.text(0, -220, '⚡ OUT OF LIVES!', {
      fontFamily: 'sans-serif',
      fontSize: '32px',
      fontStyle: 'bold',
      color: '#ff5400'
    }).setOrigin(0.5));

    m.add(this.add.text(0, -160, `Max ${MAX_LIVES} lives · +1 life every ${REGEN_MINUTES} min`, {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      color: '#a8dadc'
    }).setOrigin(0.5));

    const timerTxt = this.add.text(0, -100, `⏱️ Next life in: ${this.energy.formatCountdown()}`, {
      fontFamily: 'sans-serif',
      fontSize: '25px',
      fontStyle: 'bold',
      color: '#ffd166'
    }).setOrigin(0.5);
    m.add(timerTxt);

    const tEvt = this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        if (!this.activeModal) {
          tEvt.destroy();
          return;
        }
        if (this.energy.hasLife()) {
          tEvt.destroy();
          m.destroy();
          this.activeModal = null;
          this.refreshEnergyLabel();
          return;
        }
        timerTxt.setText(`⏱️ Next life in: ${this.energy.formatCountdown()}`);
      }
    });

    const adBtn = this.add.container(0, 0);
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
      tEvt.destroy();
      this.energy.addLives(1);
      StorageService.save(this.progression, this.meta, this.settings, this.energy);
      this.soundMgr.playCollect();
      m.destroy();
      this.activeModal = null;
      this.refreshEnergyLabel();
    });
    m.add(adBtn);

    const canBuy = this.meta.coins >= 100;
    const coinBtn = this.add.container(0, 84);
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
        tEvt.destroy();
        this.meta.coins -= 100;
        this.energy.addLives(MAX_LIVES);
        StorageService.save(this.progression, this.meta, this.settings, this.energy);
        this.soundMgr.playCollect();
        this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
        m.destroy();
        this.activeModal = null;
        this.refreshEnergyLabel();
      });
    }
    m.add(coinBtn);

    const closeBtn = this.add.text(0, 195, '✕ CLOSE', { fontSize: '20px', color: '#cccccc' })
      .setOrigin(0.5).setInteractive({ useHandCursor: true });
    closeBtn.on('pointerdown', () => {
      tEvt.destroy();
      m.destroy();
      this.activeModal = null;
    });
    m.add(closeBtn);
    this.activeModal = m;
  }

  private spawnSnowfallIfThemeActive() {
    const override = getMascotOverride();
    const isWinterTheme = override === 'event' || (override === 'auto' && this.meta.getTheme().id === 'christmas');
    if (!isWinterTheme) return;

    const w = this.scale.width || 720;
    const h = this.scale.height || 1280;
    for (let i = 0; i < 20; i++) {
      const startX = Phaser.Math.Between(16, w - 16);
      const startY = Phaser.Math.Between(-80, h);
      const radius = Phaser.Math.FloatBetween(1.6, 3.6);
      const alpha = Phaser.Math.FloatBetween(0.18, 0.48);
      const flake = this.add.circle(startX, startY, radius, 0xe2e8f0, alpha).setDepth(1);
      const dur = Phaser.Math.Between(7000, 12500);
      const drift = Phaser.Math.Between(-28, 28);
      const firstFrac = Math.max(0.1, (h + 24 - startY) / (h + 104));

      this.tweens.add({
        targets: flake,
        y: h + 24,
        x: startX + drift,
        duration: Math.round(dur * firstFrac),
        ease: 'Linear',
        onComplete: () => {
          if (!flake.scene) return;
          flake.y = -20;
          flake.x = Phaser.Math.Between(16, w - 16);
          this.tweens.add({
            targets: flake,
            y: h + 24,
            x: flake.x + drift,
            duration: dur,
            repeat: -1,
            ease: 'Linear'
          });
        }
      });
    }
  }
}
