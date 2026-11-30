import Phaser from 'phaser';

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
  onPick: (chosenId: string, textureKey: string) => void
): Phaser.GameObjects.Container {
  const m = scene.add.container(360, 640).setDepth(1200);
  const bg = scene.add.graphics();
  bg.fillStyle(0x000000, 0.82);
  bg.fillRect(-360, -640, 720, 1280);
  bg.fillStyle(0x1b2232, 0.98);
  bg.fillRoundedRect(-265, -315, 530, 630, 26);
  bg.lineStyle(2, 0x00f5d4, 0.75);
  bg.strokeRoundedRect(-265, -315, 530, 630, 26);
  m.add(bg);

  m.add(
    scene.add.text(0, -268, '🐾  CHOOSE AVATAR', {
      fontFamily: 'sans-serif',
      fontSize: '26px',
      fontStyle: 'bold',
      color: '#ffd166',
    }).setOrigin(0.5)
  );

  const activeId = currentId || 'animal_7';
  ANIMAL_AVATARS.forEach((av, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx = (col - 1) * 154;
    const cy = -135 + row * 150;
    const isSelected = av.id === activeId;

    const card = scene.add.container(cx, cy);
    const cg = scene.add.graphics();
    cg.fillStyle(isSelected ? 0x16383b : 0x121824, 1);
    cg.fillRoundedRect(-64, -64, 128, 128, 22);
    cg.lineStyle(isSelected ? 3.5 : 1.5, isSelected ? 0x00f5d4 : 0x2a3650, 1);
    cg.strokeRoundedRect(-64, -64, 128, 128, 22);
    card.add(cg);

    if (scene.textures.exists(av.textureKey)) {
      card.add(scene.add.image(0, -10, av.textureKey).setDisplaySize(76, 76));
    }
    card.add(
      scene.add.text(0, 44, av.label, {
        fontFamily: 'sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: isSelected ? '#00f5d4' : '#dbe4f0',
      }).setOrigin(0.5)
    );

    card.setSize(128, 128).setInteractive({ useHandCursor: true });
    card.on('pointerdown', () => {
      onPick(av.id, av.textureKey);
      m.destroy();
    });
    m.add(card);
  });

  const closeBtn = scene.add
    .text(0, 274, '✕ CLOSE', {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#cbd5e1',
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  closeBtn.on('pointerdown', () => m.destroy());
  m.add(closeBtn);

  return m;
}

const RIG_KEY = 'animal:capybara';
const STATIC_KEY = 'capybara_static';
const DESIGN_HEIGHT = 200;

export function preloadCapybara(scene: Phaser.Scene): void {
  const anyLoad = scene.load as any;
  if (typeof anyLoad.rigby === 'function' && !scene.cache.custom?.rigby2d?.has(RIG_KEY)) {
    anyLoad.rigby(
      RIG_KEY,
      'assets/animals/rigby/capybara/capybara.json',
      'assets/animals/rigby/capybara/capybara.atlas'
    );
  }
  if (!scene.textures.exists(STATIC_KEY)) {
    scene.load.image(STATIC_KEY, 'assets/animals/capybara.png');
  }
}

export class CapybaraMascot {
  private scene: Phaser.Scene;
  private skeleton: any = null;
  private fallbackImg: Phaser.GameObjects.Image | null = null;
  private hitZone: Phaser.GameObjects.Zone | null = null;
  private currentMood: CapybaraMood = 'idle';

  constructor(scene: Phaser.Scene, x: number, y: number, heightPx: number, depth = 10, outfit: CapybaraOutfit = 'default') {
    this.scene = scene;
    const anyAdd = scene.add as any;
    const isWebGL = scene.sys.game.renderer.type === Phaser.WEBGL;
    const hasRig = isWebGL && typeof anyAdd.rigby === 'function' && scene.cache.custom?.rigby2d?.has(RIG_KEY);

    if (hasRig) {
      this.skeleton = anyAdd.rigby(x, y, RIG_KEY, 'idle', true);
      this.skeleton.setScale(heightPx / DESIGN_HEIGHT);
      this.skeleton.setDepth(depth);
      if (outfit !== 'default') {
        this.setOutfit(outfit);
      }
    } else if (scene.textures.exists(STATIC_KEY)) {
      this.fallbackImg = scene.add.image(x, y - heightPx * 0.5, STATIC_KEY);
      const scale = heightPx / Math.max(this.fallbackImg.height, 1);
      this.fallbackImg.setScale(scale);
      this.fallbackImg.setDepth(depth);
      scene.tweens.add({
        targets: this.fallbackImg,
        scaleY: scale * 0.96,
        scaleX: scale * 1.03,
        duration: 1300,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }

    // Invisible tap zone for interactive cheer/reaction
    this.hitZone = scene.add.zone(x, y - heightPx * 0.5, heightPx * 0.95, heightPx)
      .setDepth(depth + 1)
      .setInteractive({ useHandCursor: true });
    this.hitZone.on('pointerdown', () => {
      this.react('cheer', false);
    });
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
    if (!this.skeleton) {
      if (this.fallbackImg && this.scene) {
        this.scene.tweens.add({
          targets: this.fallbackImg,
          y: this.fallbackImg.y - 12,
          duration: 150,
          yoyo: true,
          ease: 'Quad.easeOut',
          onComplete
        });
      }
      return;
    }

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
  }

  public setDepth(depth: number): this {
    this.skeleton?.setDepth(depth);
    this.fallbackImg?.setDepth(depth);
    this.hitZone?.setDepth(depth + 1);
    return this;
  }

  public setPosition(x: number, y: number): this {
    this.skeleton?.setPosition(x, y);
    if (this.fallbackImg) {
      this.fallbackImg.setPosition(x, y - this.fallbackImg.displayHeight * 0.5);
    }
    if (this.hitZone) {
      this.hitZone.setPosition(x, y - this.hitZone.height * 0.5);
    }
    return this;
  }

  public get displayObject(): Phaser.GameObjects.GameObject | null {
    return this.skeleton ?? this.fallbackImg;
  }

  public destroy(): void {
    this.hitZone?.destroy();
    this.skeleton?.destroy();
    this.fallbackImg?.destroy();
    this.hitZone = null;
    this.skeleton = null;
    this.fallbackImg = null;
  }
}
