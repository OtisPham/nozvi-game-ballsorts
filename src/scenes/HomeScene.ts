import Phaser from 'phaser';
import { StorageService, GameSettings } from '../core/storage';
import { ProgressionState } from '../core/progression';
import { MetaState, GIFT_SHOP_ITEMS, GiftShopItem, getWheelSlices } from '../core/meta';
import { RemoteConfigService, APP_VERSION } from '../core/remote_config';
import { SoundManager } from '../audio/sound';
import { COZY_PALETTE } from '../config/ui_colors';
import { EnergyState, MAX_LIVES } from '../core/energy';
import { DailyQuestState, DAILY_QUESTS } from '../core/quests';
import { AnalyticsService } from '../core/analytics';
import { getMascotOverride } from '../core/debug';
import { CapybaraMascot, resolveAvatarTexture, openAvatarPickerModal } from '../rigby/capybara_mascot';
import { getScreenLayout } from './layout';
import { CampfireFlame } from '../ui/campfire_flame';
import { getStreakFlameTier, STREAK_FLAME_TIERS } from '../core/streak';
import {
  addCozyIcon,
  createCozyButton,
  createModalShell
} from '../ui/cozy_kit';
import {
  openCozyHowToPlayModal,
  openCozyOutOfLivesModal,
  openCozySettingsModal,
  openCozySkinSelectorModal
} from '../ui/modals_shared';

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
  private questDot?: Phaser.GameObjects.Arc;
  private wheelCleanup?: () => void;

  private getActiveTokenLabel(): string {
    return this.meta.getTheme().id === 'christmas'
      ? `${this.meta.snowflakes} Snow`
      : `${this.meta.yuzu} Yuzu`;
  }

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
    this.soundMgr = new SoundManager(this.settings.soundEnabled, this.settings.musicEnabled !== false);

    const isWinter = this.meta.getTheme().id === 'christmas';
    this.soundMgr.startBGM(isWinter ? 'winter' : 'home');
    this.input.once('pointerdown', () => this.soundMgr.unlock());

    this.events.once('shutdown', () => {
      this.soundMgr.stopBGM();
      this.closeActiveModal();
    });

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

  private closeActiveModal() {
    if (this.wheelCleanup) {
      this.wheelCleanup();
      this.wheelCleanup = undefined;
    }
    if (this.activeModal) {
      this.activeModal.destroy();
      this.activeModal = null;
    }
  }

  private showForceUpdateModal(message: string) {
    this.closeActiveModal();
    const shell = createModalShell(this, {
      width: 520,
      height: 390,
      title: 'UPDATE REQUIRED',
      bannerFlavor: 'coral',
      showClose: false,
      depth: 1500,
      soundMgr: this.soundMgr
    });

    shell.card.add(addCozyIcon(this, 0, -90, 'ui_icon_retry', 60));
    shell.card.add(
      this.add
        .text(0, -10, message, {
          fontFamily: 'sans-serif',
          fontSize: '17px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary,
          align: 'center',
          lineSpacing: 6,
          wordWrap: { width: 430 }
        })
        .setOrigin(0.5)
    );

    const btn = createCozyButton(this, {
      x: 0,
      y: 110,
      width: 320,
      height: 60,
      label: 'UPDATE NOW',
      tone: 'emerald',
      fontSize: '19px',
      soundMgr: this.soundMgr,
      onClick: () => window.location.reload()
    });
    shell.card.add(btn.container);
    this.activeModal = shell.root;
  }

  private refreshEnergyLabel() {
    if (!this.energyText) return;
    this.energy.sync();
    const label = this.energy.lives >= MAX_LIVES
      ? `${this.energy.lives}/${MAX_LIVES}`
      : `${this.energy.lives} (${this.energy.formatCountdown()})`;
    this.energyText.setText(label);
    this.energyText.setColor(this.energy.lives > 0 ? '#15803d' : '#c2410c');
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
    const bands = 26;
    const cTop = Phaser.Display.Color.ValueToColor(0x529ae8);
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

    // Soft sunlit halo
    g.fillStyle(0xfff9eb, 0.34);
    g.fillCircle(590, 195, 114);
    g.fillStyle(0xffffff, 0.45);
    g.fillCircle(590, 195, 62);

    // Floating fluffy pastel clouds
    const makeCloud = (cx: number, cy: number, s: number, alpha: number, driftX: number, dur: number) => {
      const cg = this.add.graphics().setDepth(-4);
      cg.fillStyle(0xffffff, alpha);
      cg.fillCircle(0, 0, 34 * s);
      cg.fillCircle(-32 * s, 8 * s, 26 * s);
      cg.fillCircle(34 * s, 8 * s, 28 * s);
      cg.fillRoundedRect(-48 * s, 4 * s, 96 * s, 26 * s, 13 * s);
      cg.setPosition(cx, cy);
      this.tweens.add({
        targets: cg,
        x: cx + driftX,
        duration: dur,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    };
    makeCloud(125, 206, 1.05, 0.72, 18, 6400);
    makeCloud(565, 286, 0.85, 0.65, -16, 7200);
    makeCloud(168, 560, 0.75, 0.48, 14, 8000);
    makeCloud(588, 648, 0.9, 0.52, -14, 7600);

    // Layered cozy rolling hills near bottom
    g.fillStyle(0xe5d3bc, 0.65);
    g.fillEllipse(180, height - 135, 560, 240);
    g.fillStyle(0xdcc6a8, 0.72);
    g.fillEllipse(560, height - 115, 580, 250);
    g.fillStyle(0xf2e4cf, 0.8);
    g.fillEllipse(360, height - 42, 820, 160);
  }

  private buildTopBar(safeTop: number = 0) {
    const g = this.add.graphics();
    const topY = 56 + safeTop;

    // 1. Avatar Medallion + Level Pill
    g.fillStyle(COZY_PALETTE.shadow, 0.18);
    g.fillCircle(56, topY + 4, 33);
    g.fillStyle(COZY_PALETTE.creamCardLight, 1);
    g.fillCircle(56, topY, 33);
    g.lineStyle(3, COZY_PALETTE.outline, 0.95);
    g.strokeCircle(56, topY, 33);

    const avKey = resolveAvatarTexture(this, this.settings.avatarId);
    let avImg: Phaser.GameObjects.Image | null = null;
    if (avKey) {
      avImg = this.add.image(56, topY - 2, avKey).setDisplaySize(48, 48);
    }
    const avZone = this.add.zone(56, topY, 74, 78).setInteractive({ useHandCursor: true });
    avZone.on('pointerdown', () => {
      this.soundMgr.playUiTap();
      this.closeActiveModal();
      this.activeModal = openAvatarPickerModal(
        this,
        this.settings.avatarId,
        (chosenId, texKey) => {
          this.settings.avatarId = chosenId;
          StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
          if (avImg && this.textures.exists(texKey)) {
            avImg.setTexture(texKey).setDisplaySize(48, 48);
          }
          this.soundMgr.playRewardClaim();
          this.activeModal = null;
        },
        this.soundMgr,
        () => {
          this.activeModal = null;
        }
      );
    });

    // Level tag tucked below avatar
    g.fillStyle(COZY_PALETTE.goldFace, 1);
    g.fillRoundedRect(22, topY + 21, 68, 24, 12);
    g.lineStyle(2, COZY_PALETTE.outline, 0.95);
    g.strokeRoundedRect(22, topY + 21, 68, 24, 12);
    this.add.text(56, topY + 33, `Lv.${this.progression.current_level}`, {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkOnGold
    }).setOrigin(0.5);

    // 2. Energy / Lives Pill (clickable)
    const energyPill = this.add.container(196, topY);
    const epG = this.add.graphics();
    epG.fillStyle(COZY_PALETTE.shadow, 0.14);
    epG.fillRoundedRect(-88, -26, 176, 56, 28);
    epG.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
    epG.fillRoundedRect(-88, -29, 176, 56, 28);
    epG.lineStyle(2.5, COZY_PALETTE.outline, 0.9);
    epG.strokeRoundedRect(-88, -29, 176, 56, 28);
    energyPill.add(epG);
    energyPill.add(addCozyIcon(this, -56, -1, 'ui_icon_energy', 34, COZY_PALETTE.emeraldFace));
    this.energyText = this.add.text(16, -1, '5/5', {
      fontFamily: 'sans-serif',
      fontSize: '19px',
      fontStyle: 'bold',
      color: '#15803d'
    }).setOrigin(0.5);
    energyPill.add(this.energyText);
    energyPill.setSize(176, 58).setInteractive({ useHandCursor: true });
    energyPill.on('pointerdown', () => {
      this.soundMgr.playUiTap();
      if (this.energy.lives < MAX_LIVES) {
        this.showOutOfLivesModal();
      } else {
        this.tweens.add({ targets: energyPill, scale: 1.07, duration: 90, yoyo: true });
      }
    });
    this.refreshEnergyLabel();

    // 3. Coins Pill (with interactive + CTA opening Events/Rewards)
    const coinsPill = this.add.container(408, topY);
    const cpG = this.add.graphics();
    cpG.fillStyle(COZY_PALETTE.shadow, 0.14);
    cpG.fillRoundedRect(-110, -26, 220, 56, 28);
    cpG.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
    cpG.fillRoundedRect(-110, -29, 220, 56, 28);
    cpG.lineStyle(2.5, COZY_PALETTE.outline, 0.9);
    cpG.strokeRoundedRect(-110, -29, 220, 56, 28);
    coinsPill.add(cpG);
    coinsPill.add(addCozyIcon(this, -78, -1, 'ui_icon_coin', 34, COZY_PALETTE.goldFace));
    this.coinsText = this.add.text(6, -1, this.meta.coins.toLocaleString('en-US'), {
      fontFamily: 'sans-serif',
      fontSize: '21px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);
    coinsPill.add(this.coinsText);

    // Green '+' badge
    const plusG = this.add.graphics();
    plusG.fillStyle(COZY_PALETTE.emeraldFace, 1);
    plusG.fillCircle(82, -1, 17);
    plusG.lineStyle(2, COZY_PALETTE.outline, 0.9);
    plusG.strokeCircle(82, -1, 17);
    plusG.lineStyle(3.5, 0xffffff, 1);
    plusG.lineBetween(76, -1, 88, -1);
    plusG.lineBetween(82, -7, 82, 5);
    coinsPill.add(plusG);
    coinsPill.setSize(220, 58).setInteractive({ useHandCursor: true });
    coinsPill.on('pointerdown', () => {
      this.soundMgr.playUiTap();
      this.showEventsModal();
    });

    // 4. Settings Circular Button
    const setBtn = this.add.container(660, topY);
    const sBg = this.add.graphics();
    sBg.fillStyle(COZY_PALETTE.shadow, 0.18);
    sBg.fillCircle(0, 4, 30);
    sBg.fillStyle(COZY_PALETTE.creamCardLight, 1);
    sBg.fillCircle(0, 0, 30);
    sBg.lineStyle(2.5, COZY_PALETTE.outline, 0.95);
    sBg.strokeCircle(0, 0, 30);
    setBtn.add([sBg, addCozyIcon(this, 0, 0, 'ui_icon_settings', 38)]);
    setBtn.setSize(64, 64).setInteractive({ useHandCursor: true });
    setBtn.on('pointerdown', () => {
      this.soundMgr.playUiTap();
      this.tweens.add({ targets: setBtn, scale: 0.92, duration: 70, yoyo: true });
      this.showSettingsModal();
    });
  }

  private buildTitle(yOffset: number = 0) {
    // Cozy 2.5D Hero Emblem + Sculpted Title
    if (this.textures.exists('ui_hero_emblem')) {
      const emblem = this.add.image(118, 162 + yOffset, 'ui_hero_emblem').setDisplaySize(98, 98);
      this.tweens.add({
        targets: emblem,
        y: emblem.y - 4,
        duration: 1800,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }

    this.add.text(404, 148 + yOffset, 'NOZVI BALL SORT', {
      fontFamily: 'sans-serif',
      fontSize: '43px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: COZY_PALETTE.inkPrimary,
      strokeThickness: 9
    }).setOrigin(0.5);

    const tagBg = this.add.graphics();
    tagBg.fillStyle(COZY_PALETTE.creamCardLight, 0.94);
    tagBg.fillRoundedRect(298, 178 + yOffset, 212, 28, 14);
    tagBg.lineStyle(2, COZY_PALETTE.outline, 0.85);
    tagBg.strokeRoundedRect(298, 178 + yOffset, 212, 28, 14);
    this.add.text(404, 192 + yOffset, 'COZY PUZZLE EDITION', {
      fontFamily: 'sans-serif',
      fontSize: '12px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);
  }

  private showDailyQuestsModal() {
    this.closeActiveModal();
    const shell = createModalShell(this, {
      width: 590,
      height: 580,
      title: 'DAILY QUESTS',
      bannerFlavor: 'gold',
      bannerScale: 0.96,
      depth: 1000,
      soundMgr: this.soundMgr,
      onClose: () => {
        this.activeModal = null;
      }
    });

    const isWinter = this.meta.getTheme().id === 'christmas';
    const tokenIconKey = isWinter ? 'ui_icon_snowflake' : 'ui_icon_yuzu';

    shell.card.add(
      this.add
        .text(0, -214, 'Complete daily goals for bonus Coins & Boosters', {
          fontFamily: 'sans-serif',
          fontSize: '15px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkBody
        })
        .setOrigin(0.5)
    );

    DAILY_QUESTS.forEach((q, idx) => {
      const y = -112 + idx * 128;
      const cur = Math.min(q.target, this.quests.progress[q.kind] || 0);
      const completed = this.quests.isCompleted(q);
      const claimed = this.quests.isClaimed(q.id);
      const pct = Math.min(1, cur / Math.max(1, q.target));

      const card = this.add.graphics();
      card.fillStyle(COZY_PALETTE.shadow, 0.12);
      card.fillRoundedRect(-260, y - 48, 520, 108, 20);
      card.fillStyle(claimed ? 0xeef2eb : COZY_PALETTE.creamWell, 1);
      card.fillRoundedRect(-260, y - 52, 520, 108, 20);
      card.lineStyle(2.5, claimed ? COZY_PALETTE.creamBorder : completed ? COZY_PALETTE.emeraldFace : COZY_PALETTE.creamBorder, 1);
      card.strokeRoundedRect(-260, y - 52, 520, 108, 20);
      shell.card.add(card);

      shell.card.add(
        this.add
          .text(-236, y - 26, q.title, {
            fontFamily: 'sans-serif',
            fontSize: '18px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkPrimary
          })
          .setOrigin(0, 0.5)
      );

      // Progress bar inside card
      const barW = 280;
      const fillW = pct > 0 ? Math.max(14, Math.round(barW * pct)) : 0;
      const pbG = this.add.graphics();
      pbG.fillStyle(COZY_PALETTE.creamWellDark, 1);
      pbG.fillRoundedRect(-236, y - 4, barW, 14, 7);
      if (fillW > 0) {
        pbG.fillStyle(completed ? COZY_PALETTE.emeraldFace : COZY_PALETTE.goldFace, 1);
        pbG.fillRoundedRect(-236, y - 4, fillW, 14, 7);
      }
      pbG.lineStyle(1.5, COZY_PALETTE.outline, 0.65);
      pbG.strokeRoundedRect(-236, y - 4, barW, 14, 7);
      shell.card.add(pbG);

      // Reward icons & values
      let rx = -224;
      const drawRewardChip = (iconKey: string, text: string) => {
        shell.card.add(addCozyIcon(this, rx, y + 30, iconKey, 22));
        const t = this.add
          .text(rx + 15, y + 30, text, {
            fontFamily: 'sans-serif',
            fontSize: '14px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkBody
          })
          .setOrigin(0, 0.5);
        shell.card.add(t);
        rx += 22 + t.width + 18;
      };

      drawRewardChip('ui_icon_coin', `+${q.rewardCoins}`);
      if (q.rewardHints) drawRewardChip('ui_icon_hint', `+${q.rewardHints}`);
      if (q.rewardShuffles) drawRewardChip('ui_icon_shuffle', `+${q.rewardShuffles}`);
      if (q.rewardTokens) drawRewardChip(tokenIconKey, `+${q.rewardTokens}`);

      const btnTone = claimed ? 'disabled' : completed ? 'emerald' : 'neutral';
      const btnLabel = claimed ? 'CLAIMED' : completed ? 'CLAIM' : `${cur}/${q.target}`;
      const cBtn = createCozyButton(this, {
        x: 176,
        y,
        width: 136,
        height: 52,
        label: btnLabel,
        iconKey: claimed ? 'ui_icon_check' : undefined,
        iconSize: 20,
        fontSize: '15px',
        tone: btnTone,
        disabled: !completed || claimed,
        soundMgr: this.soundMgr,
        onClick: () => {
          const res = this.quests.claim(q.id, this.meta, isWinter);
          if (res) {
            AnalyticsService.log('quest_claimed', { questId: q.id });
            StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
            this.soundMgr.playRewardClaim();
            this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
            this.refreshQuestDot();
            this.showDailyQuestsModal();
          }
        }
      });
      shell.card.add(cBtn.container);
    });

    this.activeModal = shell.root;
  }

  private refreshQuestDot() {
    this.questDot?.setVisible(Boolean(this.quests && this.quests.hasClaimable()));
  }

  private buildShowcaseCard(yOffset: number = 0) {
    const flameTier = getStreakFlameTier(this.meta.winStreak);

    // Cozy warm pedestal meadow behind animated Capybara & Streak Campfire
    const g = this.add.graphics();
    g.fillStyle(COZY_PALETTE.shadow, 0.14);
    g.fillCircle(360, 366 + yOffset, 136);
    g.fillStyle(COZY_PALETTE.creamCardLight, 0.9);
    g.fillCircle(360, 358 + yOffset, 136);
    if (flameTier.tier > 0) {
      g.fillStyle(flameTier.glowInt, 0.10 + flameTier.tier * 0.025);
      g.fillCircle(360, 358 + yOffset, 128);
    }
    g.lineStyle(3.5, flameTier.tier > 0 ? flameTier.colorInt : COZY_PALETTE.creamBorder, 0.92);
    g.strokeCircle(360, 358 + yOffset, 136);

    let cozyBubble: Phaser.GameObjects.Container | null = null;
    let bubbleTimer: Phaser.Time.TimerEvent | null = null;

    const outfit = this.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
    const homeMascot = new CapybaraMascot(this, 398, 466 + yOffset, 196, 5, outfit, true, () => {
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
        0: 'Chilly air... light the campfire!',
        1: 'Nice and toasty!',
        2: 'Crackling so nicely!',
        3: 'A roaring cozy hearth!',
        4: 'Mythic blue flame glows bright!'
      };
      const quote = quotes[flameTier.tier] ?? 'Nice and toasty!';
      const bCont = this.add.container(396, 236 + yOffset).setDepth(25);
      const bTxt = this.add.text(0, -6, quote, {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      }).setOrigin(0.5);
      const subHint = this.add.text(0, 14, 'Tap campfire again to view 5 tiers', {
        fontFamily: 'sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      }).setOrigin(0.5);
      const bw = Math.max(bTxt.width, subHint.width) + 32;
      const bBg = this.add.graphics();
      bBg.fillStyle(COZY_PALETTE.shadow, 0.18);
      bBg.fillRoundedRect(-bw / 2, -24, bw, 56, 18);
      bBg.fillStyle(COZY_PALETTE.creamCardLight, 0.98);
      bBg.fillRoundedRect(-bw / 2, -28, bw, 56, 18);
      bBg.lineStyle(2.5, flameTier.tier > 0 ? flameTier.colorInt : COZY_PALETTE.outline, 0.95);
      bBg.strokeRoundedRect(-bw / 2, -28, bw, 56, 18);
      bCont.add([bBg, bTxt, subHint]);
      bCont.setScale(0.7).setAlpha(0);
      this.tweens.add({
        targets: bCont,
        scale: 1,
        alpha: 1,
        y: 226 + yOffset,
        duration: 210,
        ease: 'Back.easeOut'
      });
      cozyBubble = bCont;
      bubbleTimer = this.time.delayedCall(2500, () => {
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
          this.soundMgr.playUiTap();
          this.showStreakCampfireModal();
          return;
        }
        this.soundMgr.playFlameIgnite();
        homeMascot.react('cheer', false);
        showCozyBubble();
      }
    });

    const activeTokenStr = () => this.getActiveTokenLabel();

    const makeCircleBtn = (
      x: number,
      y: number,
      iconKey: string,
      label: string,
      fill: number,
      lipColor: number,
      onClick: () => void,
      hasDot: boolean = false
    ) => {
      const cont = this.add.container(x, y);
      const bg = this.add.graphics();
      bg.fillStyle(COZY_PALETTE.shadow, 0.18);
      bg.fillCircle(0, 6, 36);
      bg.fillStyle(lipColor, 1);
      bg.fillCircle(0, 3, 36);
      bg.fillStyle(fill, 1);
      bg.fillCircle(0, 0, 36);
      bg.lineStyle(2.5, COZY_PALETTE.outline, 0.95);
      bg.strokeCircle(0, 0, 36);
      cont.add(bg);

      cont.add(addCozyIcon(this, 0, -1, iconKey, 46));

      const pillG = this.add.graphics();
      pillG.fillStyle(COZY_PALETTE.creamCardLight, 0.94);
      pillG.fillRoundedRect(-44, 38, 88, 24, 12);
      pillG.lineStyle(1.5, COZY_PALETTE.creamBorder, 0.95);
      pillG.strokeRoundedRect(-44, 38, 88, 24, 12);
      cont.add(pillG);

      const lb = this.add.text(0, 50, label, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      }).setOrigin(0.5);
      cont.add(lb);

      if (hasDot) {
        const dot = this.add.circle(26, -26, 8, COZY_PALETTE.coralFace, 1).setStrokeStyle(2, COZY_PALETTE.outline);
        cont.add(dot);
        this.tweens.add({ targets: dot, scale: 1.22, duration: 550, yoyo: true, repeat: -1 });
        this.questDot = dot;
        this.refreshQuestDot();
      }

      cont.setSize(82, 102).setInteractive({ useHandCursor: true });
      cont.on('pointerdown', () => {
        this.soundMgr.playUiTap();
        this.tweens.add({ targets: cont, scale: 0.92, duration: 70, yoyo: true });
        onClick();
      });
      return lb;
    };

    makeCircleBtn(
      78,
      302 + yOffset,
      'ui_icon_quests',
      'Quests',
      COZY_PALETTE.creamCardLight,
      COZY_PALETTE.neutralLip,
      () => this.showDailyQuestsModal(),
      true
    );

    this.tokenCountTxt = makeCircleBtn(
      78,
      432 + yOffset,
      'ui_icon_gift',
      activeTokenStr(),
      COZY_PALETTE.creamCardLight,
      COZY_PALETTE.neutralLip,
      () => this.showGiftShopModal(() => {
        this.tokenCountTxt?.setText(activeTokenStr());
      })
    );

    makeCircleBtn(
      642,
      302 + yOffset,
      'ui_icon_spin',
      'Spin',
      COZY_PALETTE.goldFace,
      COZY_PALETTE.goldLip,
      () => {
        this.showDailySpinModal(() => {
          this.tokenCountTxt?.setText(activeTokenStr());
        });
      }
    );

    makeCircleBtn(
      642,
      432 + yOffset,
      'ui_icon_skins',
      'Skins',
      COZY_PALETTE.creamCardLight,
      COZY_PALETTE.neutralLip,
      () => {
        this.showSkinSelectorModal();
      }
    );
  }

  private showStreakCampfireModal() {
    this.closeActiveModal();
    const tierInfo = getStreakFlameTier(this.meta.winStreak);
    const shell = createModalShell(this, {
      width: 540,
      height: 630,
      title: tierInfo.name.toUpperCase(),
      bannerFlavor: 'gold',
      bannerScale: 0.96,
      depth: 1200,
      soundMgr: this.soundMgr,
      onClose: () => {
        this.activeModal = null;
      }
    });

    const stageG = sceneStageBox(this, -228, -242, 456, 174);
    shell.card.add(stageG);

    const previewFire = new CampfireFlame(this, 0, -148, this.meta.winStreak, {
      scale: 1.28,
      depth: 1201,
      showBadge: false
    });
    shell.card.add(previewFire.container);

    const nextText = tierInfo.nextThreshold !== null
      ? `Win ${tierInfo.nextThreshold - this.meta.winStreak} more level(s) to reach the next tier`
      : 'You have reached the highest campfire tier!';
    shell.card.add(
      this.add
        .text(
          0,
          -16,
          `${tierInfo.description}\nCurrent Streak: ${this.meta.winStreak}  ·  Best Record: ${this.meta.bestStreak}\n${nextText}`,
          {
            fontFamily: 'sans-serif',
            fontSize: '14px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkBody,
            align: 'center',
            lineSpacing: 6,
            wordWrap: { width: 460 }
          }
        )
        .setOrigin(0.5)
    );

    STREAK_FLAME_TIERS.forEach((t, idx) => {
      const rowY = 66 + idx * 46;
      const isCurrent = t.tier === tierInfo.tier;
      const isUnlocked = this.meta.winStreak >= t.minStreak;
      const rangeStr = t.nextThreshold !== null
        ? (t.minStreak === 0 ? '0' : `${t.minStreak}-${t.nextThreshold - 1}`)
        : `${t.minStreak}+`;

      const rowG = this.add.graphics();
      rowG.fillStyle(isCurrent ? 0xfef3c7 : COZY_PALETTE.creamWell, 1);
      rowG.fillRoundedRect(-228, rowY - 18, 456, 38, 13);
      rowG.lineStyle(isCurrent ? 2.5 : 1.5, isCurrent ? t.colorInt : COZY_PALETTE.creamBorder, 1);
      rowG.strokeRoundedRect(-228, rowY - 18, 456, 38, 13);
      shell.card.add(rowG);

      const fl = addCozyIcon(this, -204, rowY, 'ui_icon_flame', 22, t.colorInt);
      if (!isUnlocked && fl instanceof Phaser.GameObjects.Image) {
        fl.setTint(0xa8a29e).setAlpha(0.55);
      }
      shell.card.add(fl);

      shell.card.add(
        this.add
          .text(-182, rowY, `Tier ${t.tier}: ${t.name}`, {
            fontFamily: 'sans-serif',
            fontSize: '14px',
            fontStyle: isCurrent ? 'bold' : 'bold',
            color: isCurrent ? COZY_PALETTE.inkPrimary : isUnlocked ? COZY_PALETTE.inkBody : COZY_PALETTE.inkMuted
          })
          .setOrigin(0, 0.5)
      );
      shell.card.add(
        this.add
          .text(210, rowY, `${rangeStr} wins`, {
            fontFamily: 'sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            color: isCurrent ? t.colorHex : COZY_PALETTE.inkMuted
          })
          .setOrigin(1, 0.5)
      );
    });

    this.activeModal = shell.root;
  }

  private buildPlaySection(yOffset: number = 0) {
    const layout = getScreenLayout(this);
    const badge = this.progression.getBadge();
    const diffStr = badge === 'VERY_HARD' ? 'Very Hard' : badge === 'HARD' ? 'Hard' : 'Normal';

    const playY = Math.max(660 + yOffset, layout.height - layout.safeBottom - 220);

    const playBtn = createCozyButton(this, {
      x: 360,
      y: playY,
      width: 560,
      height: 92,
      label: `PLAY LEVEL ${this.progression.current_level}`,
      subLabel: `Difficulty: ${diffStr}`,
      iconKey: 'ui_icon_play',
      iconSize: 44,
      fontSize: '27px',
      radius: 28,
      tone: 'emerald',
      soundMgr: this.soundMgr,
      onClick: () => this.tryLaunchGame(this.progression.current_level)
    });
    this.tweens.add({
      targets: playBtn.container,
      scale: 1.022,
      duration: 1300,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    const today = new Date().toISOString().slice(0, 10);
    const dailyDone = this.meta.isDailyCompleted(today);
    const rowY = playY + 98;

    createCozyButton(this, {
      x: 215,
      y: rowY,
      width: 270,
      height: 62,
      label: dailyDone ? 'DAILY DONE' : 'DAILY (+50)',
      iconKey: dailyDone ? 'ui_icon_check' : 'ui_icon_calendar',
      iconSize: 30,
      fontSize: '17px',
      radius: 22,
      tone: dailyDone ? 'neutral' : 'gold',
      soundMgr: this.soundMgr,
      onClick: () => this.tryLaunchGame(15, today)
    });

    createCozyButton(this, {
      x: 505,
      y: rowY,
      width: 270,
      height: 62,
      label: `MAP (Lv.${this.progression.current_level})`,
      iconKey: 'ui_icon_compass',
      iconSize: 30,
      fontSize: '17px',
      radius: 22,
      tone: 'neutral',
      soundMgr: this.soundMgr,
      onClick: () => this.scene.start('MapScene')
    });
  }

  private showGiftShopModal(onUpdate?: () => void) {
    this.closeActiveModal();
    const isWinter = this.meta.getTheme().id === 'christmas';
    const activeCurrency: 'snowflake' | 'yuzu' = isWinter ? 'snowflake' : 'yuzu';
    const visibleItems = GIFT_SHOP_ITEMS.filter(it => it.currency === activeCurrency);

    const shell = createModalShell(this, {
      width: 600,
      height: 620,
      title: isWinter ? 'WINTER GIFT SHOP' : 'YUZU GIFT SHOP',
      bannerFlavor: isWinter ? 'teal' : 'gold',
      bannerScale: 0.98,
      depth: 1200,
      soundMgr: this.soundMgr,
      onClose: () => {
        this.activeModal = null;
      }
    });

    const curIconKey = isWinter ? 'ui_icon_snowflake' : 'ui_icon_yuzu';
    const curBal = isWinter ? this.meta.snowflakes : this.meta.yuzu;
    const balWell = this.add.graphics();
    balWell.fillStyle(COZY_PALETTE.creamWell, 1);
    balWell.fillRoundedRect(-145, -242, 290, 44, 18);
    balWell.lineStyle(2, COZY_PALETTE.creamBorder, 1);
    balWell.strokeRoundedRect(-145, -242, 290, 44, 18);
    shell.card.add(balWell);
    shell.card.add(addCozyIcon(this, -88, -220, curIconKey, 28));
    shell.card.add(
      this.add
        .text(12, -220, `${isWinter ? 'Snowflakes' : 'Yuzu'}: ${curBal}`, {
          fontFamily: 'sans-serif',
          fontSize: '17px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary
        })
        .setOrigin(0.5)
    );

    visibleItems.forEach((item: GiftShopItem, idx: number) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = col === 0 ? -140 : 140;
      const cy = -82 + row * 172;
      const isOwned = !item.repeatable && this.meta.claimedGifts.includes(item.id);
      const canBuy = this.meta.canClaimGift(item);

      const card = this.add.container(cx, cy);
      const cg = this.add.graphics();
      cg.fillStyle(COZY_PALETTE.shadow, 0.14);
      cg.fillRoundedRect(-128, -68, 256, 146, 22);
      cg.fillStyle(isOwned ? 0xeef2eb : COZY_PALETTE.creamWell, 1);
      cg.fillRoundedRect(-128, -72, 256, 146, 22);
      cg.lineStyle(2.5, canBuy ? COZY_PALETTE.emeraldFace : COZY_PALETTE.creamBorder, 1);
      cg.strokeRoundedRect(-128, -72, 256, 146, 22);
      card.add(cg);

      card.add(addCozyIcon(this, -84, -30, item.icon, 44));
      card.add(
        this.add
          .text(-52, -30, item.title, {
            fontFamily: 'sans-serif',
            fontSize: '15px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkPrimary,
            wordWrap: { width: 162 }
          })
          .setOrigin(0, 0.5)
      );

      const btn = createCozyButton(this, {
        x: 0,
        y: 34,
        width: 218,
        height: 46,
        label: isOwned ? 'OWNED' : `Exchange ${item.cost}`,
        iconKey: isOwned ? 'ui_icon_check' : curIconKey,
        iconSize: 22,
        fontSize: '14px',
        tone: isOwned ? 'disabled' : canBuy ? 'emerald' : 'neutral',
        disabled: !canBuy,
        soundMgr: this.soundMgr,
        onClick: () => {
          if (!this.meta.claimGift(item)) return;
          if (item.rewardType === 'lives') {
            this.energy.addLives(Number(item.rewardValue));
          }
          StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
          this.soundMgr.playRewardClaim();
          this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
          this.refreshEnergyLabel();
          onUpdate?.();
          this.showGiftShopModal(onUpdate);
        }
      });
      card.add(btn.container);
      shell.card.add(card);
    });

    this.activeModal = shell.root;
  }

  private showDailySpinModal(onUpdate?: () => void) {
    this.closeActiveModal();

    const isWinter = this.meta.getTheme().id === 'christmas';
    const slices = getWheelSlices(isWinter);
    const today = new Date().toISOString().slice(0, 10);
    if (this.meta.extraSpinsDate !== today) {
      this.meta.extraSpinsDate = today;
      this.meta.extraSpinsToday = 0;
    }

    const shell = createModalShell(this, {
      width: 590,
      height: 790,
      title: isWinter ? 'WINTER LUCKY SPIN' : 'YUZU LUCKY SPIN',
      bannerFlavor: 'gold',
      bannerScale: 0.98,
      depth: 1200,
      soundMgr: this.soundMgr,
      onClose: () => {
        if (this.wheelCleanup) {
          this.wheelCleanup();
          this.wheelCleanup = undefined;
        }
        this.activeModal = null;
      }
    });

    const wheelY = -52;
    const wheel = this.add.container(0, wheelY);
    const wg = this.add.graphics();
    const radius = 196;
    const n = slices.length;
    const sliceDeg = 360 / n;

    // Warm Espresso & Gold Wheel Rim
    wg.fillStyle(COZY_PALETTE.shadow, 0.22);
    wg.fillCircle(0, 8, radius + 16);
    wg.fillStyle(COZY_PALETTE.goldFace, 1);
    wg.fillCircle(0, 0, radius + 16);
    wg.lineStyle(4, COZY_PALETTE.outline, 1);
    wg.strokeCircle(0, 0, radius + 16);

    slices.forEach((sl, idx) => {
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

      wg.lineStyle(3, COZY_PALETTE.outline, 0.92);
      wg.beginPath();
      wg.moveTo(0, 0);
      wg.arc(0, 0, radius, startRad, endRad, false);
      wg.closePath();
      wg.strokePath();
    });

    // Rim pegs
    for (let i = 0; i < n; i++) {
      const pegAng = Phaser.Math.DegToRad(-90 - sliceDeg / 2 + i * sliceDeg);
      const px = Math.cos(pegAng) * (radius + 6);
      const py = Math.sin(pegAng) * (radius + 6);
      wg.fillStyle(0xfffdf8, 1);
      wg.fillCircle(px, py, 5);
      wg.lineStyle(2, COZY_PALETTE.outline, 1);
      wg.strokeCircle(px, py, 5);
    }
    wheel.add(wg);

    slices.forEach((sl, idx) => {
      const midDeg = -90 + idx * sliceDeg;
      const midRad = Phaser.Math.DegToRad(midDeg);
      const ix = Math.cos(midRad) * (radius * 0.72);
      const iy = Math.sin(midRad) * (radius * 0.72);
      const ic = addCozyIcon(this, ix, iy, sl.iconKey, 34);
      if (ic instanceof Phaser.GameObjects.Image) {
        ic.setAngle(midDeg + 90);
      }
      wheel.add(ic);

      const lx = Math.cos(midRad) * (radius * 0.46);
      const ly = Math.sin(midRad) * (radius * 0.46);
      const txt = this.add.text(lx, ly, sl.label, {
        fontFamily: 'sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: COZY_PALETTE.inkPrimary,
        strokeThickness: 4
      }).setOrigin(0.5);
      txt.setAngle(midDeg + 90);
      wheel.add(txt);
    });

    // Center hub
    const hub = this.add.graphics();
    hub.fillStyle(COZY_PALETTE.creamCardLight, 1);
    hub.fillCircle(0, 0, 36);
    hub.lineStyle(4, COZY_PALETTE.outline, 1);
    hub.strokeCircle(0, 0, 36);
    wheel.add(hub);
    wheel.add(addCozyIcon(this, 0, 0, isWinter ? 'ui_icon_snowflake' : 'ui_icon_yuzu', 36));
    shell.card.add(wheel);

    // Top 12-o'clock Pointer
    const ptr = this.add.graphics();
    ptr.fillStyle(COZY_PALETTE.coralFace, 1);
    ptr.fillTriangle(-18, wheelY - radius - 22, 18, wheelY - radius - 22, 0, wheelY - radius + 12);
    ptr.lineStyle(3, COZY_PALETTE.outline, 1);
    ptr.strokeTriangle(-18, wheelY - radius - 22, 18, wheelY - radius - 22, 0, wheelY - radius + 12);
    shell.card.add(ptr);

    const resultTxt = this.add.text(0, 180, 'Flick the wheel left or right, or tap SPIN!', {
      fontFamily: 'sans-serif',
      fontSize: '16px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);
    shell.card.add(resultTxt);

    const spinsLeftTxt = this.add.text(0, 210, '', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkBody
    }).setOrigin(0.5);
    shell.card.add(spinsLeftTxt);

    let isSpinning = false;
    let triggerWheelSpin: (v: number) => void = () => {};
    const spinBtn = createCozyButton(this, {
      x: 0,
      y: 280,
      width: 390,
      height: 66,
      label: 'FREE SPIN!',
      iconKey: 'ui_icon_spin',
      iconSize: 34,
      fontSize: '20px',
      tone: 'emerald',
      soundMgr: this.soundMgr,
      onClick: () => {
        if (!isSpinning) triggerWheelSpin(920);
      }
    });
    shell.card.add(spinBtn.container);

    const refreshSpinBtn = () => {
      const remMs = this.meta.getFreeSpinRemainingMs(Date.now());
      const freeLeft = remMs === 0;
      const canExtra = !freeLeft && this.meta.extraSpinsToday < 2 && this.meta.coins >= 50;
      spinsLeftTxt.setText(`Free Spins Today: ${freeLeft ? 1 : 0}  ·  Extra Spins: ${Math.max(0, 2 - this.meta.extraSpinsToday)}/2`);
      if (freeLeft) {
        spinBtn.setEnabled(true, 'emerald');
        spinBtn.setLabel('FREE SPIN!');
      } else if (canExtra) {
        spinBtn.setEnabled(true, 'gold');
        spinBtn.setLabel('SPIN AGAIN (50 COINS)');
      } else {
        spinBtn.setEnabled(false, 'disabled');
        spinBtn.setLabel('COME BACK TOMORROW');
      }
    };
    refreshSpinBtn();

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
      StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
      this.refreshEnergyLabel();
      onUpdate?.();
      this.soundMgr.playRewardClaim();
      refreshSpinBtn();

      // Cozy Celebration Overlay
      const rewardOverlay = this.add.container(0, 0);
      const dim = this.add.graphics();
      dim.fillStyle(COZY_PALETTE.backdrop, 0.72);
      dim.fillRect(-360, -this.scale.height / 2, 720, this.scale.height);
      rewardOverlay.add(dim);

      const rCard = this.add.container(0, -16);
      const cg = this.add.graphics();
      cg.fillStyle(COZY_PALETTE.shadow, 0.25);
      cg.fillRoundedRect(-216, -150, 432, 310, 28);
      cg.fillStyle(COZY_PALETTE.creamCard, 1);
      cg.fillRoundedRect(-216, -154, 432, 310, 28);
      cg.lineStyle(3.5, COZY_PALETTE.outline, 1);
      cg.strokeRoundedRect(-216, -154, 432, 310, 28);
      rCard.add(cg);

      if (this.textures.exists('ui_badge_laurel')) {
        rCard.add(this.add.image(0, 0, 'ui_badge_laurel').setDisplaySize(172, 172).setAlpha(0.32));
      }
      rCard.add(addCozyIcon(this, 0, -24, prize.iconKey, 84));
      rCard.add(
        this.add
          .text(0, -108, 'REWARD CLAIMED!', {
            fontFamily: 'sans-serif',
            fontSize: '23px',
            fontStyle: 'bold',
            color: '#c2410c'
          })
          .setOrigin(0.5)
      );
      rCard.add(
        this.add
          .text(0, 56, prize.label, {
            fontFamily: 'sans-serif',
            fontSize: '34px',
            fontStyle: 'bold',
            color: '#15803d'
          })
          .setOrigin(0.5)
      );
      rCard.add(
        this.add
          .text(0, 118, 'Tap anywhere to continue', {
            fontFamily: 'sans-serif',
            fontSize: '14px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkMuted
          })
          .setOrigin(0.5)
      );

      rCard.setScale(0.5);
      this.tweens.add({ targets: rCard, scale: 1, duration: 280, ease: 'Back.easeOut' });
      rewardOverlay.add(rCard);

      const tapZone = this.add.zone(0, 0, 720, this.scale.height).setInteractive({ useHandCursor: true });
      tapZone.on('pointerdown', () => {
        this.soundMgr.playUiTap();
        shell.close(false);
      });
      rewardOverlay.add(tapZone);
      shell.card.add(rewardOverlay);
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
      this.soundMgr.playUiTap();
      resultTxt.setText('Spinning... Good luck!').setColor('#c2410c');

      const dir = velocityDegPerSec >= 0 ? 1 : -1;
      const speed = Phaser.Math.Clamp(Math.abs(velocityDegPerSec), 440, 1800);
      const totalSpin = dir * (360 * 4 + speed * 0.9 + Phaser.Math.Between(0, 359));
      const finalAngle = wheel.angle + totalSpin;
      const dur = Math.round(2400 + (speed / 1800) * 1100);
      let lastTickSlice = Math.floor((wheel.angle + sliceDeg / 2) / sliceDeg);

      this.tweens.add({
        targets: wheel,
        angle: finalAngle,
        duration: dur,
        ease: 'Cubic.easeOut',
        onUpdate: () => {
          const curSlice = Math.floor((wheel.angle + sliceDeg / 2) / sliceDeg);
          if (curSlice !== lastTickSlice) {
            lastTickSlice = curSlice;
            this.soundMgr.playWheelTick();
          }
        },
        onComplete: () => awardSpinResult(finalAngle)
      });
    };

    triggerWheelSpin = launchWheelSpin;

    // Dynamic center Y matching modal anchor (fixes tall 20:9 screens!)
    const wheelCenterX = 360;
    const wheelCenterY = this.scale.height / 2 + wheelY;
    let isDraggingWheel = false;
    let lastDragDeg = 0;
    let lastDragTime = 0;
    let dragVelocity = 0;

    const wheelHit = this.add.circle(0, 0, radius + 16, 0x000000, 0).setInteractive({ useHandCursor: true });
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
        resultTxt.setText('Flick a little faster left or right!').setColor('#c2410c');
      }
    };

    this.input.on('pointermove', onWheelMove);
    this.input.on('pointerup', onWheelUp);
    this.wheelCleanup = () => {
      this.input.off('pointermove', onWheelMove);
      this.input.off('pointerup', onWheelUp);
    };

    this.activeModal = shell.root;
  }

  private showEventsModal() {
    this.closeActiveModal();
    const shell = createModalShell(this, {
      width: 550,
      height: 500,
      title: 'EVENTS & REWARDS',
      bannerFlavor: 'gold',
      bannerScale: 0.94,
      depth: 500,
      soundMgr: this.soundMgr,
      onClose: () => {
        this.activeModal = null;
      }
    });

    const today = new Date().toISOString().slice(0, 10);
    const dailyDone = this.meta.isDailyCompleted(today);
    const items = [
      {
        y: -102,
        icon: dailyDone ? 'ui_icon_check' : 'ui_icon_calendar',
        title: dailyDone ? 'Daily Challenge (Completed)' : 'Daily Challenge (+50 Coins)',
        sub: 'Play today’s curated challenge puzzle',
        bg: dailyDone ? 0xeef2eb : 0xfef3c7,
        border: dailyDone ? COZY_PALETTE.creamBorder : COZY_PALETTE.goldLip,
        onClick: () => {
          this.closeActiveModal();
          this.tryLaunchGame(15, today);
        }
      },
      {
        y: 8,
        icon: 'ui_icon_spin',
        title: 'Daily Spin Wheel',
        sub: 'Spin for Coins, Boosters & Seasonal Tokens',
        bg: COZY_PALETTE.creamWell,
        border: COZY_PALETTE.creamBorder,
        onClick: () => this.showDailySpinModal(() => {
          this.tokenCountTxt?.setText(this.getActiveTokenLabel());
        })
      },
      {
        y: 118,
        icon: 'ui_icon_quests',
        title: 'Daily Quests',
        sub: 'Complete daily goals to claim rewards',
        bg: COZY_PALETTE.creamWell,
        border: COZY_PALETTE.creamBorder,
        onClick: () => this.showDailyQuestsModal()
      }
    ];

    items.forEach(it => {
      const btn = this.add.container(0, it.y);
      const bBg = this.add.graphics();
      bBg.fillStyle(COZY_PALETTE.shadow, 0.14);
      bBg.fillRoundedRect(-235, -38, 470, 84, 20);
      bBg.fillStyle(it.bg, 1);
      bBg.fillRoundedRect(-235, -42, 470, 84, 20);
      bBg.lineStyle(2.5, it.border, 1);
      bBg.strokeRoundedRect(-235, -42, 470, 84, 20);
      btn.add(bBg);
      btn.add(addCozyIcon(this, -192, 0, it.icon, 48));

      btn.add(
        this.add
          .text(-150, -13, it.title, {
            fontFamily: 'sans-serif',
            fontSize: '18px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkPrimary
          })
          .setOrigin(0, 0.5)
      );
      btn.add(
        this.add
          .text(-150, 15, it.sub, {
            fontFamily: 'sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkBody
          })
          .setOrigin(0, 0.5)
      );
      btn.setSize(470, 84).setInteractive({ useHandCursor: true });
      btn.on('pointerdown', () => {
        this.soundMgr.playUiTap();
        it.onClick();
      });
      shell.card.add(btn);
    });

    this.activeModal = shell.root;
  }

  private showSettingsModal() {
    this.closeActiveModal();
    this.activeModal = openCozySettingsModal(this, {
      progression: this.progression,
      meta: this.meta,
      settings: this.settings,
      energy: this.energy,
      soundMgr: this.soundMgr,
      showGameplayNav: false,
      onSave: () => {
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
      },
      onOpenHowToPlay: () => {
        this.activeModal = openCozyHowToPlayModal(this, this.meta.getTheme().id, this.soundMgr, () => {
          this.activeModal = null;
        });
      },
      onResetConfirmed: () => {
        StorageService.reset();
        this.activeModal = null;
        this.scene.restart();
      },
      onClosed: () => {
        this.activeModal = null;
      }
    });
  }

  private showSkinSelectorModal() {
    this.closeActiveModal();
    this.activeModal = openCozySkinSelectorModal(this, {
      meta: this.meta,
      soundMgr: this.soundMgr,
      onSelectTheme: themeId => {
        this.meta.activeTheme = themeId;
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.activeModal = null;
        this.scene.restart();
      },
      onClosed: () => {
        this.activeModal = null;
      }
    });
  }

  private showOutOfLivesModal() {
    this.closeActiveModal();
    this.activeModal = openCozyOutOfLivesModal(this, {
      meta: this.meta,
      energy: this.energy,
      soundMgr: this.soundMgr,
      onWatchAd: () => {
        this.energy.addLives(1);
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.soundMgr.playRewardClaim();
        this.activeModal = null;
        this.refreshEnergyLabel();
      },
      onBuyWithCoins: () => {
        this.meta.coins -= 100;
        this.energy.addLives(MAX_LIVES);
        StorageService.save(this.progression, this.meta, this.settings, this.energy, this.quests);
        this.soundMgr.playRewardClaim();
        this.coinsText.setText(this.meta.coins.toLocaleString('en-US'));
        this.activeModal = null;
        this.refreshEnergyLabel();
      },
      onRestoredByTimer: () => {
        this.activeModal = null;
        this.refreshEnergyLabel();
      },
      onClosed: () => {
        this.activeModal = null;
      }
    });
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
      const radius = Phaser.Math.FloatBetween(1.8, 3.8);
      const alpha = Phaser.Math.FloatBetween(0.28, 0.62);
      const flake = this.add.circle(startX, startY, radius, 0xffffff, alpha).setDepth(1);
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

function sceneStageBox(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(COZY_PALETTE.creamWell, 1);
  g.fillRoundedRect(x, y, w, h, 22);
  g.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  g.strokeRoundedRect(x, y, w, h, 22);
  return g;
}
