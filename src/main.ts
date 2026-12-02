import Phaser from 'phaser';
import { rigbyPhaser } from './vendor/rigby2d/rigby2d-phaser-0.5.1.mjs';
import { BootScene } from './scenes/BootScene';
import { HomeScene } from './scenes/HomeScene';
import { MapScene } from './scenes/MapScene';
import { GameScene } from './scenes/GameScene';
import { initGlobalDebugHub } from './core/debug_hub';

const { RigbyPlugin } = rigbyPhaser(Phaser);

const BASE_WIDTH = 720;
const BASE_HEIGHT = 1280;
const aspect = window.innerHeight / Math.max(1, window.innerWidth);
const dynamicHeight = aspect > BASE_HEIGHT / BASE_WIDTH
  ? Math.min(1720, Math.round(BASE_WIDTH * aspect))
  : BASE_HEIGHT;

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#171c26',
  plugins: {
    scene: [{ key: 'RigbyPlugin', plugin: RigbyPlugin, mapping: 'rigby' }]
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: BASE_WIDTH,
    height: dynamicHeight,
    expandParent: true,
    resizeInterval: 100
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 }
    }
  },
  scene: [BootScene, HomeScene, MapScene, GameScene]
};

window.addEventListener('DOMContentLoaded', () => {
  const game = new Phaser.Game(config);
  initGlobalDebugHub(game);
  const refreshScale = () => game.scale.refresh();
  window.addEventListener('resize', refreshScale);
  window.addEventListener('orientationchange', () => setTimeout(refreshScale, 120));
  window.visualViewport?.addEventListener('resize', refreshScale);
});
