import Phaser from 'phaser';
import { getMascotOverride } from '../core/debug';
import { COZY_PALETTE } from '../config/ui_colors';
import { createModalShell, addCozyIcon } from '../ui/cozy_kit';
import { SoundManager } from '../audio/sound';

export type CapybaraMood = 'idle' | 'found' | 'cheer' | 'sad' | 'think' | 'dizzy' | 'yawn';
export type CapybaraOutfit = 'default' | 'winter';

export interface AvatarChoice {
  id: string;
  label: string;
  textureKey: string;
}

export const ANIMAL_AVATARS: AvatarChoice[] = [
  { id: 'animal_7', label: 'Capybara', textureKey: 'ball_classic_glass_7' },
  { id: 'animal_0', label: 'Cat', textureKey: 'ball_classic_glass_0' },
  { id: 'animal_1', label: 'Bunny', textureKey: 'ball_classic_glass_1' },
  { id: 'animal_2', label: 'Duck', textureKey: 'ball_classic_glass_2' },
  { id: 'animal_3', label: 'Frog', textureKey: 'ball_classic_glass_3' },
  { id: 'animal_4', label: 'Penguin', textureKey: 'ball_classic_glass_4' },
  { id: 'animal_5', label: 'Owl', textureKey: 'ball_classic_glass_5' },
  { id: 'animal_6', label: 'Fox', textureKey: 'ball_classic_glass_6' },
  { id: 'animal_8', label: 'Dino', textureKey: 'ball_classic_glass_8' },
];

export function resolveAvatarTexture(scene: Phaser.Scene, avatarId?: string): string {
  const found = ANIMAL_AVATARS.find((a) => a.id === avatarId);
  if (found && scene.textures.exists(found.textureKey)) {
    return found.textureKey;
  }
  if (scene.textures.exists('ball_classic_glass_7')) return 'ball_classic_glass_7';
  return scene.textures.exists('capybara_static') ? 'capybara_static' : '';
}

export function openAvatarPickerModal(
  scene: Phaser.Scene,
  currentId: string | undefined,
  onPick: (chosenId: string, textureKey: string) => void,
  soundMgr?: SoundManager,
  onDismiss?: () => void
): Phaser.GameObjects.Container {
  const shell = createModalShell(scene, {
    width: 540,
    height: 620,
    title: 'CHOOSE AVATAR',
    bannerFlavor: 'gold',
    bannerScale: 0.92,
    depth: 1200,
    soundMgr,
    onClose: onDismiss
  });

  shell.card.add(
    scene.add
      .text(0, -238, 'Pick your favorite companion portrait', {
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: COZY_PALETTE.inkBody
      })
      .setOrigin(0.5)
  );

  const activeId = currentId || 'animal_7';
  ANIMAL_AVATARS.forEach((av, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = (col - 1) * 156;
    const cy = -126 + row * 150;
    const isSelected = av.id === activeId;

    const card = scene.add.container(cx, cy);
    const cg = scene.add.graphics();
    cg.fillStyle(COZY_PALETTE.shadow, 0.14);
    cg.fillRoundedRect(-66, -60, 132, 132, 22);
    cg.fillStyle(isSelected ? 0xdcfce7 : COZY_PALETTE.creamWell, 1);
    cg.fillRoundedRect(-66, -64, 132, 132, 22);
    cg.lineStyle(isSelected ? 3.5 : 2, isSelected ? COZY_PALETTE.emeraldFace : COZY_PALETTE.creamBorder, 1);
    cg.strokeRoundedRect(-66, -64, 132, 132, 22);
    card.add(cg);

    if (scene.textures.exists(av.textureKey)) {
      card.add(scene.add.image(0, -10, av.textureKey).setDisplaySize(78, 78));
    }
    card.add(
      scene.add
        .text(0, 46, av.label, {
          fontFamily: 'sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: isSelected ? '#15803d' : COZY_PALETTE.inkPrimary
        })
        .setOrigin(0.5)
    );

    if (isSelected) {
      card.add(addCozyIcon(scene, 48, -46, 'ui_icon_check', 26, COZY_PALETTE.emeraldFace));
    }

    card.setSize(132, 132).setInteractive({ useHandCursor: true });
    card.on('pointerdown', () => {
      onPick(av.id, av.textureKey);
      shell.close(false);
    });
    shell.card.add(card);
  });

  return shell.root;
}

const RIG_KEY = 'animal:capybara';
const DESIGN_HEIGHT = 200;
const SHEET_KEY = 'capybara_noel_sheet';
const ANIM_KEY = 'capybara_noel_idle';
const STATIC_KEY = 'capybara_static';

export function preloadCapybara(scene: Phaser.Scene): void {
  const anyLoad = scene.load as any;
  if (typeof anyLoad.rigby === 'function' && !scene.cache.custom?.rigby2d?.has(RIG_KEY)) {
    anyLoad.rigby(
      RIG_KEY,
      'assets/animals/rigby/capybara/capybara.json',
      'assets/animals/rigby/capybara/capybara.atlas'
    );
  }
  if (!scene.textures.exists(SHEET_KEY)) {
    scene.load.spritesheet(SHEET_KEY, 'assets/animals/capybara_noel_sheet.png', {
      frameWidth: 256,
      frameHeight: 256
    });
  }
  if (!scene.textures.exists(STATIC_KEY)) {
    scene.load.image(STATIC_KEY, 'assets/animals/capybara.png');
  }
}

export class CapybaraMascot {
  private scene: Phaser.Scene;
  private skeleton: any = null;
  private sprite: Phaser.GameObjects.Sprite | null = null;
  private fallbackImg: Phaser.GameObjects.Image | null = null;
  private hitZone: Phaser.GameObjects.Zone | null = null;
  private currentMood: CapybaraMood = 'idle';
  private baseY: number = 0;
  private baseScale: number = 1;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    heightPx: number,
    depth = 10,
    outfit: CapybaraOutfit = 'default',
    interactive = true,
    onTap?: () => void
  ) {
    this.scene = scene;
    const override = getMascotOverride();
    const useEventMascot = override === 'event' || (override === 'auto' && outfit === 'winter');

    const anyAdd = scene.add as any;
    const isWebGL = scene.sys.game.renderer.type === Phaser.WEBGL;
    const hasRig = isWebGL && typeof anyAdd.rigby === 'function' && scene.cache.custom?.rigby2d?.has(RIG_KEY);

    if (useEventMascot && scene.textures.exists(SHEET_KEY)) {
      if (!scene.anims.exists(ANIM_KEY)) {
        scene.anims.create({
          key: ANIM_KEY,
          frames: scene.anims.generateFrameNumbers(SHEET_KEY, { start: 0, end: 15 }),
          frameRate: 14,
          repeat: -1
        });
      }
      this.baseScale = heightPx / 256;
      this.baseY = y - heightPx * 0.5;
      this.sprite = scene.add.sprite(x, this.baseY, SHEET_KEY, 0);
      this.sprite.setScale(this.baseScale);
      this.sprite.setDepth(depth);
      this.sprite.play(ANIM_KEY);
    } else if (hasRig) {
      this.skeleton = anyAdd.rigby(x, y, RIG_KEY, 'idle', true);
      this.skeleton.setScale(heightPx / DESIGN_HEIGHT);
      this.skeleton.setDepth(depth);
      if (override === 'core') {
        this.setOutfit('default');
      } else if (outfit !== 'default') {
        this.setOutfit(outfit);
      }
    } else if (scene.textures.exists(STATIC_KEY)) {
      this.baseY = y - heightPx * 0.5;
      this.fallbackImg = scene.add.image(x, this.baseY, STATIC_KEY);
      this.baseScale = heightPx / Math.max(this.fallbackImg.height, 1);
      this.fallbackImg.setScale(this.baseScale);
      this.fallbackImg.setDepth(depth);
      scene.tweens.add({
        targets: this.fallbackImg,
        scaleY: this.baseScale * 0.96,
        scaleX: this.baseScale * 1.03,
        duration: 1300,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }

    // Invisible tap zone for interactive cheer/reaction
    if (interactive) {
      this.hitZone = scene.add.zone(x, y - heightPx * 0.5, heightPx * 0.95, heightPx)
        .setDepth(depth + 1)
        .setInteractive({ useHandCursor: true });
      this.hitZone.on('pointerdown', () => {
        this.react('cheer', false);
        onTap?.();
      });
    }
  }

  public setOutfit(outfit: CapybaraOutfit): this {
    if (this.skeleton && typeof this.skeleton.setSkin === 'function') {
      try {
        this.skeleton.setSkin(outfit);
      } catch {
        // Fallback silently if skin is absent
      }
    }
    return this;
  }

  public react(mood: CapybaraMood, loop = false, onComplete?: () => void): void {
    if (this.skeleton) {
      if (this.currentMood === mood && loop) return;
      this.currentMood = mood;
      this.skeleton.play(mood, loop, 0.16);
      if (!loop && mood !== 'idle') {
        this.skeleton.queue('idle', true, 0.2);
        this.currentMood = 'idle';
      }
      if (onComplete) {
        this.scene.time.delayedCall(900, onComplete);
      }
      return;
    }

    const target = this.sprite ?? this.fallbackImg;
    if (!target || !this.scene) {
      if (onComplete) onComplete();
      return;
    }

    this.scene.tweens.killTweensOf(target);
    target.setY(this.baseY);
    target.setScale(this.baseScale);

    if (mood === 'cheer' || mood === 'found') {
      this.scene.tweens.add({
        targets: target,
        y: this.baseY - 14,
        scaleX: this.baseScale * 1.05,
        scaleY: this.baseScale * 0.96,
        duration: 160,
        yoyo: true,
        ease: 'Quad.easeOut',
        onComplete: () => {
          target.setY(this.baseY);
          target.setScale(this.baseScale);
          if (onComplete) onComplete();
        }
      });
      return;
    }

    if (mood === 'sad') {
      this.scene.tweens.add({
        targets: target,
        y: this.baseY + 4,
        scaleY: this.baseScale * 0.94,
        scaleX: this.baseScale * 1.04,
        duration: 380,
        yoyo: true,
        ease: 'Sine.easeInOut',
        onComplete
      });
      return;
    }

    if (onComplete) onComplete();
  }

  public setDepth(depth: number): this {
    this.skeleton?.setDepth(depth);
    this.sprite?.setDepth(depth);
    this.fallbackImg?.setDepth(depth);
    this.hitZone?.setDepth(depth + 1);
    return this;
  }

  public setPosition(x: number, y: number): this {
    this.skeleton?.setPosition(x, y);
    const target = this.sprite ?? this.fallbackImg;
    if (target) {
      this.baseY = y - target.displayHeight * 0.5;
      target.setPosition(x, this.baseY);
    }
    if (this.hitZone) {
      this.hitZone.setPosition(x, y - this.hitZone.height * 0.5);
    }
    return this;
  }

  public get displayObject(): Phaser.GameObjects.GameObject | null {
    return this.skeleton ?? this.sprite ?? this.fallbackImg;
  }

  public destroy(): void {
    this.hitZone?.destroy();
    this.skeleton?.destroy();
    this.sprite?.destroy();
    this.fallbackImg?.destroy();
    this.hitZone = null;
    this.skeleton = null;
    this.sprite = null;
    this.fallbackImg = null;
  }
}
