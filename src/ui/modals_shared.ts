import Phaser from 'phaser';
import { COZY_PALETTE } from '../config/ui_colors';
import { SoundManager } from '../audio/sound';
import { MetaState, getAvailableThemes } from '../core/meta';
import { EnergyState, MAX_LIVES, REGEN_MINUTES } from '../core/energy';
import { ProgressionState } from '../core/progression';
import { GameSettings } from '../core/storage';
import {
  addCozyIcon,
  createCozyButton,
  createCozyToggleRow,
  createModalShell
} from './cozy_kit';

export interface ConfirmModalOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  iconKey?: string;
  soundMgr?: SoundManager;
  onConfirm: () => void;
  onCancel?: () => void;
  onClosed?: () => void;
}

export function openCozyConfirmModal(scene: Phaser.Scene, opts: ConfirmModalOptions): Phaser.GameObjects.Container {
  const shell = createModalShell(scene, {
    width: 530,
    height: 430,
    title: opts.title,
    bannerFlavor: 'coral',
    bannerScale: 0.94,
    showClose: true,
    depth: 1300,
    soundMgr: opts.soundMgr,
    onClose: opts.onClosed
  });

  if (opts.iconKey) {
    shell.card.add(addCozyIcon(scene, 0, -120, opts.iconKey, 66, COZY_PALETTE.coralFace));
  }

  shell.card.add(
    scene.add
      .text(0, opts.iconKey ? -34 : -66, opts.message, {
        fontFamily: 'sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary,
        align: 'center',
        lineSpacing: 8,
        wordWrap: { width: 450 }
      })
      .setOrigin(0.5)
  );

  const confirmBtn = createCozyButton(scene, {
    x: 0,
    y: 66,
    width: 420,
    height: 60,
    label: opts.confirmLabel,
    tone: 'coral',
    fontSize: '17px',
    soundMgr: opts.soundMgr,
    onClick: () => {
      shell.close(false);
      opts.onConfirm();
    }
  });
  shell.card.add(confirmBtn.container);

  const cancelBtn = createCozyButton(scene, {
    x: 0,
    y: 144,
    width: 420,
    height: 58,
    label: opts.cancelLabel ?? 'KEEP PLAYING',
    tone: 'emerald',
    fontSize: '18px',
    soundMgr: opts.soundMgr,
    onClick: () => {
      shell.close(true);
      opts.onCancel?.();
    }
  });
  shell.card.add(cancelBtn.container);

  return shell.root;
}

export interface CozySettingsModalOptions {
  progression: ProgressionState;
  meta: MetaState;
  settings: GameSettings;
  energy: EnergyState;
  soundMgr: SoundManager;
  showGameplayNav?: boolean;
  onSave: () => void;
  onSymbolsToggled?: () => void;
  onThemeApplied?: (themeId: 'classic_glass' | 'christmas') => void;
  onOpenHowToPlay?: () => void;
  onGoHome?: () => void;
  onRetry?: () => void;
  onGoMap?: () => void;
  onResetConfirmed: () => void;
  onClosed?: () => void;
}

export function openCozySettingsModal(scene: Phaser.Scene, opts: CozySettingsModalOptions): Phaser.GameObjects.Container {
  const showNav = Boolean(opts.showGameplayNav);
  const cardH = showNav ? 790 : 620;

  const shell = createModalShell(scene, {
    width: 540,
    height: cardH,
    title: 'SETTINGS',
    bannerFlavor: 'teal',
    bannerScale: 0.94,
    depth: 1000,
    soundMgr: opts.soundMgr,
    onClose: opts.onClosed
  });

  const topY = -cardH / 2;

  // Compact status strip (Coins & Lives)
  const statG = scene.add.graphics();
  statG.fillStyle(COZY_PALETTE.creamWell, 1);
  statG.fillRoundedRect(-230, topY + 62, 222, 46, 16);
  statG.fillRoundedRect(8, topY + 62, 222, 46, 16);
  statG.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  statG.strokeRoundedRect(-230, topY + 62, 222, 46, 16);
  statG.strokeRoundedRect(8, topY + 62, 222, 46, 16);
  shell.card.add(statG);

  shell.card.add(addCozyIcon(scene, -198, topY + 85, 'ui_icon_coin', 30, COZY_PALETTE.goldFace));
  shell.card.add(
    scene.add
      .text(-174, topY + 85, `${opts.meta.coins.toLocaleString('en-US')} Coins`, {
        fontFamily: 'sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
      .setOrigin(0, 0.5)
  );

  shell.card.add(addCozyIcon(scene, 40, topY + 85, 'ui_icon_energy', 30, COZY_PALETTE.emeraldFace));
  shell.card.add(
    scene.add
      .text(64, topY + 85, `${opts.energy.lives}/${MAX_LIVES} Lives`, {
        fontFamily: 'sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#15803d'
      })
      .setOrigin(0, 0.5)
  );

  let rowY = topY + 154;
  const rowStep = 76;

  shell.card.add(
    createCozyToggleRow(scene, {
      x: 0,
      y: rowY,
      width: 460,
      label: 'Sound Effects',
      iconKey: 'ui_icon_sound',
      iconBgColor: 0xe0f2fe,
      soundMgr: opts.soundMgr,
      getValue: () => opts.settings.soundEnabled,
      onToggle: () => {
        opts.settings.soundEnabled = !opts.settings.soundEnabled;
        opts.soundMgr.enabled = opts.settings.soundEnabled;
        opts.onSave();
      }
    })
  );
  rowY += rowStep;

  shell.card.add(
    createCozyToggleRow(scene, {
      x: 0,
      y: rowY,
      width: 460,
      label: 'Background Music',
      iconKey: 'ui_icon_music',
      iconBgColor: 0xfef3c7,
      soundMgr: opts.soundMgr,
      getValue: () => opts.settings.musicEnabled !== false,
      onToggle: () => {
        opts.settings.musicEnabled = opts.settings.musicEnabled === false;
        opts.soundMgr.musicEnabled = opts.settings.musicEnabled;
        if (opts.soundMgr.musicEnabled) {
          opts.soundMgr.startBGM(showNav ? (opts.meta.getTheme().id === 'christmas' ? 'winter' : 'play') : 'home');
        } else {
          opts.soundMgr.stopBGM();
        }
        opts.onSave();
      }
    })
  );
  rowY += rowStep;

  shell.card.add(
    createCozyToggleRow(scene, {
      x: 0,
      y: rowY,
      width: 460,
      label: 'Haptic Feedback',
      iconKey: 'ui_icon_haptic',
      iconBgColor: 0xffedd5,
      soundMgr: opts.soundMgr,
      getValue: () => opts.settings.hapticsEnabled,
      onToggle: () => {
        opts.settings.hapticsEnabled = !opts.settings.hapticsEnabled;
        opts.onSave();
      }
    })
  );
  rowY += rowStep;

  shell.card.add(
    createCozyToggleRow(scene, {
      x: 0,
      y: rowY,
      width: 460,
      label: 'Color-Blind Symbols',
      iconKey: 'ui_icon_eye',
      iconBgColor: 0xd1fae5,
      soundMgr: opts.soundMgr,
      getValue: () => opts.settings.colorBlindSymbols,
      onToggle: () => {
        opts.settings.colorBlindSymbols = !opts.settings.colorBlindSymbols;
        opts.settings.userToggledSymbols = true;
        opts.onSave();
        opts.onSymbolsToggled?.();
      }
    })
  );
  rowY += rowStep;

  if (showNav) {
    // Theme quick toggle row (Classic vs Winter Event)
    const styleRow = scene.add.container(0, rowY);
    const srBg = scene.add.graphics();
    srBg.fillStyle(COZY_PALETTE.creamWell, 1);
    srBg.fillRoundedRect(-230, -34, 460, 68, 18);
    srBg.lineStyle(2, COZY_PALETTE.creamBorder, 0.95);
    srBg.strokeRoundedRect(-230, -34, 460, 68, 18);
    srBg.fillStyle(0xfce7f3, 1);
    srBg.fillRoundedRect(-218, -22, 44, 44, 12);
    srBg.lineStyle(2, COZY_PALETTE.outline, 0.85);
    srBg.strokeRoundedRect(-218, -22, 44, 44, 12);
    styleRow.add(srBg);
    styleRow.add(addCozyIcon(scene, -196, 0, 'ui_icon_skins', 28));
    styleRow.add(
      scene.add
        .text(-160, 0, 'Style', {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary
        })
        .setOrigin(0, 0.5)
    );

    const classicPill = scene.add.container(36, 0);
    const cpBg = scene.add.graphics();
    const cpTxt = scene.add.text(0, 0, 'Classic', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);
    classicPill.add([cpBg, cpTxt]);
    classicPill.setSize(118, 42).setInteractive({ useHandCursor: true });

    const eventPill = scene.add.container(162, 0);
    const epBg = scene.add.graphics();
    const epTxt = scene.add.text(0, 0, 'Holiday', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);
    eventPill.add([epBg, epTxt]);
    eventPill.setSize(114, 42).setInteractive({ useHandCursor: true });

    const refreshStylePills = () => {
      const isEvent = opts.meta.getTheme().id === 'christmas';
      cpBg.clear();
      cpBg.fillStyle(!isEvent ? COZY_PALETTE.emeraldFace : COZY_PALETTE.creamCardLight, 1);
      cpBg.fillRoundedRect(-58, -21, 116, 42, 13);
      cpBg.lineStyle(2, !isEvent ? COZY_PALETTE.outline : COZY_PALETTE.creamBorder, 1);
      cpBg.strokeRoundedRect(-58, -21, 116, 42, 13);
      cpTxt.setColor(!isEvent ? '#ffffff' : COZY_PALETTE.inkMuted);

      epBg.clear();
      epBg.fillStyle(isEvent ? COZY_PALETTE.goldFace : COZY_PALETTE.creamCardLight, 1);
      epBg.fillRoundedRect(-56, -21, 112, 42, 13);
      epBg.lineStyle(2, isEvent ? COZY_PALETTE.outline : COZY_PALETTE.creamBorder, 1);
      epBg.strokeRoundedRect(-56, -21, 112, 42, 13);
      epTxt.setColor(isEvent ? COZY_PALETTE.inkOnGold : COZY_PALETTE.inkMuted);
    };
    refreshStylePills();

    classicPill.on('pointerdown', () => {
      opts.soundMgr.playUiTap();
      opts.onThemeApplied?.('classic_glass');
      refreshStylePills();
    });
    eventPill.on('pointerdown', () => {
      opts.soundMgr.playUiTap();
      opts.onThemeApplied?.('christmas');
      refreshStylePills();
    });

    styleRow.add([classicPill, eventPill]);
    shell.card.add(styleRow);
    rowY += rowStep;

    // Navigation row: Home, Retry, Map, Guide
    const navItems = [
      { x: -174, label: 'Home', icon: 'ui_icon_home', tone: 'sky' as const, fn: opts.onGoHome },
      { x: -58, label: 'Retry', icon: 'ui_icon_retry', tone: 'gold' as const, fn: opts.onRetry },
      { x: 58, label: 'Map', icon: 'ui_icon_compass', tone: 'teal' as const, fn: opts.onGoMap },
      { x: 174, label: 'Guide', icon: 'ui_icon_guide', tone: 'neutral' as const, fn: opts.onOpenHowToPlay }
    ];
    navItems.forEach(nv => {
      const b = createCozyButton(scene, {
        x: nv.x,
        y: rowY + 4,
        width: 108,
        height: 54,
        label: nv.label,
        iconKey: nv.icon,
        iconSize: 22,
        fontSize: '14px',
        tone: nv.tone,
        soundMgr: opts.soundMgr,
        onClick: () => nv.fn?.()
      });
      shell.card.add(b.container);
    });
    rowY += 72;
  } else if (opts.onOpenHowToPlay) {
    const guideBtn = createCozyButton(scene, {
      x: 0,
      y: rowY + 2,
      width: 460,
      height: 56,
      label: 'HOW TO PLAY',
      iconKey: 'ui_icon_guide',
      iconSize: 28,
      fontSize: '17px',
      tone: 'neutral',
      soundMgr: opts.soundMgr,
      onClick: () => {
        shell.close(false);
        opts.onOpenHowToPlay?.();
      }
    });
    shell.card.add(guideBtn.container);
    rowY += 70;
  }

  const saveBtn = createCozyButton(scene, {
    x: 0,
    y: cardH / 2 - 86,
    width: 440,
    height: 60,
    label: 'SAVE & CONTINUE',
    iconKey: 'ui_icon_check',
    iconSize: 28,
    fontSize: '19px',
    tone: 'emerald',
    soundMgr: opts.soundMgr,
    onClick: () => {
      opts.onSave();
      shell.close(true);
    }
  });
  shell.card.add(saveBtn.container);

  const resetTxt = scene.add
    .text(0, cardH / 2 - 28, 'Reset All Progress', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: COZY_PALETTE.coralFace
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  resetTxt.on('pointerdown', () => {
    opts.soundMgr.playUiTap();
    shell.close(false);
    openCozyConfirmModal(scene, {
      title: 'RESET PROGRESS?',
      message: 'This will erase all levels, coins, boosters, and win streak back to Level 1.',
      confirmLabel: 'RESET ALL DATA',
      cancelLabel: 'CANCEL',
      iconKey: 'ui_icon_retry',
      soundMgr: opts.soundMgr,
      onConfirm: opts.onResetConfirmed,
      onClosed: opts.onClosed
    });
  });
  shell.card.add(resetTxt);

  return shell.root;
}

export interface SkinSelectorOptions {
  meta: MetaState;
  soundMgr: SoundManager;
  onSelectTheme: (themeId: string) => void;
  onClosed?: () => void;
}

export function openCozySkinSelectorModal(scene: Phaser.Scene, opts: SkinSelectorOptions): Phaser.GameObjects.Container {
  const availableThemes = getAvailableThemes();
  const cardH = Math.max(540, 220 + availableThemes.length * 144);

  const shell = createModalShell(scene, {
    width: 580,
    height: cardH,
    title: 'BALL SKINS',
    bannerFlavor: 'gold',
    bannerScale: 0.96,
    depth: 1000,
    soundMgr: opts.soundMgr,
    onClose: opts.onClosed
  });

  shell.card.add(
    scene.add
      .text(0, -cardH / 2 + 76, 'Choose your cozy tube & ball style', {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0.5)
  );

  availableThemes.forEach((t, idx) => {
    const cy = -cardH / 2 + 168 + idx * 142;
    const isActive = opts.meta.activeTheme === t.id;
    const card = scene.add.container(0, cy);
    const cg = scene.add.graphics();
    cg.fillStyle(COZY_PALETTE.shadow, 0.14);
    cg.fillRoundedRect(-256, -54, 512, 122, 22);
    cg.fillStyle(isActive ? 0xdcfce7 : COZY_PALETTE.creamWell, 1);
    cg.fillRoundedRect(-256, -58, 512, 122, 22);
    cg.lineStyle(isActive ? 3.5 : 2, isActive ? COZY_PALETTE.emeraldFace : COZY_PALETTE.creamBorder, 1);
    cg.strokeRoundedRect(-256, -58, 512, 122, 22);
    card.add(cg);

    const displayName = t.id === 'classic_glass' ? 'Warm Cream Animals' : t.name;
    const styleSub = t.tubeStyle === 'chimney' ? 'Chimney Tubes' : 'Glass Tubes';
    card.add(
      scene.add.text(-234, -40, `${displayName}`, {
        fontFamily: 'sans-serif',
        fontSize: '19px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkPrimary
      })
    );
    card.add(
      scene.add.text(-234, -15, styleSub, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkMuted
      })
    );

    if (isActive) {
      card.add(addCozyIcon(scene, 146, -28, 'ui_icon_check', 24, COZY_PALETTE.emeraldFace));
      card.add(
        scene.add
          .text(165, -28, 'ACTIVE', {
            fontFamily: 'sans-serif',
            fontSize: '15px',
            fontStyle: 'bold',
            color: '#15803d'
          })
          .setOrigin(0, 0.5)
      );
    } else {
      const tagBg = scene.add.graphics();
      tagBg.fillStyle(COZY_PALETTE.goldFace, 1);
      tagBg.fillRoundedRect(136, -44, 102, 32, 12);
      tagBg.lineStyle(2, COZY_PALETTE.outline, 0.9);
      tagBg.strokeRoundedRect(136, -44, 102, 32, 12);
      card.add(tagBg);
      card.add(
        scene.add
          .text(187, -28, 'SELECT', {
            fontFamily: 'sans-serif',
            fontSize: '13px',
            fontStyle: 'bold',
            color: COZY_PALETTE.inkOnGold
          })
          .setOrigin(0.5)
      );
    }

    for (let p = 0; p < 5; p++) {
      const key = `ball_${t.id}_${p}`;
      if (scene.textures.exists(key)) {
        card.add(scene.add.sprite(-204 + p * 58, 28, key).setDisplaySize(44, 44));
      }
    }
    const mystKey = scene.textures.exists(`ball_${t.id}_mystery`) ? `ball_${t.id}_mystery` : 'ball_mystery';
    if (scene.textures.exists(mystKey)) {
      card.add(scene.add.sprite(96, 28, mystKey).setDisplaySize(44, 44));
    }

    card.setSize(512, 122).setInteractive({ useHandCursor: true });
    card.on('pointerdown', () => {
      opts.soundMgr.playUiTap();
      opts.onSelectTheme(t.id);
      shell.close(false);
    });
    shell.card.add(card);
  });

  return shell.root;
}

export interface OutOfLivesOptions {
  meta: MetaState;
  energy: EnergyState;
  soundMgr: SoundManager;
  bottomBtnLabel?: string;
  onWatchAd: () => void;
  onBuyWithCoins: () => void;
  onRestoredByTimer: () => void;
  onBottomAction?: () => void;
  onClosed?: () => void;
}

export function openCozyOutOfLivesModal(scene: Phaser.Scene, opts: OutOfLivesOptions): Phaser.GameObjects.Container {
  const shell = createModalShell(scene, {
    width: 530,
    height: 600,
    title: 'OUT OF LIVES!',
    bannerFlavor: 'coral',
    bannerScale: 0.95,
    depth: 1000,
    soundMgr: opts.soundMgr,
    onClose: opts.onClosed
  });

  shell.card.add(addCozyIcon(scene, 0, -184, 'ui_icon_heart_cracked', 86, COZY_PALETTE.coralFace));

  shell.card.add(
    scene.add
      .text(0, -118, `Max ${MAX_LIVES} lives  ·  +1 life every ${REGEN_MINUTES} min`, {
        fontFamily: 'sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0.5)
  );

  // Countdown badge well
  const timerWell = scene.add.graphics();
  timerWell.fillStyle(COZY_PALETTE.creamWell, 1);
  timerWell.fillRoundedRect(-190, -86, 380, 52, 18);
  timerWell.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  timerWell.strokeRoundedRect(-190, -86, 380, 52, 18);
  shell.card.add(timerWell);

  const timerTxt = scene.add
    .text(0, -60, `Next life in: ${opts.energy.formatCountdown()}`, {
      fontFamily: 'sans-serif',
      fontSize: '21px',
      fontStyle: 'bold',
      color: '#c2410c'
    })
    .setOrigin(0.5);
  shell.card.add(timerTxt);

  const timerEvt = scene.time.addEvent({
    delay: 1000,
    loop: true,
    callback: () => {
      if (opts.energy.hasLife()) {
        shell.close(false);
        opts.onRestoredByTimer();
        return;
      }
      timerTxt.setText(`Next life in: ${opts.energy.formatCountdown()}`);
    }
  });
  shell.onDestroy(() => timerEvt.destroy());

  const adBtn = createCozyButton(scene, {
    x: 0,
    y: 26,
    width: 430,
    height: 64,
    label: 'WATCH AD (+1 LIFE)',
    iconKey: 'ui_icon_energy',
    iconSize: 32,
    fontSize: '18px',
    tone: 'emerald',
    soundMgr: opts.soundMgr,
    onClick: () => {
      shell.close(false);
      opts.onWatchAd();
    }
  });
  shell.card.add(adBtn.container);

  const canBuy = opts.meta.coins >= 100;
  const coinBtn = createCozyButton(scene, {
    x: 0,
    y: 110,
    width: 430,
    height: 64,
    label: 'REFILL 5 LIVES (100 COINS)',
    iconKey: 'ui_icon_coin',
    iconSize: 32,
    fontSize: '17px',
    tone: canBuy ? 'gold' : 'disabled',
    disabled: !canBuy,
    soundMgr: opts.soundMgr,
    onClick: () => {
      if (!canBuy) return;
      shell.close(false);
      opts.onBuyWithCoins();
    }
  });
  shell.card.add(coinBtn.container);

  const botBtn = createCozyButton(scene, {
    x: 0,
    y: 212,
    width: 280,
    height: 52,
    label: opts.bottomBtnLabel ?? 'CLOSE',
    iconKey: opts.bottomBtnLabel ? 'ui_icon_home' : undefined,
    iconSize: 24,
    fontSize: '16px',
    tone: 'neutral',
    soundMgr: opts.soundMgr,
    onClick: () => {
      shell.close(true);
      opts.onBottomAction?.();
    }
  });
  shell.card.add(botBtn.container);

  return shell.root;
}

export function openCozyHowToPlayModal(
  scene: Phaser.Scene,
  themeId: string,
  soundMgr?: SoundManager,
  onClosed?: () => void
): Phaser.GameObjects.Container {
  const shell = createModalShell(scene, {
    width: 600,
    height: 850,
    title: 'HOW TO PLAY',
    bannerFlavor: 'teal',
    bannerScale: 0.98,
    depth: 1050,
    soundMgr,
    onClose: onClosed
  });

  const steps = [
    {
      h: '1. Slide Multi-Color Stacks',
      b: 'Tap or drag from ANY ball in a tube to lift it together with all balls above it. Drop onto a matching top ball or an empty tube.',
      icons: [`ball_${themeId}_0`, `ball_${themeId}_1`, `ball_${themeId}_2`]
    },
    {
      h: '2. Complete Target Tubes',
      b: 'Each tube displays its target color badge below. Fill a tube with matching balls to collect it and bring in the next tube.',
      icons: ['ui_icon_target', 'ui_icon_star']
    },
    {
      h: '3. Mystery (?) & Locked Tubes',
      b: 'Mystery (?) balls must land in empty tubes and reveal when exposed at the top. Locked tubes open once enough targets are cleared.',
      icons: [scene.textures.exists(`ball_${themeId}_mystery`) ? `ball_${themeId}_mystery` : 'ball_mystery', 'ui_icon_lock']
    },
    {
      h: '4. Tactical Boosters',
      b: 'Use Undo (up to 3 steps), Hint for the best solver move, +Tube for extra breathing room, or Shuffle to remix remaining balls.',
      icons: ['ui_icon_undo', 'ui_icon_hint', 'ui_icon_tube', 'ui_icon_shuffle']
    }
  ];

  steps.forEach((st, idx) => {
    const cy = -248 + idx * 158;
    const cg = scene.add.graphics();
    cg.fillStyle(COZY_PALETTE.creamWell, 1);
    cg.fillRoundedRect(-265, cy - 68, 530, 140, 20);
    cg.lineStyle(2, COZY_PALETTE.creamBorder, 1);
    cg.strokeRoundedRect(-265, cy - 68, 530, 140, 20);
    shell.card.add(cg);

    shell.card.add(
      scene.add
        .text(-242, cy - 44, st.h, {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary
        })
        .setOrigin(0, 0.5)
    );

    st.icons.forEach((k, iIdx) => {
      const ix = 240 - (st.icons.length - 1 - iIdx) * 34;
      shell.card.add(addCozyIcon(scene, ix, cy - 42, k, 28));
    });

    shell.card.add(
      scene.add
        .text(-242, cy + 16, st.b, {
          fontFamily: 'sans-serif',
          fontSize: '15px',
          color: COZY_PALETTE.inkBody,
          lineSpacing: 4,
          wordWrap: { width: 484 }
        })
        .setOrigin(0, 0.5)
    );
  });

  const gotItBtn = createCozyButton(scene, {
    x: 0,
    y: 356,
    width: 300,
    height: 60,
    label: 'GOT IT!',
    iconKey: 'ui_icon_check',
    iconSize: 28,
    fontSize: '20px',
    tone: 'emerald',
    soundMgr,
    onClick: () => shell.close(true)
  });
  shell.card.add(gotItBtn.container);

  return shell.root;
}
