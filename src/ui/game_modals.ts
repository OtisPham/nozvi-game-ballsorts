import Phaser from 'phaser';
import { COZY_PALETTE } from '../config/ui_colors';
import { SoundManager } from '../audio/sound';
import { MetaState, getAvailableThemes } from '../core/meta';
import { EnergyState, MAX_LIVES } from '../core/energy';
import { ProgressionState } from '../core/progression';
import { DailyQuestState } from '../core/quests';
import { AnalyticsService } from '../core/analytics';
import { auditLevelRange, LevelAuditSummary } from '../core/level_auditor';
import { checkBoard, describeCheck } from '../core/level_case';
import { downloadTextFile } from '../core/research';
import { GameSession } from '../core/session';
import { EngineCore, isHidden, trueColor } from '../core/engine';
import { Solver } from '../core/solver';
import { getStreakFlameTier, getStreakRescueCost } from '../core/streak';
import { CapybaraMascot } from '../rigby/capybara_mascot';
import { CampfireFlame } from './campfire_flame';
import {
  addCozyIcon,
  createCozyButton,
  createModalShell
} from './cozy_kit';

export interface VictoryModalParams {
  clearedLevel: number;
  isDailyMode: boolean;
  isPerfect: boolean;
  starsEarned: number;
  earnedCoins: number;
  tokenType: 'snowflake' | 'yuzu';
  tokenAmount: number;
  flameLeveledUp: boolean;
  meta: MetaState;
  soundMgr: SoundManager;
  onNextLevel: () => void;
  onReplay: () => void;
  onHome: () => void;
}

export function openVictoryModal(
  scene: Phaser.Scene,
  p: VictoryModalParams
): { modal: Phaser.GameObjects.Container; mascot: CapybaraMascot } {
  const flameTier = getStreakFlameTier(p.meta.winStreak);

  const shell = createModalShell(scene, {
    width: 540,
    height: 700,
    title: 'VICTORY!',
    bannerFlavor: 'gold',
    bannerScale: 1.0,
    showClose: false,
    depth: 1000,
    soundMgr: p.soundMgr
  });

  // 1. Subtitle pill
  const subWell = scene.add.graphics();
  subWell.fillStyle(COZY_PALETTE.creamWell, 1);
  subWell.fillRoundedRect(-170, -296, 340, 34, 17);
  subWell.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  subWell.strokeRoundedRect(-170, -296, 340, 34, 17);
  shell.card.add(subWell);

  const subLabel = p.isDailyMode
    ? `DAILY CHALLENGE  ·  ${p.isPerfect ? 'PERFECT CLEAR' : 'CLEARED'}`
    : `LEVEL ${p.clearedLevel}  ·  ${p.isPerfect ? 'PERFECT CLEAR' : 'CLEARED'}`;
  shell.card.add(
    scene.add
      .text(0, -279, subLabel, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: p.isPerfect ? '#15803d' : COZY_PALETTE.inkBody
      })
      .setOrigin(0.5)
  );

  // 2. Laurel behind center star + Three Tilted Star Cards
  if (scene.textures.exists('ui_badge_laurel')) {
    const laurel = scene.add.image(0, -194, 'ui_badge_laurel').setDisplaySize(136, 136).setAlpha(0.26);
    shell.card.add(laurel);
  }

  const starConfigs = [
    { x: -116, y: -182, size: 78, angle: -10, delay: 110, active: p.starsEarned >= 1 },
    { x: 0, y: -198, size: 96, angle: 0, delay: 220, active: p.starsEarned >= 2 },
    { x: 116, y: -182, size: 78, angle: 10, delay: 330, active: p.starsEarned >= 3 }
  ];
  starConfigs.forEach((sc, idx) => {
    const sCard = scene.add.container(sc.x, sc.y).setAngle(sc.angle);
    const sg = scene.add.graphics();
    const half = sc.size / 2;
    sg.fillStyle(COZY_PALETTE.shadow, 0.16);
    sg.fillRoundedRect(-half, -half + 5, sc.size, sc.size, 20);
    sg.fillStyle(sc.active ? 0xfef3c7 : COZY_PALETTE.creamWell, 1);
    sg.fillRoundedRect(-half, -half, sc.size, sc.size, 20);
    sg.lineStyle(3, sc.active ? COZY_PALETTE.goldLip : COZY_PALETTE.creamBorder, 1);
    sg.strokeRoundedRect(-half, -half, sc.size, sc.size, 20);
    sCard.add(sg);

    const starSize = idx === 1 ? 62 : 48;
    const starObj = addCozyIcon(scene, 0, 0, 'ui_icon_star', starSize, sc.active ? COZY_PALETTE.goldFace : 0xcbd5e1);
    if (!sc.active && starObj instanceof Phaser.GameObjects.Image) {
      starObj.setTint(0xb8a68e).setAlpha(0.45);
    }
    sCard.add(starObj);

    sCard.setScale(0);
    scene.tweens.add({
      targets: sCard,
      scale: 1,
      duration: 280,
      delay: sc.delay,
      ease: 'Back.easeOut'
    });
    shell.card.add(sCard);
  });

  // 3. Cozy Spotlight Stage: Campfire Streak + Cheering Capybara
  const stageG = scene.add.graphics();
  stageG.fillStyle(COZY_PALETTE.creamWell, 1);
  stageG.fillRoundedRect(-228, -118, 456, 168, 24);
  stageG.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  stageG.strokeRoundedRect(-228, -118, 456, 168, 24);
  stageG.fillStyle(flameTier.tier > 0 ? flameTier.glowInt : COZY_PALETTE.goldFace, 0.14);
  stageG.fillCircle(50, -34, 78);
  shell.card.add(stageG);

  const victoryFire = new CampfireFlame(scene, -116, -24, p.meta.winStreak, {
    scale: 0.78,
    depth: 1006,
    showBadge: true
  });
  shell.card.add(victoryFire.container);

  if (p.flameLeveledUp) {
    scene.time.delayedCall(260, () => {
      p.soundMgr.playFlameLevelUp();
    });
    const lvlPill = scene.add.graphics();
    lvlPill.fillStyle(flameTier.colorInt, 1);
    lvlPill.fillRoundedRect(-186, -104, 140, 26, 13);
    lvlPill.lineStyle(2, COZY_PALETTE.outline, 0.9);
    lvlPill.strokeRoundedRect(-186, -104, 140, 26, 13);
    shell.card.add(lvlPill);
    shell.card.add(
      scene.add
        .text(-116, -91, `UP: ${flameTier.shortLabel.toUpperCase()}`, {
          fontFamily: 'sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffffff'
        })
        .setOrigin(0.5)
    );
  }

  const outfit = p.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
  const mascot = new CapybaraMascot(scene, 404, scene.scale.height / 2 + 34, 152, 1005, outfit, false);
  mascot.react('cheer', true);
  shell.onDestroy(() => {
    victoryFire.destroy();
    mascot.destroy();
  });

  // 4. Two Reward Summary Pills (Coins + Seasonal Token)
  const tokenIconKey = p.tokenType === 'snowflake' ? 'ui_icon_snowflake' : 'ui_icon_yuzu';
  const currentTokens = p.tokenType === 'snowflake' ? p.meta.snowflakes : p.meta.yuzu;
  const rewardPills = [
    { x: -116, icon: 'ui_icon_coin', total: p.meta.coins, gained: p.earnedCoins, gainColor: '#15803d' },
    { x: 116, icon: tokenIconKey, total: currentTokens, gained: p.tokenAmount, gainColor: '#c2410c' }
  ];
  rewardPills.forEach(rp => {
    const pBg = scene.add.graphics();
    pBg.fillStyle(COZY_PALETTE.creamWell, 1);
    pBg.fillRoundedRect(rp.x - 108, 68, 216, 56, 18);
    pBg.lineStyle(2, COZY_PALETTE.creamBorder, 1);
    pBg.strokeRoundedRect(rp.x - 108, 68, 216, 56, 18);
    shell.card.add(pBg);

    shell.card.add(addCozyIcon(scene, rp.x - 80, 96, rp.icon, 32));
    shell.card.add(
      scene.add
        .text(rp.x - 56, 96, `${rp.total.toLocaleString('en-US')}`, {
          fontFamily: 'sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: COZY_PALETTE.inkPrimary
        })
        .setOrigin(0, 0.5)
    );
    shell.card.add(
      scene.add
        .text(rp.x + 92, 96, `+${rp.gained}`, {
          fontFamily: 'sans-serif',
          fontSize: '16px',
          fontStyle: 'bold',
          color: rp.gainColor
        })
        .setOrigin(1, 0.5)
    );
  });

  // 5. Primary NEXT LEVEL button
  const nextBtn = createCozyButton(scene, {
    x: 0,
    y: 174,
    width: 452,
    height: 68,
    label: 'NEXT LEVEL',
    iconKey: 'ui_icon_play',
    iconSize: 32,
    fontSize: '22px',
    tone: 'emerald',
    soundMgr: p.soundMgr,
    onClick: p.onNextLevel
  });
  shell.card.add(nextBtn.container);

  // 6. Utility Icon Buttons (Replay & Home)
  const replayBtn = createCozyButton(scene, {
    x: -74,
    y: 268,
    width: 126,
    height: 54,
    label: 'Replay',
    iconKey: 'ui_icon_retry',
    iconSize: 24,
    fontSize: '15px',
    tone: 'neutral',
    soundMgr: p.soundMgr,
    onClick: p.onReplay
  });
  const homeBtn = createCozyButton(scene, {
    x: 74,
    y: 268,
    width: 126,
    height: 54,
    label: 'Home',
    iconKey: 'ui_icon_home',
    iconSize: 24,
    fontSize: '15px',
    tone: 'neutral',
    soundMgr: p.soundMgr,
    onClick: p.onHome
  });
  shell.card.add([replayBtn.container, homeBtn.container]);

  shell.onDestroy(() => {
    mascot.destroy();
  });

  return { modal: shell.root, mascot };
}

export interface DeadlockModalParams {
  failedLevel: number;
  reason: string;
  lostLife: boolean;
  deadlockStrikes: number;
  lostStreak: number;
  pct: number;
  moves: number;
  parMoves: number;
  timeStr: string;
  canExtraTube: boolean;
  meta: MetaState;
  soundMgr: SoundManager;
  onUndo: () => void;
  onExtraTube: () => void;
  onShuffle: () => void;
  onRetry: () => void;
  onSaveFlame: () => { ok: boolean; cost: number };
  onHome: () => void;
  onSettings: () => void;
  onClosed?: () => void;
}

export function openDeadlockModal(
  scene: Phaser.Scene,
  p: DeadlockModalParams
): { modal: Phaser.GameObjects.Container; mascot: CapybaraMascot } {
  const bannerTitle = p.lostLife
    ? 'LEVEL FAILED (-1 LIFE)'
    : `OUT OF MOVES (${p.deadlockStrikes}/3)`;

  const shell = createModalShell(scene, {
    width: 540,
    height: 705,
    title: bannerTitle,
    bannerFlavor: p.lostLife ? 'coral' : 'gold',
    bannerScale: 1.0,
    showClose: true,
    depth: 1000,
    soundMgr: p.soundMgr,
    onClose: p.onClosed
  });

  // 1. Subtitle pill
  const reasonLabel = p.reason === 'doomed' ? 'DOOMED BOARD' : p.reason === 'closed_cycle' ? 'CLOSED LOOP' : 'NO MOVES LEFT';
  const subWell = scene.add.graphics();
  subWell.fillStyle(COZY_PALETTE.creamWell, 1);
  subWell.fillRoundedRect(-205, -296, 410, 34, 17);
  subWell.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  subWell.strokeRoundedRect(-205, -296, 410, 34, 17);
  shell.card.add(subWell);

  const subStr = p.lostStreak > 0
    ? `LEVEL ${p.failedLevel}  ·  ${reasonLabel}  ·  STREAK LOST (${p.lostStreak})`
    : `LEVEL ${p.failedLevel}  ·  ${reasonLabel}`;
  const subTxt = scene.add
    .text(0, -279, subStr, {
      fontFamily: 'sans-serif',
      fontSize: '12px',
      fontStyle: 'bold',
      color: p.lostStreak > 0 ? '#c2410c' : COZY_PALETTE.inkBody
    })
    .setOrigin(0.5);
  shell.card.add(subTxt);

  // 2. Sad Capybara Mascot spotlight
  const sadGlow = scene.add.graphics();
  sadGlow.fillStyle(COZY_PALETTE.coralFace, 0.12);
  sadGlow.fillCircle(0, -162, 82);
  shell.card.add(sadGlow);

  const outfit = p.meta.getTheme().id === 'christmas' ? 'winter' : 'default';
  const mascot = new CapybaraMascot(scene, 360, scene.scale.height / 2 - 78, 156, 1005, outfit, false);
  mascot.react('sad', true);
  shell.card.add(addCozyIcon(scene, 118, -196, 'ui_icon_heart_cracked', 48));

  // 3. Progress Card
  const progPanel = scene.add.graphics();
  progPanel.fillStyle(COZY_PALETTE.creamWell, 1);
  progPanel.fillRoundedRect(-232, -52, 464, 96, 20);
  progPanel.lineStyle(2, COZY_PALETTE.creamBorder, 1);
  progPanel.strokeRoundedRect(-232, -52, 464, 96, 20);
  shell.card.add(progPanel);

  shell.card.add(
    scene.add.text(-210, -34, `PROGRESS  ·  ${p.pct}%`, {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    })
  );
  shell.card.add(
    scene.add
      .text(210, -34, `Moves: ${p.moves}/${p.parMoves}  ·  ${p.timeStr}`, {
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(1, 0)
  );

  const barW = 420;
  const fillW = Math.max(22, Math.round((barW * p.pct) / 100));
  const barG = scene.add.graphics();
  barG.fillStyle(COZY_PALETTE.creamWellDark, 1);
  barG.fillRoundedRect(-210, 6, barW, 18, 9);
  barG.fillStyle(COZY_PALETTE.goldFace, 1);
  barG.fillRoundedRect(-210, 6, fillW, 18, 9);
  barG.lineStyle(2, COZY_PALETTE.outline, 0.8);
  barG.strokeRoundedRect(-210, 6, barW, 18, 9);
  shell.card.add(barG);

  // 4. Rescue Row (Undo, +Tube, Shuffle)
  const undoBtn = createCozyButton(scene, {
    x: -158,
    y: 96,
    width: 144,
    height: 56,
    label: 'UNDO',
    iconKey: 'ui_icon_undo',
    iconSize: 24,
    fontSize: '14px',
    tone: 'emerald',
    soundMgr: p.soundMgr,
    onClick: () => {
      shell.close(false);
      p.onUndo();
    }
  });
  const extraBtn = createCozyButton(scene, {
    x: 0,
    y: 96,
    width: 144,
    height: 56,
    label: p.canExtraTube ? '+TUBE' : 'USED',
    iconKey: 'ui_icon_tube',
    iconSize: 24,
    fontSize: '14px',
    tone: p.canExtraTube ? 'gold' : 'disabled',
    disabled: !p.canExtraTube,
    soundMgr: p.soundMgr,
    onClick: () => {
      if (!p.canExtraTube) return;
      shell.close(false);
      p.onExtraTube();
    }
  });
  const shuffleBtn = createCozyButton(scene, {
    x: 158,
    y: 96,
    width: 144,
    height: 56,
    label: 'SHUFFLE',
    iconKey: 'ui_icon_shuffle',
    iconSize: 24,
    fontSize: '13px',
    tone: 'lavender',
    soundMgr: p.soundMgr,
    onClick: () => {
      shell.close(false);
      p.onShuffle();
    }
  });
  shell.card.add([undoBtn.container, extraBtn.container, shuffleBtn.container]);

  // 5. Primary Retry + Streak Rescue
  const rescueCost = getStreakRescueCost(p.lostStreak);
  const hasStreakToRescue = p.lostStreak > 0 && rescueCost > 0;
  const retryX = hasStreakToRescue ? -116 : 0;
  const retryW = hasStreakToRescue ? 222 : 460;

  const retryBtn = createCozyButton(scene, {
    x: retryX,
    y: 176,
    width: retryW,
    height: 64,
    label: 'TRY AGAIN',
    iconKey: 'ui_icon_retry',
    iconSize: 28,
    fontSize: hasStreakToRescue ? '17px' : '20px',
    tone: 'coral',
    soundMgr: p.soundMgr,
    onClick: () => {
      shell.close(false);
      p.onRetry();
    }
  });
  shell.card.add(retryBtn.container);

  if (hasStreakToRescue) {
    let rescued = false;
    const canAfford = p.meta.coins >= rescueCost;
    const rescueBtn = createCozyButton(scene, {
      x: 116,
      y: 176,
      width: 222,
      height: 64,
      label: `SAVE FLAME`,
      subLabel: `-${rescueCost} Coins`,
      iconKey: 'ui_icon_flame',
      iconSize: 28,
      fontSize: '15px',
      tone: canAfford ? 'gold' : 'neutral',
      soundMgr: p.soundMgr,
      onClick: () => {
        if (rescued) return;
        const res = p.onSaveFlame();
        if (!res.ok) {
          p.soundMgr.playInvalid();
          const warnBg = scene.add.graphics();
          warnBg.fillStyle(COZY_PALETTE.coralFace, 1);
          warnBg.fillRoundedRect(24, 114, 184, 28, 12);
          warnBg.lineStyle(2, COZY_PALETTE.outline, 1);
          warnBg.strokeRoundedRect(24, 114, 184, 28, 12);
          const warnTxt = scene.add
            .text(116, 128, `Need ${res.cost - p.meta.coins} more Coins!`, {
              fontFamily: 'sans-serif',
              fontSize: '12px',
              fontStyle: 'bold',
              color: '#ffffff'
            })
            .setOrigin(0.5);
          shell.card.add([warnBg, warnTxt]);
          scene.tweens.add({
            targets: [warnBg, warnTxt],
            y: '-=16',
            alpha: 0,
            duration: 950,
            onComplete: () => {
              warnBg.destroy();
              warnTxt.destroy();
            }
          });
          return;
        }
        rescued = true;
        subTxt.setText(`LEVEL ${p.failedLevel}  ·  ${reasonLabel}  ·  FLAME SAVED (${p.lostStreak})`).setColor('#15803d');
        rescueBtn.setEnabled(false, 'emerald');
        rescueBtn.setLabel(`SAVED (${p.lostStreak})`);
      }
    });
    shell.card.add(rescueBtn.container);
  }

  // 6. Bottom Utility Buttons
  const homeBtn = createCozyButton(scene, {
    x: -76,
    y: 268,
    width: 132,
    height: 54,
    label: 'Home',
    iconKey: 'ui_icon_home',
    iconSize: 24,
    fontSize: '15px',
    tone: 'neutral',
    soundMgr: p.soundMgr,
    onClick: () => {
      shell.close(false);
      p.onHome();
    }
  });
  const setBtn = createCozyButton(scene, {
    x: 76,
    y: 268,
    width: 132,
    height: 54,
    label: 'Settings',
    iconKey: 'ui_icon_settings',
    iconSize: 24,
    fontSize: '15px',
    tone: 'neutral',
    soundMgr: p.soundMgr,
    onClick: () => {
      shell.close(false);
      p.onSettings();
    }
  });
  shell.card.add([homeBtn.container, setBtn.container]);

  shell.onDestroy(() => {
    mascot.destroy();
  });

  return { modal: shell.root, mascot };
}

export function openGetBoosterModal(
  scene: Phaser.Scene,
  kind: 'hint' | 'tube' | 'shuffle',
  meta: MetaState,
  soundMgr: SoundManager,
  onGrantAd: () => void,
  onBuyCoins: () => void,
  onClosed?: () => void
): Phaser.GameObjects.Container {
  const isHint = kind === 'hint';
  const isShuffle = kind === 'shuffle';
  const coinCost = isHint ? 20 : isShuffle ? 30 : 40;
  const title = isHint ? 'GET +1 HINT' : isShuffle ? 'GET +1 SHUFFLE' : 'GET +1 TUBE';
  const adLabel = isHint ? 'HINT' : isShuffle ? 'SHUFFLE' : 'TUBE';
  const iconKey = isHint ? 'ui_icon_hint' : isShuffle ? 'ui_icon_shuffle' : 'ui_icon_tube';

  const shell = createModalShell(scene, {
    width: 510,
    height: 460,
    title,
    bannerFlavor: 'gold',
    bannerScale: 0.94,
    depth: 1000,
    soundMgr,
    onClose: onClosed
  });

  shell.card.add(addCozyIcon(scene, 0, -130, iconKey, 74));

  shell.card.add(
    scene.add
      .text(0, -68, 'Out of boosters! Watch a short ad or unlock with coins:', {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody,
        align: 'center',
        wordWrap: { width: 420 }
      })
      .setOrigin(0.5)
  );

  const adBtn = createCozyButton(scene, {
    x: 0,
    y: 12,
    width: 410,
    height: 62,
    label: `WATCH AD (+1 ${adLabel})`,
    iconKey,
    iconSize: 28,
    fontSize: '17px',
    tone: 'emerald',
    soundMgr,
    onClick: () => {
      shell.close(false);
      onGrantAd();
    }
  });
  shell.card.add(adBtn.container);

  const canBuy = meta.coins >= coinCost;
  const buyBtn = createCozyButton(scene, {
    x: 0,
    y: 94,
    width: 410,
    height: 62,
    label: `BUY +1 (${coinCost} COINS)`,
    iconKey: 'ui_icon_coin',
    iconSize: 28,
    fontSize: '17px',
    tone: canBuy ? 'gold' : 'disabled',
    disabled: !canBuy,
    soundMgr,
    onClick: () => {
      if (!canBuy) return;
      shell.close(false);
      onBuyCoins();
    }
  });
  shell.card.add(buyBtn.container);

  const closeBtn = createCozyButton(scene, {
    x: 0,
    y: 172,
    width: 240,
    height: 48,
    label: 'CLOSE',
    fontSize: '15px',
    tone: 'neutral',
    soundMgr,
    onClick: () => shell.close(true)
  });
  shell.card.add(closeBtn.container);

  return shell.root;
}

export interface DebugModalCallbacks {
  tab: 'level' | 'state' | 'meta';
  progression: ProgressionState;
  meta: MetaState;
  energy: EnergyState;
  quests: DailyQuestState;
  session: GameSession;
  isDailyMode: boolean;
  fpsOverlayEnabled: boolean;
  soundMgr: SoundManager;
  onSwitchTab: (tab: 'level' | 'state' | 'meta') => void;
  onOpenChecker: () => void;
  onStartLevel: (lv: number, dailyDate?: string) => void;
  onSave: () => void;
  onBoardChanged: () => void;
  onOpenWin: () => void;
  onOpenFail: () => void;
  onOpenZeroLives: () => void;
  onToggleFps: () => void;
  onThemeChanged: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

export function openInSceneDebugModal(scene: Phaser.Scene, cb: DebugModalCallbacks): Phaser.GameObjects.Container {
  const m = scene.add.container(360, scene.scale.height / 2).setDepth(1000);
  const bg = scene.add.graphics();
  bg.fillStyle(0x000000, 0.85);
  bg.fillRect(-360, -scene.scale.height / 2, 720, scene.scale.height);
  bg.fillStyle(0x111620, 0.98);
  bg.fillRoundedRect(-295, -430, 590, 860, 24);
  bg.lineStyle(2, 0x00bbf9, 0.85);
  bg.strokeRoundedRect(-295, -430, 590, 860, 24);
  m.add(bg);

  m.add(
    scene.add
      .text(0, -388, 'ADMIN & DEBUG HUB', {
        fontSize: '24px',
        fontStyle: 'bold',
        color: '#38bdf8'
      })
      .setOrigin(0.5)
  );

  const makeBtn = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    fillColor: number,
    strokeColor: number,
    textColor: string,
    onClick: () => void,
    fontSize: string = '15px'
  ) => {
    const btn = scene.add.container(x, y);
    const bBg = scene.add.graphics();
    bBg.fillStyle(fillColor, 1);
    bBg.fillRoundedRect(-w / 2, -h / 2, w, h, 11);
    bBg.lineStyle(1.5, strokeColor, 0.9);
    bBg.strokeRoundedRect(-w / 2, -h / 2, w, h, 11);
    const bTxt = scene.add
      .text(0, 0, label, {
        fontFamily: 'sans-serif',
        fontSize,
        fontStyle: 'bold',
        color: textColor
      })
      .setOrigin(0.5);
    btn.add([bBg, bTxt]);
    btn.setSize(w, h).setInteractive({ useHandCursor: true });
    btn.on('pointerdown', onClick);
    m.add(btn);
    return btn;
  };

  const tabs: { id: 'level' | 'state' | 'meta'; x: number; label: string }[] = [
    { id: 'level', x: -182, label: 'LEVEL' },
    { id: 'state', x: 0, label: 'MODALS' },
    { id: 'meta', x: 182, label: 'META & DATA' }
  ];
  tabs.forEach(t => {
    const active = cb.tab === t.id;
    makeBtn(
      t.x,
      -335,
      170,
      40,
      t.label,
      active ? 0x0284c7 : 0x1e293b,
      active ? 0x38bdf8 : 0x475569,
      active ? '#ffffff' : '#94a3b8',
      () => cb.onSwitchTab(t.id),
      '15px'
    );
  });

  if (cb.tab === 'level') {
    makeBtn(
      0,
      -270,
      520,
      52,
      'ADMIN: LEVEL CHECKER & BATCH SCANNER',
      0x0d9488,
      0x2dd4bf,
      '#ffffff',
      cb.onOpenChecker,
      '17px'
    );

    const curLv = cb.progression.current_level;
    m.add(
      scene.add
        .text(0, -216, `Jump Level (Lv ${curLv} | Tier ${cb.progression.tier}${cb.isDailyMode ? ' | DAILY' : ''})`, {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#94a3b8'
        })
        .setOrigin(0.5)
    );

    const jumpSteps = [
      { x: -215, label: '-10', lv: Math.max(1, curLv - 10) },
      { x: -140, label: '-1', lv: Math.max(1, curLv - 1) },
      { x: -65, label: '+1', lv: curLv + 1 },
      { x: 10, label: '+10', lv: curLv + 10 }
    ];
    jumpSteps.forEach(js => {
      makeBtn(js.x, -172, 66, 40, js.label, 0x1e293b, 0x475569, '#e2e8f0', () => cb.onStartLevel(js.lv), '16px');
    });

    makeBtn(102, -172, 100, 40, 'Enter Lv', 0x0284c7, 0x38bdf8, '#ffffff', () => {
      const raw = typeof window !== 'undefined'
        ? window.prompt('Enter level number to test (e.g. 179, 282, 476):', String(curLv))
        : null;
      if (!raw) return;
      const parsed = parseInt(raw.trim(), 10);
      if (Number.isFinite(parsed) && parsed >= 1) {
        cb.onStartLevel(parsed);
      }
    }, '14px');

    makeBtn(212, -172, 98, 40, 'Daily', 0x7c3aed, 0xa78bfa, '#ffffff', () => {
      cb.onStartLevel(15, DailyQuestState.todayKey());
    }, '14px');

    makeBtn(0, -116, 520, 42, `Cycle Tier: Tier ${cb.progression.tier} (Tap to cycle 1..5)`, 0x1e293b, 0x38bdf8, '#38bdf8', () => {
      cb.progression.tier = (cb.progression.tier % 5) + 1;
      cb.onSave();
      cb.onSwitchTab('level');
    }, '15px');

    m.add(
      scene.add
        .text(0, -68, 'Active Board Manipulation', {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#cbd5e1'
        })
        .setOrigin(0.5)
    );

    makeBtn(-174, -24, 164, 44, 'Reveal Mystery (?)', 0x334155, 0x94a3b8, '#fde68a', () => {
      for (const col of cb.session.state.cols) {
        for (let i = 0; i < col.length; i++) {
          if (isHidden(col[i])) col[i] = trueColor(col[i]);
        }
      }
      cb.onClose();
      cb.onBoardChanged();
    }, '14px');

    makeBtn(0, -24, 164, 44, 'Unlock All Tubes', 0x334155, 0x94a3b8, '#fdba74', () => {
      cb.session.state.locks = cb.session.state.locks.map(() => null);
      cb.onClose();
      cb.onBoardChanged();
    }, '14px');

    makeBtn(174, -24, 164, 44, 'Auto-Solve Board', 0x059669, 0x34d399, '#ffffff', () => {
      const sol = Solver.solveState(cb.session.state, cb.session.level, 12000);
      if (sol.solved && sol.moves.length > 0) {
        cb.onClose();
        const gs = scene as unknown as { runDebugCommand?: (c: string) => void };
        gs.runDebugCommand?.('auto_solve');
      } else {
        window.alert(`No auto-solution found (${sol.nodes} nodes).`);
      }
    }, '14px');

    m.add(
      scene.add
        .text(0, 32, 'Feature Milestone Quick Jumps', {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#94a3b8'
        })
        .setOrigin(0.5)
    );

    makeBtn(-130, 82, 245, 44, 'Lv 1 · Tutorial', 0x1e293b, 0x64748b, '#ffffff', () => cb.onStartLevel(1));
    makeBtn(130, 82, 245, 44, 'Lv 6 · Mystery Ball ?', 0x1e293b, 0xfacc15, '#fef08a', () => cb.onStartLevel(6));
    makeBtn(-130, 140, 245, 44, 'Lv 11 · Locked Tube', 0x1e293b, 0xfb923c, '#fed7aa', () => cb.onStartLevel(11));
    makeBtn(130, 140, 245, 44, 'Lv 15 · HARD Milestone', 0x1e293b, 0xf43f5e, '#fecdd3', () => cb.onStartLevel(15));
  } else if (cb.tab === 'state') {
    m.add(
      scene.add
        .text(0, -270, 'Preview Popups & Alerts', {
          fontSize: '16px',
          fontStyle: 'bold',
          color: '#cbd5e1'
        })
        .setOrigin(0.5)
    );

    makeBtn(0, -216, 500, 48, 'WIN NOW (Preview Victory Modal)', 0x065f46, 0x34d399, '#6ee7b7', cb.onOpenWin);
    makeBtn(0, -146, 500, 48, 'FAIL NOW (Preview Deadlock Modal · No Moves)', 0x7f1d1d, 0xf87171, '#fecaca', cb.onOpenFail);

    m.add(
      scene.add
        .text(0, -34, `Energy & Strikes: ${cb.energy.lives}/${MAX_LIVES} Lives | ${cb.energy.deadlockStrikes}/3 Strikes`, {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#ffd166'
        })
        .setOrigin(0.5)
    );

    makeBtn(-130, 20, 245, 48, 'Full Lives (5/5)', 0x1e3a8a, 0x60a5fa, '#ffffff', () => {
      cb.energy.lives = MAX_LIVES;
      cb.energy.deadlockStrikes = 0;
      cb.onSave();
      cb.onSwitchTab('state');
    });

    makeBtn(130, 20, 245, 48, '+1 Deadlock Strike', 0x7c2d12, 0xfb923c, '#ffffff', () => {
      cb.energy.recordDeadlock();
      cb.onSave();
      cb.onSwitchTab('state');
    });

    makeBtn(0, 82, 500, 48, 'TEST 0 LIVES (Preview Countdown Modal)', 0x4c1d95, 0xa78bfa, '#ede9fe', cb.onOpenZeroLives);

    m.add(
      scene.add
        .text(0, 152, 'Quick SFX Preview', {
          fontSize: '15px',
          fontStyle: 'bold',
          color: '#94a3b8'
        })
        .setOrigin(0.5)
    );

    makeBtn(-170, 200, 155, 42, 'Select', 0x1e293b, 0x475569, '#e2e8f0', () => cb.soundMgr.playSelect(), '14px');
    makeBtn(0, 200, 155, 42, 'Collect', 0x1e293b, 0x475569, '#34d399', () => cb.soundMgr.playCollect(), '14px');
    makeBtn(170, 200, 155, 42, 'Deadlock', 0x1e293b, 0x475569, '#f87171', () => cb.soundMgr.playDeadlock(), '14px');
  } else {
    m.add(
      scene.add
        .text(
          0,
          -274,
          `Coins: ${cb.meta.coins} | Hints: ${cb.meta.hints} | Tubes: ${cb.meta.extraTubes} | Shuffles: ${cb.meta.shuffles} | Streak: ${cb.meta.winStreak}`,
          {
            fontSize: '13px',
            fontStyle: 'bold',
            color: '#fde68a'
          }
        )
        .setOrigin(0.5)
    );

    makeBtn(-130, -222, 245, 44, '+500 Coins', 0x854d0e, 0xfacc15, '#fef08a', () => {
      cb.meta.coins += 500;
      cb.onSave();
      cb.onSwitchTab('meta');
    });

    makeBtn(130, -222, 245, 44, '+5 All Boosters', 0x1e3a8a, 0x60a5fa, '#dbeafe', () => {
      cb.meta.hints += 5;
      cb.meta.extraTubes += 5;
      cb.meta.shuffles += 5;
      cb.onSave();
      cb.onSwitchTab('meta');
    });

    makeBtn(-130, -166, 245, 44, '+50 Event Tokens', 0x155e75, 0x22d3ee, '#cffafe', () => {
      cb.meta.snowflakes += 50;
      cb.meta.yuzu += 50;
      cb.onSave();
      cb.onSwitchTab('meta');
    }, '14px');

    makeBtn(130, -166, 245, 44, '+1 Win Streak', 0x9a3412, 0xfb923c, '#ffedd5', () => {
      cb.meta.winStreak += 1;
      cb.meta.bestStreak = Math.max(cb.meta.bestStreak, cb.meta.winStreak);
      cb.onSave();
      cb.onSwitchTab('meta');
    });

    const themes = getAvailableThemes();
    makeBtn(-130, -96, 245, 44, `Cycle Theme (${cb.meta.activeTheme})`, 0x312e81, 0x818cf8, '#e0e7ff', () => {
      const idx = themes.findIndex(t => t.id === cb.meta.activeTheme);
      const next = themes[(idx + 1) % themes.length];
      if (!cb.meta.unlockedThemes.includes(next.id)) cb.meta.unlockedThemes.push(next.id);
      cb.meta.activeTheme = next.id;
      cb.onSave();
      cb.onThemeChanged();
      cb.onSwitchTab('meta');
    }, '13px');

    makeBtn(130, -96, 245, 44, 'Unlock All Themes', 0x334155, 0x94a3b8, '#f8fafc', () => {
      for (const t of themes) {
        if (!cb.meta.unlockedThemes.includes(t.id)) cb.meta.unlockedThemes.push(t.id);
      }
      cb.onSave();
      cb.onSwitchTab('meta');
    }, '14px');

    makeBtn(-130, -34, 245, 44, 'Complete Daily Quests', 0x065f46, 0x34d399, '#d1fae5', () => {
      cb.quests.record('win_levels', 10);
      cb.quests.record('collect_tubes', 50);
      cb.quests.record('perfect_win', 5);
      cb.onSave();
      cb.onSwitchTab('meta');
    }, '14px');

    makeBtn(130, -34, 245, 44, 'Reset Daily Quests', 0x334155, 0x94a3b8, '#e2e8f0', () => {
      cb.quests.dateStr = '';
      cb.quests.syncDate();
      cb.onSave();
      cb.onSwitchTab('meta');
    }, '14px');

    const summary = AnalyticsService.summarize();
    m.add(
      scene.add
        .text(0, 36, `Analytics: Starts ${summary.totalStarts} | Wins ${summary.totalWins} (${summary.winRatePct}%) | Deadlocks ${summary.totalDeadlocks}`, {
          fontSize: '13px',
          color: '#94a3b8',
          wordWrap: { width: 520 },
          align: 'center'
        })
        .setOrigin(0.5)
    );

    makeBtn(-130, 92, 245, 44, 'Log Analytics (Console)', 0x1e293b, 0x38bdf8, '#7dd3fc', () => {
      console.log('[Analytics Summary]', AnalyticsService.summarize());
      console.log('[Analytics Events]', AnalyticsService.getEvents());
    }, '14px');

    makeBtn(130, 92, 245, 44, 'Clear Analytics', 0x1e293b, 0x64748b, '#cbd5e1', () => {
      AnalyticsService.clear();
      cb.onSwitchTab('meta');
    }, '14px');

    makeBtn(0, 160, 500, 48, 'RESET ALL SAVE DATA (Return to Lv 1)', 0x7f1d1d, 0xef4444, '#fecaca', () => {
      if (typeof window !== 'undefined' && !window.confirm('Reset all save data and return to Level 1?')) {
        return;
      }
      cb.onResetAll();
    }, '15px');
  }

  makeBtn(
    -130,
    375,
    245,
    44,
    cb.fpsOverlayEnabled ? 'FPS Overlay: ON' : 'FPS Overlay: OFF',
    cb.fpsOverlayEnabled ? 0x065f46 : 0x1e293b,
    cb.fpsOverlayEnabled ? 0x34d399 : 0x475569,
    cb.fpsOverlayEnabled ? '#6ee7b7' : '#cbd5e1',
    () => {
      cb.onToggleFps();
      cb.onSwitchTab(cb.tab);
    },
    '14px'
  );

  const closeBtn = scene.add
    .text(130, 375, 'CLOSE', { fontSize: '20px', fontStyle: 'bold', color: '#94a3b8' })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  closeBtn.on('pointerdown', cb.onClose);
  m.add(closeBtn);

  return m;
}

export interface AdminCheckerParams {
  session: GameSession;
  progression: ProgressionState;
  isDailyMode: boolean;
  scanSummary?: LevelAuditSummary;
  fromGlobalHub: boolean;
  onScanComplete: (summary: LevelAuditSummary) => void;
  onAutoSolve: (moves: { src: number; j: number; dst: number }[]) => void;
  onJumpFailLevel: (tier: number, levelNum: number) => void;
  onBack: () => void;
  onClose: () => void;
}

export function openAdminLevelCheckerModal(scene: Phaser.Scene, p: AdminCheckerParams): Phaser.GameObjects.Container {
  const m = scene.add.container(360, scene.scale.height / 2).setDepth(1000);
  const bg = scene.add.graphics();
  bg.fillStyle(0x000000, 0.88);
  bg.fillRect(-360, -scene.scale.height / 2, 720, scene.scale.height);
  bg.fillStyle(0x0f172a, 0.98);
  bg.fillRoundedRect(-310, -470, 620, 940, 24);
  bg.lineStyle(2, 0x2dd4bf, 0.85);
  bg.strokeRoundedRect(-310, -470, 620, 940, 24);
  m.add(bg);

  m.add(
    scene.add
      .text(0, -425, 'ADMIN: LEVEL CHECKER & DIAGNOSTICS', {
        fontSize: '23px',
        fontStyle: 'bold',
        color: '#2dd4bf'
      })
      .setOrigin(0.5)
  );

  const lv = p.session.level;
  const curLvNum = p.isDailyMode ? 15 : p.progression.current_level;
  const tier = p.isDailyMode ? 2 : p.progression.tier;
  const valErrs = lv.validate();
  const invErr = lv.checkInvariant();
  const sol = checkBoard(lv, p.session.state);
  const initialBoard = EngineCore.initialState(lv);
  const initial = initialBoard.stateKey() === p.session.state.stateKey()
    ? sol
    : checkBoard(lv, initialBoard);

  const diagBox = scene.add.graphics();
  diagBox.fillStyle(0x1e293b, 0.95);
  diagBox.fillRoundedRect(-275, -380, 550, 180, 16);
  diagBox.lineStyle(1.5, valErrs.length === 0 && invErr === '' ? 0x10b981 : 0xef4444, 0.8);
  diagBox.strokeRoundedRect(-275, -380, 550, 180, 16);
  m.add(diagBox);

  const diagText = [
    `Lv ${curLvNum} | ${p.isDailyMode ? 'Daily' : 'Campaign'} | Tier ${tier} | ${p.session.moves} moves played`,
    'Original: ' + describeCheck(initial),
    'Current: ' + describeCheck(sol),
    ...valErrs,
    invErr
  ]
    .filter(Boolean)
    .join('\n');

  m.add(
    scene.add.text(-255, -365, diagText, {
      fontSize: '15px',
      color: '#e2e8f0',
      lineSpacing: 8,
      wordWrap: { width: 510 }
    })
  );

  const copyBtn = scene.add.container(-135, -230);
  const copyBg = scene.add.graphics();
  copyBg.fillStyle(0x334155, 1);
  copyBg.fillRoundedRect(-115, -18, 230, 36, 10);
  const copyTxt = scene.add
    .text(0, 0, 'Copy level code', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#f8fafc'
    })
    .setOrigin(0.5);
  copyBtn.add([copyBg, copyTxt]);
  copyBtn.setSize(230, 36).setInteractive({ useHandCursor: true });
  copyBtn.on('pointerdown', async () => {
    try {
      await navigator.clipboard.writeText(lv.toStringSpec());
      copyTxt.setText('Copied');
    } catch {
      window.prompt('Copy level code', lv.toStringSpec());
    }
  });
  m.add(copyBtn);

  const autoBtn = scene.add.container(135, -230);
  const autoBg = scene.add.graphics();
  autoBg.fillStyle(sol.status === 'solved' && sol.moves.length > 0 ? 0x059669 : 0x475569, 1);
  autoBg.fillRoundedRect(-115, -18, 230, 36, 10);
  const autoTxt = scene.add
    .text(0, 0, sol.status === 'solved' ? `Auto-solve (${sol.moves.length} steps)` : 'Unsolvable', {
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#ffffff'
    })
    .setOrigin(0.5);
  autoBtn.add([autoBg, autoTxt]);
  if (sol.status === 'solved' && sol.moves.length > 0) {
    autoBtn.setSize(230, 36).setInteractive({ useHandCursor: true });
    autoBtn.on('pointerdown', () => p.onAutoSolve([...sol.moves]));
  }
  m.add(autoBtn);

  m.add(
    scene.add
      .text(0, -165, 'BATCH LEVEL RANGE SCANNER (ACROSS 5 TIERS)', {
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#38bdf8'
      })
      .setOrigin(0.5)
  );

  const scanButton = scene.add
    .text(0, -120, 'Scan level range...', {
      fontSize: '17px',
      fontStyle: 'bold',
      backgroundColor: '#1d4ed8',
      color: '#ffffff',
      padding: { x: 24, y: 10 }
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  scanButton.on('pointerdown', () => {
    const raw = window.prompt('Enter a level or range (e.g. 179 or 101-300)', '1-100');
    if (raw === null) return;
    const range = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(raw.trim());
    const from = Number(range?.[1]);
    const to = Number(range?.[2] ?? from);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from) {
      window.alert('Enter a positive level or an ascending range.');
      return;
    }
    const summary = auditLevelRange(from, to, [1, 2, 3, 4, 5], 100);
    p.onScanComplete(summary);
  });
  m.add(scanButton);

  const resBox = scene.add.graphics();
  resBox.fillStyle(0x1e293b, 0.9);
  resBox.fillRoundedRect(-275, -75, 550, 430, 16);
  resBox.lineStyle(1.5, 0x334155, 1);
  resBox.strokeRoundedRect(-275, -75, 550, 430, 16);
  m.add(resBox);

  if (!p.scanSummary) {
    m.add(
      scene.add
        .text(0, 120, 'Select a level range above to scan.\nAudits generator, validate(), invariant(),\nand verifyWitness() across all tiers.', {
          fontSize: '17px',
          color: '#94a3b8',
          align: 'center',
          lineSpacing: 8
        })
        .setOrigin(0.5)
    );
  } else {
    const errCount = p.scanSummary.failures.length;
    const summaryHeader = errCount === 0
      ? `PASS Lv ${p.scanSummary.fromLevel}..${p.scanSummary.toLevel}: Scanned ${p.scanSummary.totalChecked} combos — 0 ERRORS`
      : `FAIL Lv ${p.scanSummary.fromLevel}..${p.scanSummary.toLevel}: Found ${errCount}/${p.scanSummary.totalChecked} failures`;
    m.add(
      scene.add
        .text(0, -45, summaryHeader, {
          fontSize: '16px',
          fontStyle: 'bold',
          color: errCount === 0 ? '#10b981' : '#f87171',
          wordWrap: { width: 510 },
          align: 'center'
        })
        .setOrigin(0.5)
    );

    if (errCount === 0) {
      m.add(
        scene.add
          .text(0, 120, 'All scanned levels generated cleanly\nand passed witness verification.', {
            fontSize: '17px',
            color: '#cbd5e1',
            align: 'center',
            lineSpacing: 8
          })
          .setOrigin(0.5)
      );
    } else {
      const shown = p.scanSummary.failures.slice(0, 7);
      const exportFailures = scene.add
        .text(0, 382, 'Export scan failures .md', {
          fontSize: '16px',
          color: '#38bdf8'
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      exportFailures.on('pointerdown', () => {
        const rows = p.scanSummary!.failures.map(failure =>
          [
            `## Level ${failure.levelNum}, tier ${failure.tier}`,
            '',
            `Campaign seed ${failure.levelNum * 997 + 13} | ${failure.badge} | ${failure.error}`,
            '',
            failure.specText ? 'Original board: `' + failure.specText + '`' : 'Generation failed before a board was available.',
            '',
            'Parameters: `' + JSON.stringify(failure.params) + '`',
            ''
          ].join('\n')
        );
        const text = ['# Campaign scan failures', '', ...rows].join('\n');
        const ok = downloadTextFile(`scan-${p.scanSummary!.fromLevel}-${p.scanSummary!.toLevel}.md`, text, 'text/markdown;charset=utf-8');
        if (!ok) exportFailures.setText('Download unavailable');
      });
      m.add(exportFailures);

      shown.forEach((fail, idx) => {
        const yPos = 10 + idx * 46;
        m.add(
          scene.add
            .text(-250, yPos, `Lv ${fail.levelNum} (T${fail.tier}): ${fail.error}`, {
              fontSize: '14px',
              color: '#fca5a5'
            })
            .setOrigin(0, 0.5)
        );

        const jumpFailBtn = scene.add.container(205, yPos);
        const jfBg = scene.add.graphics();
        jfBg.fillStyle(0xdc2626, 1);
        jfBg.fillRoundedRect(-48, -16, 96, 32, 8);
        const jfTxt = scene.add
          .text(0, 0, 'Test now', {
            fontSize: '13px',
            fontStyle: 'bold',
            color: '#ffffff'
          })
          .setOrigin(0.5);
        jumpFailBtn.add([jfBg, jfTxt]);
        jumpFailBtn.setSize(96, 32).setInteractive({ useHandCursor: true });
        jumpFailBtn.on('pointerdown', () => p.onJumpFailLevel(fail.tier, fail.levelNum));
        m.add(jumpFailBtn);
      });

      if (errCount > shown.length) {
        m.add(
          scene.add
            .text(0, 335, `... and ${errCount - shown.length} more errors (see Console)`, {
              fontSize: '13px',
              color: '#94a3b8'
            })
            .setOrigin(0.5)
        );
        console.warn('[Admin Level Scan Failures]', p.scanSummary.failures);
      }
    }
  }

  const backBtn = scene.add
    .text(-100, 415, '< Back to Debug', {
      fontSize: '20px',
      color: '#38bdf8'
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  backBtn.on('pointerdown', p.onBack);

  const closeBtn = scene.add
    .text(110, 415, 'CLOSE', {
      fontSize: '20px',
      color: '#94a3b8'
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  closeBtn.on('pointerdown', p.onClose);

  m.add([backBtn, closeBtn]);
  return m;
}
